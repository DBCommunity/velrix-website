import { query, queryOne } from "@/lib/db";
import type { Website } from "../types";

export interface WebsiteRow extends Website {
  html: string | null;
  generator: string | null;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  generation_ms: number | null;
  qa_passed: boolean | null;
}

export async function getActiveWebsite(companyId: string): Promise<WebsiteRow | null> {
  return queryOne<WebsiteRow>(
    `select * from websites where company_id = $1 and status <> 'archived' order by created_at desc limit 1`,
    [companyId],
  );
}

export async function getWebsite(id: string): Promise<WebsiteRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return queryOne<WebsiteRow>(`select * from websites where id = $1`, [id]);
}

/** Publieke preview: alleen gepubliceerde sites (QA geslaagd). */
export async function getPublishedBySlug(slug: string): Promise<WebsiteRow | null> {
  if (!/^[a-z0-9-]{3,90}$/.test(slug)) return null;
  return queryOne<WebsiteRow>(`select * from websites where slug = $1 and status = 'published'`, [slug]);
}

export async function createWebsite(companyId: string, slug: string): Promise<WebsiteRow> {
  const row = await queryOne<WebsiteRow>(
    `insert into websites (company_id, slug, status) values ($1, $2, 'generating') returning *`,
    [companyId, slug],
  );
  return row!;
}

export async function updateWebsite(id: string, fields: Partial<Record<string, unknown>>): Promise<WebsiteRow> {
  const jsonCols = new Set(["content", "qa_report"]);
  const sets: string[] = [];
  const params: unknown[] = [id];
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    if (v === "now()") {
      sets.push(`${k} = now()`);
      continue;
    }
    params.push(jsonCols.has(k) && v !== null ? JSON.stringify(v) : v);
    sets.push(`${k} = $${params.length}`);
  }
  const row = await queryOne<WebsiteRow>(`update websites set ${sets.join(", ")} where id = $1 returning *`, params);
  return row!;
}

export async function countGenerationsToday(): Promise<number> {
  const row = await queryOne<{ n: string }>(
    `select count(*) as n from generation_events
      where created_at >= date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam'`,
  );
  return Number(row?.n ?? 0);
}

export async function logGenerationEvent(e: {
  companyId: string;
  websiteId: string;
  generator: string;
  model: string | null;
  ok: boolean;
  inputTokens?: number;
  outputTokens?: number;
  error?: string | null;
}): Promise<void> {
  await query(
    `insert into generation_events (company_id, website_id, generator, model, ok, input_tokens, output_tokens, error)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [e.companyId, e.websiteId, e.generator, e.model, e.ok, e.inputTokens ?? 0, e.outputTokens ?? 0, e.error ?? null],
  );
}
