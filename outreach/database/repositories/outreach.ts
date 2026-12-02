import type { PoolClient } from "pg";
import { getPool, query, queryOne } from "@/lib/db";
import type { Outreach } from "../types";

export interface OutreachRow extends Outreach {
  tracking_token: string;
  unsubscribe_token: string;
  html: string | null;
  from_address: string | null;
  attempts: number;
  sending_started_at: string | null;
  review_confirmed_at: string | null;
  review_note: string | null;
  unsubscribed_at: string | null;
  click_count: number;
  open_count: number;
  delivered_at: string | null;
  bounced_at: string | null;
  bounce_type: string | null;
  complained_at: string | null;
  reply_note: string | null;
  provider: string | null;
  provider_message_id: string | null;
}

export async function getOutreach(id: string, client?: PoolClient, forUpdate = false): Promise<OutreachRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const res = await (client ?? getPool()).query<OutreachRow>(
    `select * from outreach where id = $1${forUpdate ? " for update" : ""}`,
    [id],
  );
  return res.rows[0] ?? null;
}

/** De actieve (niet-vervangen) eerste outreach van een bedrijf. */
export async function getActiveInitial(companyId: string, client?: PoolClient): Promise<OutreachRow | null> {
  const res = await (client ?? getPool()).query<OutreachRow>(
    `select * from outreach
      where company_id = $1 and kind = 'initial' and superseded = false
        and status in ('draft','approved','sending','sent','bounced')
      order by created_at desc limit 1`,
    [companyId],
  );
  return res.rows[0] ?? null;
}

export async function insertDraft(d: { companyId: string; websiteId: string; email: string; subject: string; body: string }): Promise<OutreachRow> {
  const row = await queryOne<OutreachRow>(
    `insert into outreach (company_id, website_id, kind, email, subject, body, status)
     values ($1,$2,'initial',$3,$4,$5,'draft') returning *`,
    [d.companyId, d.websiteId, d.email, d.subject, d.body],
  );
  return row!;
}

export async function updateOutreach(
  id: string,
  fields: Record<string, unknown>,
  client?: PoolClient,
): Promise<OutreachRow> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    if (v === "now()") {
      sets.push(`${k} = now()`);
      continue;
    }
    if (k === "attempts+1") {
      sets.push("attempts = attempts + 1");
      continue;
    }
    params.push(v);
    sets.push(`${k} = $${params.length}`);
  }
  const res = await (client ?? getPool()).query<OutreachRow>(
    `update outreach set ${sets.join(", ")} where id = $1 returning *`,
    params,
  );
  return res.rows[0];
}

/** Verstuurd vandaag (Europe/Amsterdam) + nu bezig met versturen. */
export async function countSentToday(client?: PoolClient): Promise<number> {
  const res = await (client ?? getPool()).query<{ n: string }>(
    `select count(*) as n from outreach
      where (sent_at >= date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam')
         or status = 'sending'`,
  );
  return Number(res.rows[0]?.n ?? 0);
}

export async function findByUnsubscribeToken(token: string): Promise<(OutreachRow & { business_name: string }) | null> {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  return queryOne(
    `select o.*, c.business_name from outreach o join companies c on c.id = o.company_id where o.unsubscribe_token = $1`,
    [token],
  );
}

export interface QueueRow {
  outreach_id: string;
  company_id: string;
  business_name: string;
  email: string;
  subject: string;
  status: string;
  contact_classification: string;
  lead_score: number | null;
  preview_url: string | null;
  created_at: string;
  sent_at: string | null;
  error: string | null;
}

/** Wachtrij voor het dashboard: concepten, goedgekeurd en recent verstuurd. */
export async function listOutreachQueue(limit = 200): Promise<QueueRow[]> {
  return query<QueueRow>(
    `select o.id as outreach_id, c.id as company_id, c.business_name, o.email, o.subject, o.status,
            c.contact_classification, c.lead_score, w.preview_url, o.created_at, o.sent_at, o.error
       from outreach o
       join companies c on c.id = o.company_id
       left join websites w on w.id = o.website_id
      where o.superseded = false and o.status <> 'cancelled'
      order by case o.status when 'draft' then 0 when 'approved' then 1 when 'sending' then 2 when 'failed' then 3 else 4 end,
               c.lead_score desc nulls last, o.created_at desc
      limit $1`,
    [limit],
  );
}
