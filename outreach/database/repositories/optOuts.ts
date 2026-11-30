import { query, queryOne, transaction } from "@/lib/db";
import { domainOf } from "@/lib/slug";
import type { OptOutInput } from "@/lib/validation";
import type { OptOut } from "../types";
import { logActivity } from "./activity";

export async function listOptOuts(): Promise<OptOut[]> {
  return query<OptOut>(
    `select o.*, c.business_name as company_name
       from opt_outs o left join companies c on c.id = o.company_id
      order by o.created_at desc`,
  );
}

/**
 * Staat dit e-mailadres (of het domein ervan) op de afmeldlijst?
 * Wordt in Fase 4 vóór ELKE verzending gecontroleerd.
 */
export async function isOptedOut(email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  const domain = domainOf(email);
  const row = await queryOne<{ hit: boolean }>(
    `select exists(
        select 1 from opt_outs
         where (email is not null and lower(email) = lower($1))
            or (email is null and domain is not null and lower(domain) = lower($2))
     ) as hit`,
    [email, domain],
  );
  return row?.hit ?? false;
}

/** Voegt een opt-out toe en markeert gekoppelde bedrijven als "niet benaderen". */
export async function addOptOut(raw: OptOutInput): Promise<OptOut> {
  const input = {
    ...raw,
    email: raw.email?.trim().toLowerCase() ?? null,
    domain: raw.domain?.trim().toLowerCase().replace(/^www\./, "") ?? null,
  };
  return transaction(async (client) => {
    const existing = await client.query<OptOut>(
      input.email
        ? `select * from opt_outs where email is not null and lower(email) = lower($1)`
        : `select * from opt_outs where email is null and lower(domain) = lower($1)`,
      [input.email ?? input.domain],
    );
    let optOut = existing.rows[0];
    if (!optOut) {
      const res = await client.query<OptOut>(
        `insert into opt_outs (email, domain, company_id, reason, source)
         values ($1, $2, $3, $4, $5) returning *`,
        [
          input.email ?? null,
          input.email ? (domainOf(input.email) ?? input.domain ?? null) : input.domain,
          input.company_id ?? null,
          input.reason ?? null,
          input.source,
        ],
      );
      optOut = res.rows[0];
    }

    // Alle bedrijven met dit adres/domein (of het gekoppelde bedrijf) blokkeren.
    const affected = await client.query<{ id: string }>(
      `update companies set do_not_contact = true,
              contact_classification = 'DO_NOT_CONTACT',
              contact_classification_reasons = '["Staat op de afmeldlijst (opt-out)."]'::jsonb,
              lead_score = 0,
              lead_score_reasons = '[{"points":0,"reason":"Afgemeld (opt-out) — niet benaderen"}]'::jsonb
        where id = $1
           or ($2::text is not null and lower(email) = lower($2))
           or ($2::text is null and $3::text is not null and lower(split_part(email, '@', 2)) = lower($3))
        returning id`,
      [input.company_id ?? null, input.email ?? null, input.domain ?? null],
    );
    for (const { id } of affected.rows) {
      await logActivity(
        id,
        "opt_out",
        `Op afmeldlijst gezet (${input.email ?? input.domain}) — wordt niet meer benaderd.`,
        { source: input.source, reason: input.reason ?? null },
        client,
      );
    }
    return optOut;
  });
}

/**
 * Verwijdert een opt-out (alleen voor handmatige correcties). Bedrijven blijven
 * bewust op do_not_contact staan; dat moet je per bedrijf apart terugzetten.
 */
export async function deleteOptOut(id: string): Promise<boolean> {
  const rows = await query(`delete from opt_outs where id = $1 returning id`, [id]);
  return rows.length > 0;
}
