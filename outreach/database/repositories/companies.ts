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
import { findDuplicate } from "@/lib/services/lead-finder/lead-deduplicator";
import { normalizePhone } from "@/lib/services/lead-finder/lead-normalizer";
import { dedupeDomain } from "@/lib/services/website-checker/website-checker.service";
import { assertNotDemoData } from "@/lib/services/demo";
import { logActivity } from "./activity";
import { isOptedOut } from "./optOuts";

/** Snelfilters uit het dashboard. */
export const QUICK_FILTERS = {
  no_website: "Geen website",
  poor_website: "Slechte website",
  score_80: "Lead score > 80",
  score_60: "Lead score > 60",
  NEEDS_REVIEW: "Needs review",
  SAFE_TO_REVIEW: "Safe to review",
  DO_NOT_CONTACT: "Do not contact",
  no_email: "Geen e-mail",
} as const;
export type QuickFilter = keyof typeof QUICK_FILTERS;

const QUICK_SQL: Record<QuickFilter, string> = {
  no_website: `c.website_status = 'none'`,
  poor_website: `c.website_status in ('broken','outdated','social_only')`,
  score_80: `c.lead_score > 80`,
  score_60: `c.lead_score > 60`,
  NEEDS_REVIEW: `c.contact_classification = 'NEEDS_REVIEW'`,
  SAFE_TO_REVIEW: `c.contact_classification = 'SAFE_TO_REVIEW'`,
  DO_NOT_CONTACT: `c.contact_classification = 'DO_NOT_CONTACT'`,
  no_email: `c.email is null`,
};

export function isQuickFilter(v: unknown): v is QuickFilter {
  return typeof v === "string" && v in QUICK_SQL;
}

export interface ListFilters {
  quick?: string;
  runId?: string;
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
  if (filters.quick && isQuickFilter(filters.quick)) {
    where.push(QUICK_SQL[filters.quick]);
  }
  if (filters.runId && /^[0-9a-f-]{36}$/i.test(filters.runId)) {
    params.push(filters.runId);
    where.push(`c.discovery_run_id = $${params.length}`);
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
    // Zonder de (grote) html-kolom.
    query<Website>(
      `select id, company_id, slug, preview_url, production_url, status, template, qa_report, revision_count,
              repair_attempts, error, generated_at, published_at, created_at, updated_at, generator, model,
              input_tokens, output_tokens, generation_ms, qa_passed, null::jsonb as content
         from websites where company_id = $1 order by created_at desc`,
      [id],
    ),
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
    assertNotDemoData(input);
    const key = dedupeKey(input.business_name, input.postal_code, input.city);
    const phoneNormalized = normalizePhone(input.phone);
    const websiteDomain = dedupeDomain(input.existing_website);
    const dup = await findDuplicate(
      {
        business_name: input.business_name,
        postal_code: input.postal_code ?? null,
        city: input.city ?? null,
        google_place_id: input.google_place_id ?? undefined,
        phone_normalized: phoneNormalized,
        website_domain: websiteDomain,
      },
      client,
    );
    if (dup) {
      const existing = await client.query<Company>(`select * from companies where id = $1`, [dup.companyId]);
      return { company: existing.rows[0], duplicate: true };
    }

    const slug = await uniqueSlug(client, slugify(`${input.business_name} ${input.city ?? ""}`));
    const optedOut = await isOptedOut(input.email);

    const res = await client.query<Company>(
      `insert into companies (
          slug, business_name, category, description, address, postal_code, city,
          phone, email, email_source, existing_website, website_status,
          google_maps_url, google_place_id, kvk_number, opening_hours, rating,
          review_count, social_links, source, source_ref, notes, dedupe_key, do_not_contact,
          phone_normalized, website_domain, legal_form
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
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
        phoneNormalized,
        websiteDomain,
        input.legal_form ?? "unknown",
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
  "legal_form",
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
    // Ongewijzigde velden overslaan (het formulier stuurt altijd alles mee).
    const cur = (current as unknown as Record<string, unknown>)[field];
    const curNorm = field === "opening_hours" && cur !== null ? JSON.stringify(cur) : cur;
    if (String(curNorm ?? "") === String(value ?? "")) continue;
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
  if (changed.includes("phone")) {
    params.push(normalizePhone(input.phone));
    sets.push(`phone_normalized = $${params.length}`);
  }
  if (changed.includes("existing_website")) {
    params.push(dedupeDomain(input.existing_website));
    sets.push(`website_domain = $${params.length}`);
    sets.push(`website_check_status = 'not_checked'`);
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
  if (changed.length) await logActivity(id, "updated", `Gegevens bijgewerkt: ${changed.join(", ")}.`);
  return row!;
}

/**
 * Handmatige statuswijziging vanuit het dashboard. Houdt rekening met:
 * - system-only statussen (worden alleen door het systeem gezet)
 * - opt-outs
 * - verkoop: SOLD maakt een sale aan tegen de prijs uit settings; weg van
 *   SOLD annuleert die sale (omzet blijft dus kloppen).
 */
export interface SaleOptions {
  /** Afwijkend verkoopbedrag (standaard: prijs uit settings). */
  amountCents?: number;
  /** Optioneel onderhoud/hosting als terugkerende dienst. */
  maintenance?: { amountCents: number; interval: "month" | "year" } | null;
  notes?: string | null;
}

export async function changeStatus(
  id: string,
  to: CompanyStatus,
  reason?: string | null,
  sale: SaleOptions = {},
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
        `insert into sales (company_id, website_id, kind, amount_cents, currency, notes)
         values ($1, $2, 'website', $3, $4, $5)
         on conflict (company_id) where kind = 'website' and cancelled_at is null do nothing`,
        [id, website.rows[0]?.id ?? null, sale.amountCents ?? price_cents, currency, sale.notes ?? null],
      );
      if (sale.maintenance && sale.maintenance.amountCents > 0) {
        await client.query(
          `insert into sales (company_id, website_id, kind, amount_cents, currency, billing_interval, notes)
           values ($1, $2, 'maintenance', $3, $4, $5, 'Onderhoud/hosting')`,
          [id, website.rows[0]?.id ?? null, sale.maintenance.amountCents, currency, sale.maintenance.interval],
        );
      }
    } else if (company.status === "SOLD") {
      await client.query(`update sales set cancelled_at = now() where company_id = $1 and cancelled_at is null`, [id]);
    }

    // Een reactie, interesse of verkoop telt als "gereageerd" op de verstuurde mail.
    if (["REPLIED", "INTERESTED", "SOLD"].includes(to)) {
      await client.query(
        `update outreach set replied = true, replied_at = coalesce(replied_at, now())
          where company_id = $1 and kind = 'initial' and superseded = false and sent_at is not null and replied = false`,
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

// ---------------------------------------------------------------------------
// Fase 2 — opslaan van gevonden/gecontroleerde/gescoorde leads
// ---------------------------------------------------------------------------

export interface DiscoveredCompanyData {
  business_name: string;
  category: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  phone_normalized: string | null;
  email: string | null;
  email_source: string | null;
  existing_website: string | null;
  website_domain: string | null;
  website_status: string;
  website_quality_score: number | null;
  website_check: unknown;
  website_check_status: string;
  website_check_reason: string | null;
  lead_score: number;
  lead_score_reasons: unknown;
  selection_reason: string | null;
  contact_classification: string;
  contact_classification_reasons: string[];
  legal_form: string;
  business_status: string | null;
  distance_km: number | null;
  google_place_id: string;
  google_maps_url: string | null;
  opening_hours: Record<string, string> | null;
  rating: number | null;
  review_count: number | null;
  social_links: Record<string, string>;
  extra: Record<string, unknown>;
  source: string;
  status: CompanyStatus;
  status_reason: string | null;
  do_not_contact: boolean;
  discovery_run_id: string | null;
  checked: boolean;
}

/** Voegt een gevonden bedrijf toe. Gooit een 23505-fout bij een (race-)duplicaat. */
export async function insertDiscoveredCompany(d: DiscoveredCompanyData): Promise<Company> {
  assertNotDemoData(d);
  return transaction(async (client) => {
    const slug = await uniqueSlug(client, slugify(`${d.business_name} ${d.city ?? ""}`));
    const cols: [string, unknown][] = [
      ["slug", slug],
      ["business_name", d.business_name],
      ["category", d.category],
      ["address", d.address],
      ["postal_code", d.postal_code],
      ["city", d.city],
      ["latitude", d.latitude],
      ["longitude", d.longitude],
      ["phone", d.phone],
      ["phone_normalized", d.phone_normalized],
      ["email", d.email],
      ["email_source", d.email_source],
      ["existing_website", d.existing_website],
      ["website_domain", d.website_domain],
      ["website_status", d.website_status],
      ["website_quality_score", d.website_quality_score],
      ["website_check", d.website_check === null ? null : JSON.stringify(d.website_check)],
      ["website_check_status", d.website_check_status],
      ["website_check_reason", d.website_check_reason],
      ["lead_score", d.lead_score],
      ["lead_score_reasons", JSON.stringify(d.lead_score_reasons)],
      ["selection_reason", d.selection_reason],
      ["contact_classification", d.contact_classification],
      ["contact_classification_reasons", JSON.stringify(d.contact_classification_reasons)],
      ["legal_form", d.legal_form],
      ["business_status", d.business_status],
      ["distance_km", d.distance_km],
      ["google_place_id", d.google_place_id],
      ["google_maps_url", d.google_maps_url],
      ["opening_hours", d.opening_hours ? JSON.stringify(d.opening_hours) : null],
      ["rating", d.rating],
      ["review_count", d.review_count],
      ["social_links", JSON.stringify(d.social_links)],
      ["extra", JSON.stringify(d.extra)],
      ["source", d.source],
      ["status", d.status],
      ["status_reason", d.status_reason],
      ["do_not_contact", d.do_not_contact],
      ["discovery_run_id", d.discovery_run_id],
      ["dedupe_key", dedupeKey(d.business_name, d.postal_code, d.city)],
    ];
    const placeholders = cols.map((_, i) => `$${i + 1}`).join(",");
    const res = await client.query<Company>(
      `insert into companies (${cols.map(([c]) => c).join(",")}${d.checked ? ",last_checked_at" : ""})
       values (${placeholders}${d.checked ? ",now()" : ""}) returning *`,
      cols.map(([, v]) => v),
    );
    const company = res.rows[0];
    await logActivity(
      company.id,
      "discovered",
      `Gevonden via ${d.source === "demo" ? "DEMO-dataset" : "Google Places"}. ${d.selection_reason ?? ""}`.trim(),
      { lead_score: d.lead_score, website_quality_score: d.website_quality_score, classification: d.contact_classification },
      client,
    );
    return company;
  });
}

export interface ScoringUpdate {
  website_status?: string;
  website_quality_score?: number | null;
  website_check?: unknown;
  website_check_status?: string;
  website_check_reason?: string | null;
  email?: string | null;
  email_source?: string | null;
  legal_form?: string;
  social_links?: Record<string, string>;
  lead_score: number;
  lead_score_reasons: unknown;
  contact_classification: string;
  contact_classification_reasons: string[];
  selection_reason?: string | null;
  status?: CompanyStatus;
  status_reason?: string | null;
  checked?: boolean;
}

/** Slaat (her)berekende check/score/classificatie op. */
export async function saveScoring(id: string, u: ScoringUpdate): Promise<Company> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  const jsonCols = new Set(["website_check", "lead_score_reasons", "contact_classification_reasons", "social_links"]);
  for (const [k, v] of Object.entries(u)) {
    if (k === "checked" || v === undefined) continue;
    params.push(jsonCols.has(k) && v !== null ? JSON.stringify(v) : v);
    sets.push(`${k} = $${params.length}`);
  }
  if (u.checked) sets.push("last_checked_at = now()");
  const row = await queryOne<Company>(`update companies set ${sets.join(", ")} where id = $1 returning *`, params);
  if (!row) throw new NotFoundError("Bedrijf");
  return row;
}

export async function hasBeenContacted(id: string): Promise<boolean> {
  const row = await queryOne<{ hit: boolean }>(
    `select exists(select 1 from outreach where company_id = $1 and sent_at is not null) as hit`,
    [id],
  );
  return row?.hit ?? false;
}
