/**
 * Tracking — Fase 5.
 * - Klikken: eigen redirect /r/<token> → preview. Linkscanners van mailservers
 *   (Outlook Safe Links, Proofpoint, …) klikken vaak direct na aflevering; die
 *   worden herkend en tellen niet mee.
 * - Opens: optioneel pixel /o/<token>.gif (standaard UIT, zie README: ePrivacy).
 * - Resend-webhooks: aflevering, bounces, klachten (en opens/kliks als je die bij
 *   Resend aanzet). Handtekening (Svix) wordt altijd gecontroleerd.
 * - Reacties en verkopen registreer je in het dashboard.
 */
import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { logActivity } from "@/database/repositories/activity";
import { changeStatus, type SaleOptions } from "@/database/repositories/companies";
import { addOptOut } from "@/database/repositories/optOuts";
import { getOutreach, updateOutreach, type OutreachRow } from "@/database/repositories/outreach";
import { getPool, query, queryOne } from "@/lib/db";
import { appBaseUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { STATUS_LABELS, type CompanyStatus } from "@/lib/statuses";

export function trackingUrl(token: string): string {
  return `${appBaseUrl()}/r/${token}`;
}

export function openPixelUrl(token: string): string {
  return `${appBaseUrl()}/o/${token}.gif`;
}

const BOT_UA =
  /bot|crawl|spider|slurp|preview|scanner|scan|safelinks|safe ?links|proofpoint|mimecast|barracuda|messagelabs|symantec|trendmicro|fortinet|sophos|headless|phantom|python|curl|wget|go-http|java\/|okhttp|axios|node-fetch|facebookexternalhit|slackbot|whatsapp|telegrambot|discordbot|linkedinbot|skypeuripreview|googleimageproxy|yahoomailproxy|outlook-ios-linkpreview/i;

/** Seconden na verzending waarbinnen een klik vrijwel zeker een linkscanner is. */
export const SCANNER_WINDOW_SECONDS = 20;

export function isLikelyBot(args: { userAgent: string | null; method: string; sentAt: string | null; now?: Date }): boolean {
  if (args.method !== "GET") return true;
  if (!args.userAgent || BOT_UA.test(args.userAgent)) return true;
  if (args.sentAt) {
    const seconds = ((args.now ?? new Date()).getTime() - new Date(args.sentAt).getTime()) / 1000;
    if (seconds >= 0 && seconds < SCANNER_WINDOW_SECONDS) return true;
  }
  return false;
}

/** Pipeline-volgorde voor automatische stappen: nooit terug, nooit voorbij jouw handmatige status. */
const AUTO_ADVANCE: Record<string, CompanyStatus[]> = {
  OPENED: ["EMAIL_SENT"],
  CLICKED: ["EMAIL_SENT", "OPENED"],
};

async function advanceCompany(companyId: string, to: "OPENED" | "CLICKED", client?: PoolClient): Promise<void> {
  const db = client ?? getPool();
  const res = await db.query<{ id: string }>(
    `update companies set status = $2 where id = $1 and status = any($3::text[]) returning id`,
    [companyId, to, AUTO_ADVANCE[to]],
  );
  if (res.rowCount) {
    await logActivity(companyId, "status_change", `Status automatisch → ${STATUS_LABELS[to]}`, { to, by: "tracking" }, client);
  }
}

async function insertEvent(e: {
  outreachId: string | null;
  type: string;
  source: "app" | "resend" | "manual";
  providerEventId?: string | null;
  suspectedBot?: boolean;
  userAgent?: string | null;
  data?: unknown;
}): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `insert into email_events (outreach_id, type, source, provider_event_id, suspected_bot, user_agent, data)
     values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (provider_event_id) do nothing returning id`,
    [
      e.outreachId,
      e.type,
      e.source,
      e.providerEventId ?? null,
      e.suspectedBot ?? false,
      e.userAgent?.slice(0, 300) ?? null,
      e.data === undefined ? null : JSON.stringify(e.data),
    ],
  );
  return rows.length > 0;
}

async function findByTrackingToken(token: string): Promise<(OutreachRow & { preview_url: string | null }) | null> {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  return queryOne(
    `select o.*, w.preview_url from outreach o left join websites w on w.id = o.website_id where o.tracking_token = $1`,
    [token],
  );
}

/** Registreert een (echte) klik en geeft de bestemming terug. */
export async function recordClick(token: string, req: { userAgent: string | null; method: string }): Promise<string | null> {
  const o = await findByTrackingToken(token);
  if (!o) return null;
  const destination = o.preview_url ?? appBaseUrl();
  const bot = isLikelyBot({ userAgent: req.userAgent, method: req.method, sentAt: o.sent_at });
  await insertEvent({ outreachId: o.id, type: "clicked", source: "app", suspectedBot: bot, userAgent: req.userAgent });
  if (!bot && o.sent_at) {
    const first = !o.clicked;
    await query(
      `update outreach set clicked = true, clicked_at = coalesce(clicked_at, now()), click_count = click_count + 1 where id = $1`,
      [o.id],
    );
    if (first) {
      await logActivity(o.company_id, "email_clicked", "Voorbeeldwebsite geopend via de link in de mail.");
      await advanceCompany(o.company_id, "CLICKED");
    }
  }
  return destination;
}

/** Registreert een open (alleen als open-tracking aan staat). */
export async function recordOpen(token: string, req: { userAgent: string | null; method: string }): Promise<void> {
  const o = await findByTrackingToken(token);
  if (!o || !o.sent_at) return;
  // Apple Mail Privacy Protection e.d. laden pixels automatisch: alleen markeren als "geopend", niet doorzetten naar status-acties.
  const bot = req.method !== "GET" || !req.userAgent || /googleimageproxy|yahoomailproxy|bot|crawl/i.test(req.userAgent);
  await insertEvent({ outreachId: o.id, type: "opened", source: "app", suspectedBot: bot, userAgent: req.userAgent });
  if (bot) return;
  const first = !o.opened;
  await query(`update outreach set opened = true, opened_at = coalesce(opened_at, now()), open_count = open_count + 1 where id = $1`, [o.id]);
  if (first) await advanceCompany(o.company_id, "OPENED");
}

// ---------------------------------------------------------------------------
// Resend-webhooks (Svix-handtekening)
// ---------------------------------------------------------------------------

/**
 * Controleert de Svix-handtekening van Resend:
 * signature = base64(HMAC-SHA256(base64decode(secret zonder "whsec_"), `${id}.${timestamp}.${body}`))
 * Header "svix-signature" bevat één of meer "v1,<sig>". Max. 5 minuten oud (replay-bescherming).
 */
export function verifySvixSignature(args: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  now?: number;
}): boolean {
  const { id, timestamp, signature } = args;
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs((args.now ?? Date.now()) / 1000 - ts) > 300) return false;
  const key = Buffer.from(args.secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${timestamp}.${args.body}`).digest();
  return signature.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

export interface ResendEvent {
  type: string;
  created_at?: string;
  data: {
    email_id?: string;
    to?: string[];
    bounce?: { type?: string; subType?: string; message?: string };
    click?: { link?: string; userAgent?: string };
    [k: string]: unknown;
  };
}

/** Verwerkt één Resend-event. Idempotent dankzij svix-id. */
export async function handleResendEvent(event: ResendEvent, eventId: string): Promise<{ handled: boolean; reason?: string }> {
  const messageId = event.data?.email_id;
  if (!messageId) return { handled: false, reason: "geen email_id" };
  const o = await queryOne<OutreachRow>(`select * from outreach where provider_message_id = $1`, [messageId]);
  if (!o) return { handled: false, reason: "onbekende mail" };

  const type = event.type.replace(/^email\./, "");
  const known = ["delivered", "opened", "clicked", "bounced", "complained", "delivery_delayed"];
  if (!known.includes(type)) return { handled: false, reason: `type ${event.type} genegeerd` };

  const isNew = await insertEvent({
    outreachId: o.id,
    type,
    source: "resend",
    providerEventId: `resend:${eventId}`,
    userAgent: event.data.click?.userAgent ?? null,
    data: event.data,
  });
  if (!isNew) return { handled: true, reason: "al verwerkt" };

  switch (type) {
    case "delivered":
      await updateOutreach(o.id, { delivered_at: o.delivered_at ? undefined : "now()" });
      break;
    case "opened":
      if (!o.opened) {
        await query(`update outreach set opened = true, opened_at = now(), open_count = open_count + 1 where id = $1`, [o.id]);
        await advanceCompany(o.company_id, "OPENED");
      }
      break;
    case "clicked":
      // Onze eigen redirect is leidend; Resend-kliks alleen als die nog niet gemeten zijn (geen scannerfilter mogelijk).
      if (!o.clicked && !isLikelyBot({ userAgent: event.data.click?.userAgent ?? null, method: "GET", sentAt: o.sent_at })) {
        await query(`update outreach set clicked = true, clicked_at = now(), click_count = click_count + 1 where id = $1`, [o.id]);
        await advanceCompany(o.company_id, "CLICKED");
      }
      break;
    case "bounced": {
      const permanent = !event.data.bounce?.type || /permanent|hard/i.test(event.data.bounce.type);
      await updateOutreach(o.id, { status: "bounced", bounced_at: "now()", bounce_type: event.data.bounce?.type ?? "unknown" });
      await logActivity(o.company_id, "email_bounced", `E-mail gebounced (${event.data.bounce?.type ?? "onbekend"}): ${event.data.bounce?.message ?? ""}`.trim());
      if (permanent) {
        await addOptOut({ email: o.email, company_id: o.company_id, source: "bounce", reason: `Hard bounce: ${event.data.bounce?.message ?? ""}`.slice(0, 400) });
      }
      await query(
        `update companies set status = 'NEEDS_REVIEW', status_reason = $2 where id = $1 and status in ('EMAIL_SENT','OPENED','CLICKED')`,
        [o.company_id, "E-mail is gebounced — controleer het adres."],
      );
      break;
    }
    case "complained":
      await updateOutreach(o.id, { complained_at: "now()" });
      await addOptOut({ email: o.email, company_id: o.company_id, source: "complaint", reason: "Spamklacht via mailprovider" });
      await query(`update companies set status = 'REJECTED', status_reason = 'Spamklacht ontvangen' where id = $1 and status <> 'SOLD'`, [o.company_id]);
      await logActivity(o.company_id, "email_complaint", "Spamklacht ontvangen — afgemeld en afgewezen.");
      break;
  }
  return { handled: true };
}

// ---------------------------------------------------------------------------
// Handmatig: reactie en verkoop
// ---------------------------------------------------------------------------

export async function markReplied(outreachId: string, opts: { note?: string | null; outcome: "replied" | "interested" | "not_interested"; optOut?: boolean }) {
  const o = await getOutreach(outreachId);
  if (!o) throw new AppError("E-mail niet gevonden", 404, "not_found");
  if (!o.sent_at) throw new AppError("Deze e-mail is nog niet verstuurd.", 409, "not_sent");
  await query(
    `update outreach set replied = true, replied_at = coalesce(replied_at, now()), reply_note = coalesce($2, reply_note) where id = $1`,
    [o.id, opts.note ?? null],
  );
  await insertEvent({ outreachId: o.id, type: "replied", source: "manual", data: { outcome: opts.outcome, note: opts.note ?? null } });
  const to: CompanyStatus = opts.outcome === "interested" ? "INTERESTED" : opts.outcome === "not_interested" ? "REJECTED" : "REPLIED";
  const company = await queryOne<{ status: CompanyStatus }>(`select status from companies where id = $1`, [o.company_id]);
  if (company && company.status !== to && company.status !== "SOLD") {
    await changeStatus(o.company_id, to, opts.note ?? null);
  }
  if (opts.optOut) {
    await addOptOut({ email: o.email, company_id: o.company_id, source: "reply", reason: opts.note ?? "Wil geen e-mail meer (reactie)" });
  }
}

export async function markSold(companyId: string, sale: SaleOptions & { reason?: string | null }) {
  const c = await queryOne<{ status: CompanyStatus }>(`select status from companies where id = $1`, [companyId]);
  if (!c) throw new AppError("Bedrijf niet gevonden", 404, "not_found");
  if (c.status === "SOLD") throw new AppError("Dit bedrijf staat al op verkocht.", 409, "already_sold");
  return changeStatus(companyId, "SOLD", sale.reason ?? null, sale);
}

