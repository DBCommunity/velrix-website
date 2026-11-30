import type { PoolClient } from "pg";
import { query, queryOne, transaction } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { dedupeKey, slugify } from "@/lib/slug";
import {
  STATUS_LABELS,
  canManuallyTransition,
  isCompanyStatus,
  type CompanyStatus,
} from "@/lib/statuses";
import type { CompanyInput, CompanyUpdate } from "@/lib/validation";
import type { Company, CompanyListRow, Outreach, Sale, Website } from "../types";
import { logActivity } from "./activity";
import { isOptedOut } from "./optOuts";

export interface ListFilters {
  status?: string;
  category?: string;
  search?: string;
  sort?: "score" | "newest" | "name";
  includeSkipped?: boolean;
  limit?: number;
  offset?: number;
}

export async function listCompanies(
  filters: ListFilters = {},
): Promise<{ rows: CompanyListRow[]; total: number }> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.status && isCompanyStatus(filters.status)) {
    params.push(filters.status);
    where.push(`c.status = $${params.length}`);
  } else if (!filters.includeSkipped) {
    where.push(`c.status <> 'SKIPPED'`);
  }
  if (filters.category) {
    params.push(filters.category);
    where.push(`c.category = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${filters.search.trim()}%`);
    const p = `$${params.length}`;
    where.push(`(c.business_name ilike ${p} or c.city ilike ${p} or c.email ilike ${p})`);
  }

  const order =
    filters.sort === "newest"
      ? "c.created_at desc"
      : filters.sort === "name"
        ? "c.business_name asc"
        : "c.lead_score desc nulls last, c.created_at desc";

  const whereSql = where.length ? `where ${where.join(" and ")}` : "";
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
  const offset = Math.max(filters.offset ?? 0, 0);

  const rows = await query<CompanyListRow & { total: string }>(
    `select c.*,
            w.preview_url, w.status as website_build_status,
            o.status as outreach_status, o.sent_at as outreach_sent_at,
            count(*) over() as total
       from companies c
       left join lateral (
         select preview_url, status from websites
          where company_id = c.id and status <> 'archived'
          order by created_at desc limit 1
       ) w on true
       left join lateral (
         select status, sent_at from outreach
          where company_id = c.id and superseded = false
          order by created_at desc limit 1
       ) o on true
       ${whereSql}
      order by ${order}
      limit ${limit} offset ${offset}`,
    params,
  );
  const total = rows.length ? Number(rows[0].total) : 0;
  return { rows: rows.map(({ total: _t, ...r }) => r as CompanyListRow), total };
}

export async function listCategories(): Promise<string[]> {
  const rows = await query<{ category: string }>(
    `select distinct category from companies where category is not null order by category`,
  );
  return rows.map((r) => r.category);
}

export async function getCompany(id: string): Promise<Company | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return queryOne<Company>(`select * from companies where id = $1`, [id]);
}

export async function getCompanyOrThrow(id: string): Promise<Company> {
  const company = await getCompany(id);
  if (!company) throw new NotFoundError("Bedrijf");
  return company;
}

export async function getCompanyDetail(id: string) {
  const company = await getCompany(id);
  if (!company) return null;
  const [websites, outreach, sales] = await Promise.all([
    query<Website>(`select * from websites where company_id = $1 order by created_at desc`, [id]),
    query<Outreach>(`select * from outreach where company_id = $1 order by created_at desc`, [id]),
    query<Sale>(`select * from sales where company_id = $1 order by sold_at desc`, [id]),
  ]);
  return { company, websites, outreach, sales };
}

async function uniqueSlug(client: PoolClient, base: string): Promise<string> {
  const root = base || "bedrijf";
  const taken = await client.query<{ slug: string }>(
    `select slug from companies where slug = $1 or slug like $2`,
    [root, `${root}-%`],
  );
  const set = new Set(taken.rows.map((r) => r.slug));
  if (!set.has(root)) return root;
  for (let i = 2; i < 10_000; i++) {
    if (!set.has(`${root}-${i}`)) return `${root}-${i}`;
  }
  throw new AppError("Kon geen unieke slug maken");
}

export interface CreateResult {
  company: Company;
  duplicate: boolean;
}

/**
 * Maakt een bedrijf aan. Bestaat het al (zelfde naam + postcode/plaats, of
 * zelfde Google Place ID), dan wordt het bestaande record teruggegeven en
 * NIET opnieuw aangemaakt.
 */
export async function createCompany(input: CompanyInput): Promise<CreateResult> {
  return transaction(async (client) => {
    const key = dedupeKey(input.business_name, input.postal_code, input.city);
    const existing = await client.query<Company>(
      `select * from companies where dedupe_key = $1 or ($2::text is not null and google_place_id = $2) limit 1`,
      [key, input.google_place_id ?? null],
    );
    if (existing.rows[0]) return { company: existing.rows[0], duplicate: true };

    const slug = await uniqueSlug(client, slugify(`${input.business_name} ${input.city ?? ""}`));
    const optedOut = await isOptedOut(input.email);

    const res = await client.query<Company>(
      `insert into companies (
          slug, business_name, category, description, address, postal_code, city,
          phone, email, email_source, existing_website, website_status,
          google_maps_url, google_place_id, kvk_number, opening_hours, rating,
          review_count, social_links, source, source_ref, notes, dedupe_key, do_not_contact
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
        returning *`,
      [
        slug,
        input.business_name,
        input.category?.toLowerCase() ?? null,
        input.description ?? null,
        input.address ?? null,
        input.postal_code?.toUpperCase() ?? null,
        input.city ?? null,
        input.phone ?? null,
        input.email ?? null,
        input.email_source ?? null,
        input.existing_website ?? null,
        input.website_status ?? (input.existing_website ? "unknown" : "none"),
        input.google_maps_url ?? null,
        input.google_place_id ?? null,
        input.kvk_number ?? null,
        input.opening_hours ? JSON.stringify(input.opening_hours) : null,
        input.rating ?? null,
        input.review_count ?? null,
        JSON.stringify(input.social_links ?? {}),
        input.source,
        input.source_ref ?? null,
        input.notes ?? null,
        key,
        optedOut,
      ],
    );
    const company = res.rows[0];
    await logActivity(
      company.id,
      "created",
      `Toegevoegd via ${input.source}${optedOut ? " — staat op afmeldlijst, wordt niet benaderd" : ""}.`,
      undefined,
      client,
    );
    return { company, duplicate: false };
  });
}

const UPDATABLE: (keyof CompanyUpdate)[] = [
  "business_name",
  "category",
  "description",
  "address",
  "postal_code",
  "city",
  "phone",
  "email",
  "email_source",
  "existing_website",
  "website_status",
  "google_maps_url",
  "kvk_number",
  "opening_hours",
  "rating",
  "review_count",
  "notes",
];

export async function updateCompany(id: string, input: CompanyUpdate): Promise<Company> {
  const current = await getCompanyOrThrow(id);
  const sets: string[] = [];
  const params: unknown[] = [];
  const changed: string[] = [];

  for (const field of UPDATABLE) {
    if (!(field in input) || input[field] === undefined) continue;
    let value = input[field] as unknown;
    if (field === "opening_hours" && value !== null) value = JSON.stringify(value);
    if (field === "category" && typeof value === "string") value = value.toLowerCase();
    params.push(value);
    sets.push(`${field} = $${params.length}`);
    changed.push(field);
  }

  const nextEmail = input.email !== undefined ? input.email : current.email;
  const nextSource = input.email_source !== undefined ? input.email_source : current.email_source;
  if (nextEmail && !nextSource) {
    throw new AppError(
      "Geef de publieke bron (URL) van het e-mailadres op — alleen publiek gepubliceerde zakelijke adressen zijn toegestaan.",
      422,
      "validation_error",
    );
  }

  if (changed.includes("business_name") || changed.includes("postal_code") || changed.includes("city")) {
    params.push(
      dedupeKey(
        input.business_name ?? current.business_name,
        input.postal_code !== undefined ? input.postal_code : current.postal_code,
        input.city !== undefined ? input.city : current.city,
      ),
    );
    sets.push(`dedupe_key = $${params.length}`);
  }
  if (changed.includes("email") && nextEmail && (await isOptedOut(nextEmail))) {
    sets.push(`do_not_contact = true`);
  }

  if (!sets.length) return current;
  params.push(id);
  const row = await queryOne<Company>(
    `update companies set ${sets.join(", ")} where id = $${params.length} returning *`,
    params,
  );
  await logActivity(id, "updated", `Gegevens bijgewerkt: ${changed.join(", ")}.`);
  return row!;
}

/**
 * Handmatige statuswijziging vanuit het dashboard. Houdt rekening met:
 * - system-only statussen (worden alleen door het systeem gezet)
 * - opt-outs
 * - verkoop: SOLD maakt een sale aan tegen de prijs uit settings; weg van
 *   SOLD annuleert die sale (omzet blijft dus kloppen).
 */
export async function changeStatus(
  id: string,
  to: CompanyStatus,
  reason?: string | null,
): Promise<Company> {
  return transaction(async (client) => {
    const res = await client.query<Company>(`select * from companies where id = $1 for update`, [id]);
    const company = res.rows[0];
    if (!company) throw new NotFoundError("Bedrijf");

    const check = canManuallyTransition(company.status, to, {
      doNotContact: company.do_not_contact,
    });
    if (!check.ok) throw new AppError(check.reason ?? "Statuswijziging niet toegestaan", 409, "invalid_transition");

    if (to === "SOLD") {
      const settings = await client.query<{ price_cents: number; currency: string }>(
        `select price_cents, currency from settings where id = true`,
      );
      const { price_cents, currency } = settings.rows[0] ?? { price_cents: 20000, currency: "EUR" };
      const website = await client.query<{ id: string }>(
        `select id from websites where company_id = $1 and status <> 'archived' order by created_at desc limit 1`,
        [id],
      );
      await client.query(
        `insert into sales (company_id, website_id, kind, amount_cents, currency)
         values ($1, $2, 'website', $3, $4)
         on conflict (company_id) where kind = 'website' and cancelled_at is null do nothing`,
        [id, website.rows[0]?.id ?? null, price_cents, currency],
      );
    } else if (company.status === "SOLD") {
      await client.query(
        `update sales set cancelled_at = now() where company_id = $1 and kind = 'website' and cancelled_at is null`,
        [id],
      );
    }

    const updated = await client.query<Company>(
      `update companies set status = $2, status_reason = $3 where id = $1 returning *`,
      [id, to, reason ?? null],
    );
    await logActivity(
      id,
      "status_change",
      `Status: ${STATUS_LABELS[company.status]} → ${STATUS_LABELS[to]}${reason ? ` (${reason})` : ""}`,
      { from: company.status, to },
      client,
    );
    return updated.rows[0];
  });
}

/**
 * Status zetten door het systeem zelf (generator, mailer, tracking). Slaat
 * de handmatige regels over maar logt altijd.
 */
export async function setSystemStatus(
  id: string,
  to: CompanyStatus,
  message: string,
  client?: PoolClient,
): Promise<void> {
  const run = async (c: PoolClient) => {
    const res = await c.query<{ status: CompanyStatus }>(
      `select status from companies where id = $1 for update`,
      [id],
    );
    const from = res.rows[0]?.status;
    if (!from) throw new NotFoundError("Bedrijf");
    await c.query(`update companies set status = $2 where id = $1`, [id, to]);
    await logActivity(id, "status_change", message, { from, to, by: "system" }, c);
  };
  if (client) return run(client);
  return transaction(run);
}

/**
 * "Approve": jij keurt een lead goed om er een website voor te laten maken.
 * Weigert bij opt-out, ontbrekende/onzekere contactgegevens wordt het een
 * NEEDS_REVIEW in plaats van automatisch door te gaan.
 */
export async function approveCompany(id: string): Promise<Company> {
  return transaction(async (client) => {
    const res = await client.query<Company>(`select * from companies where id = $1 for update`, [id]);
    const company = res.rows[0];
    if (!company) throw new NotFoundError("Bedrijf");
    if (company.do_not_contact) {
      throw new AppError("Dit bedrijf staat op de afmeldlijst en kan niet goedgekeurd worden.", 409, "opted_out");
    }
    if (company.website_status === "professional") {
      throw new AppError("Dit bedrijf heeft al een professionele website.", 409, "has_website");
    }
    if (company.approved_at) return company;

    const updated = await client.query<Company>(
      `update companies set approved_at = now(),
              status = case when status in ('NEW','RESEARCHING','NEEDS_REVIEW') then 'QUALIFIED' else status end
        where id = $1 returning *`,
      [id],
    );
    await logActivity(id, "approved", "Lead goedgekeurd voor websitegeneratie.", undefined, client);
    return updated.rows[0];
  });
}

/** Zet "niet benaderen" uit. Kan niet als het adres op de afmeldlijst staat. */
export async function clearDoNotContact(id: string): Promise<Company> {
  const company = await getCompanyOrThrow(id);
  if (await isOptedOut(company.email)) {
    throw new AppError(
      "Het e-mailadres/domein staat op de afmeldlijst. Verwijder het eerst daar (alleen bij een vergissing).",
      409,
      "opted_out",
    );
  }
  const row = await queryOne<Company>(
    `update companies set do_not_contact = false where id = $1 returning *`,
    [id],
  );
  await logActivity(id, "contact_allowed", "Markering 'niet benaderen' handmatig verwijderd.");
  return row!;
}

export async function deleteCompany(id: string): Promise<boolean> {
  const rows = await query(`delete from companies where id = $1 returning id`, [id]);
  return rows.length > 0;
}
