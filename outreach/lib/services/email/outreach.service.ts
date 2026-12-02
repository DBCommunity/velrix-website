/**
 * Outreach — Fase 4: concept opstellen → jij bekijkt/bewerkt → "Approve & Send".
 *
 * Harde regels (ook in de database afgedwongen waar mogelijk):
 * - nooit zonder gepubliceerde, QA-goedgekeurde website
 * - nooit naar een adres/domein op de afmeldlijst
 * - nooit naar DO_NOT_CONTACT / WEBSITE_ONLY; NEEDS_REVIEW alleen na jouw expliciete bevestiging
 * - maximaal één eerste mail per bedrijf (unieke index), tot jij expliciet heractiveert
 * - dagelijkse verzendlimiet; afzenderidentiteit + afmeldlink in elke mail
 * - DEMO_MODE verstuurt nooit echt
 */
import { logActivity } from "@/database/repositories/activity";
import { getCompanyOrThrow } from "@/database/repositories/companies";
import { addOptOut, isOptedOut } from "@/database/repositories/optOuts";
import {
  countSentToday,
  findByUnsubscribeToken,
  getActiveInitial,
  getOutreach,
  insertDraft,
  updateOutreach,
  type OutreachRow,
} from "@/database/repositories/outreach";
import { getSettings } from "@/database/repositories/settings";
import { getActiveWebsite, type WebsiteRow } from "@/database/repositories/websites";
import type { Company, Settings } from "@/database/types";
import { query, transaction } from "@/lib/db";
import { appBaseUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { STATUS_LABELS, type CompanyStatus } from "@/lib/statuses";
import { isDemoMode } from "../demo";
import type { SiteContent } from "../website-generator/content-schema";
import { complianceFooter, composeDraft, renderEmail, validateDraft, type DraftEmail } from "./compose";
import { DemoEmailProvider, EmailSendError, ResendProvider, type EmailProvider } from "./providers";
import { openPixelUrl, trackingUrl } from "../tracking/tracking.service";

const DAILY_LIMIT_LOCK = 735_101; // advisory lock: één verzending tegelijk tegen de daglimiet
const STALE_SENDING_MINUTES = 10;

export function defaultEmailProvider(): EmailProvider {
  return isDemoMode() ? new DemoEmailProvider() : new ResendProvider();
}

export function unsubscribeUrl(token: string): string {
  return `${appBaseUrl()}/u/${token}`;
}

async function setCompanyStatus(id: string, from: CompanyStatus, to: CompanyStatus, message?: string): Promise<void> {
  if (from === to) return;
  await query(`update companies set status = $2 where id = $1`, [id, to]);
  await logActivity(id, "status_change", message ?? `Status: ${STATUS_LABELS[from]} → ${STATUS_LABELS[to]}`, { from, to, by: "system" });
}

// ---------------------------------------------------------------------------
// Verzendcontroles (dashboard + verzending gebruiken dezelfde lijst)
// ---------------------------------------------------------------------------

export interface ReadinessCheck {
  id: string;
  label: string;
  passed: boolean;
  detail?: string;
  /** Kan alleen met jouw expliciete bevestiging doorgaan. */
  needsConfirmation?: boolean;
}

const RESERVED_DOMAIN = /(^|\.)(example\.(com|net|org)|test|invalid|localhost|local)$/i;

export function missingSenderFields(s: Settings): string[] {
  const missing: string[] = [];
  if (!s.email_sender_name.trim()) missing.push("naam afzender");
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s.email_sender_address)) missing.push("afzenderadres");
  if (!s.sender_company_name.trim()) missing.push("bedrijfsnaam");
  if (!s.sender_kvk_number.trim()) missing.push("KvK-nummer");
  if (!s.sender_address.trim()) missing.push("vestigingsadres");
  return missing;
}

export function evaluateReadiness(args: {
  company: Company;
  outreach: OutreachRow | null;
  website: WebsiteRow | null;
  settings: Settings;
  sentToday: number;
  optedOut: boolean;
  otherContacted: boolean;
  demo: boolean;
}): ReadinessCheck[] {
  const { company: c, outreach: o, website: w, settings: s } = args;
  const domain = (c.email ?? "").split("@")[1] ?? "";
  const missing = missingSenderFields(s);
  const checks: ReadinessCheck[] = [
    {
      id: "website",
      label: "Website gepubliceerd en door de kwaliteitscontrole",
      passed: Boolean(w && w.status === "published" && w.qa_passed && w.preview_url),
    },
    {
      id: "email",
      label: "Publiek zakelijk e-mailadres met bron",
      passed: Boolean(c.email && c.email_source),
      detail: c.email ? `${c.email}${c.email_source ? ` (bron: ${c.email_source})` : " — bron ontbreekt"}` : "Geen e-mailadres",
    },
    {
      id: "opt_out",
      label: "Niet afgemeld (opt-out)",
      passed: !c.do_not_contact && !args.optedOut,
    },
    {
      id: "classification",
      label: "Compliance-classificatie",
      passed: c.contact_classification === "SAFE_TO_REVIEW",
      needsConfirmation: c.contact_classification === "NEEDS_REVIEW",
      detail: `${c.contact_classification}${c.contact_classification_reasons?.length ? `: ${c.contact_classification_reasons.join(" ")}` : ""}`,
    },
    {
      id: "not_contacted",
      label: "Nog niet eerder benaderd",
      passed: !args.otherContacted,
      detail: args.otherContacted ? "Er is al een eerste mail verstuurd. Activeer het bedrijf eerst expliciet opnieuw." : undefined,
    },
    {
      id: "status",
      label: "Leadstatus staat verzenden toe",
      passed: !["REJECTED", "SOLD", "SKIPPED"].includes(c.status),
      detail: STATUS_LABELS[c.status],
    },
    {
      id: "sender",
      label: "Afzendergegevens compleet (naam, adres, bedrijf, KvK, vestigingsadres)",
      passed: missing.length === 0,
      detail: missing.length ? `Ontbreekt onder Instellingen: ${missing.join(", ")}` : `${s.email_sender_name} <${s.email_sender_address}>`,
    },
    {
      id: "daily_limit",
      label: "Dagelijkse verzendlimiet",
      passed: args.sentToday < s.daily_limit,
      detail: `${args.sentToday} van ${s.daily_limit} vandaag`,
    },
  ];
  if (o) {
    checks.push(
      {
        id: "email_matches",
        label: "Concept is gericht aan het huidige e-mailadres",
        passed: Boolean(c.email) && o.email.toLowerCase() === (c.email ?? "").toLowerCase(),
        detail: `Concept: ${o.email}`,
      },
      {
        id: "draft_valid",
        label: "Concepttekst bevat de voorbeeldlink en geen placeholders",
        passed: Boolean(w?.preview_url) && validateDraft({ subject: o.subject, body: o.body }, w!.preview_url!).length === 0,
        detail: w?.preview_url ? validateDraft({ subject: o.subject, body: o.body }, w.preview_url).join(" ") || undefined : undefined,
      },
    );
  }
  if (!args.demo) {
    checks.push({
      id: "real_data",
      label: "Echte lead (geen demo-data of testdomein)",
      passed: !["demo", "demo-seed"].includes(c.source) && !c.business_name.startsWith("[DEMO]") && !RESERVED_DOMAIN.test(domain),
    });
  }
  return checks;
}

export async function getReadiness(companyId: string): Promise<{ checks: ReadinessCheck[]; outreach: OutreachRow | null }> {
  const company = await getCompanyOrThrow(companyId);
  const [settings, website, outreach, sentToday, optedOut] = await Promise.all([
    getSettings(),
    getActiveWebsite(companyId),
    getActiveInitial(companyId),
    countSentToday(),
    isOptedOut(company.email),
  ]);
  const otherContacted = Boolean(outreach && ["sent", "bounced", "sending"].includes(outreach.status));
  return {
    outreach,
    checks: evaluateReadiness({ company, outreach, website, settings, sentToday, optedOut, otherContacted, demo: isDemoMode() }),
  };
}

// ---------------------------------------------------------------------------
// Concept
// ---------------------------------------------------------------------------

export async function createDraft(companyId: string): Promise<OutreachRow> {
  const company = await getCompanyOrThrow(companyId);
  const [settings, website] = await Promise.all([getSettings(), getActiveWebsite(companyId)]);
  if (!website || website.status !== "published" || !website.preview_url) {
    throw new AppError("Maak en publiceer eerst een website die de kwaliteitscontrole doorstaat.", 409, "no_website");
  }
  if (!company.email) throw new AppError("Dit bedrijf heeft geen publiek zakelijk e-mailadres; mailen kan niet.", 409, "no_email");
  if (company.do_not_contact || (await isOptedOut(company.email))) {
    throw new AppError("Dit bedrijf staat op de afmeldlijst.", 409, "opted_out");
  }
  const draft: DraftEmail = composeDraft({
    company,
    content: (website.content as SiteContent | null) ?? null,
    settings,
    previewUrl: website.preview_url,
  });

  const existing = await getActiveInitial(companyId);
  let row: OutreachRow;
  if (existing && ["sent", "bounced", "sending"].includes(existing.status)) {
    throw new AppError("Dit bedrijf heeft al een eerste mail gehad. Activeer het eerst expliciet opnieuw.", 409, "already_contacted");
  } else if (existing) {
    row = await updateOutreach(existing.id, { subject: draft.subject, body: draft.body, email: company.email, website_id: website.id, status: "draft", error: null });
    await logActivity(companyId, "email_draft", "E-mailconcept opnieuw opgesteld.");
  } else {
    try {
      row = await insertDraft({ companyId, websiteId: website.id, email: company.email, ...draft });
    } catch (err) {
      if ((err as { code?: string }).code === "23505") {
        throw new AppError("Er bestaat al een actieve eerste mail voor dit bedrijf.", 409, "already_contacted");
      }
      throw err;
    }
    await logActivity(companyId, "email_draft", `E-mailconcept opgesteld voor ${company.email}.`);
  }
  if (["WEBSITE_READY", "QUALIFIED", "NEEDS_REVIEW"].includes(company.status)) {
    await setCompanyStatus(companyId, company.status, "EMAIL_READY");
  }
  return row;
}

export async function updateDraft(outreachId: string, d: DraftEmail): Promise<OutreachRow> {
  const o = await getOutreach(outreachId);
  if (!o) throw new AppError("E-mail niet gevonden", 404, "not_found");
  if (!["draft", "approved"].includes(o.status)) throw new AppError("Alleen concepten kunnen bewerkt worden.", 409, "not_draft");
  const website = await getActiveWebsite(o.company_id);
  const problems = website?.preview_url ? validateDraft(d, website.preview_url) : ["Geen gepubliceerde website."];
  if (problems.length) throw new AppError(problems.join(" "), 422, "invalid_draft");
  const row = await updateOutreach(outreachId, { subject: d.subject.trim(), body: d.body.trim(), status: "draft" });
  await logActivity(o.company_id, "email_edit", "E-mailconcept handmatig bewerkt.");
  return row;
}

export async function cancelDraft(outreachId: string): Promise<OutreachRow> {
  const o = await getOutreach(outreachId);
  if (!o) throw new AppError("E-mail niet gevonden", 404, "not_found");
  if (!["draft", "approved"].includes(o.status)) throw new AppError("Alleen concepten kunnen geannuleerd worden.", 409, "not_draft");
  const row = await updateOutreach(outreachId, { status: "cancelled" });
  const company = await getCompanyOrThrow(o.company_id);
  if (company.status === "EMAIL_READY") await setCompanyStatus(company.id, "EMAIL_READY", "WEBSITE_READY", "E-mailconcept geannuleerd.");
  return row;
}

// ---------------------------------------------------------------------------
// Approve & Send
// ---------------------------------------------------------------------------

export interface SendOptions {
  /** Verplicht voor NEEDS_REVIEW-leads: jij hebt het handmatig gecontroleerd. */
  confirmReview?: boolean;
  reviewNote?: string;
}

export async function sendOutreach(outreachId: string, opts: SendOptions = {}, provider?: EmailProvider): Promise<OutreachRow> {
  const demo = isDemoMode();

  // 1. Alles controleren en de mail atomair claimen (status "sending").
  const prepared = await transaction(async (client) => {
    await client.query(`select pg_advisory_xact_lock($1)`, [DAILY_LIMIT_LOCK]);
    const o = await getOutreach(outreachId, client, true);
    if (!o) throw new AppError("E-mail niet gevonden", 404, "not_found");
    const staleSending =
      o.status === "sending" && o.sending_started_at && Date.now() - new Date(o.sending_started_at).getTime() > STALE_SENDING_MINUTES * 60_000;
    if (o.status === "sent") throw new AppError("Deze e-mail is al verstuurd.", 409, "already_sent");
    if (!["draft", "approved"].includes(o.status) && !staleSending) {
      throw new AppError(`Deze e-mail kan niet verstuurd worden (status: ${o.status}).`, 409, "invalid_status");
    }
    const company = (await client.query<Company>(`select * from companies where id = $1 for update`, [o.company_id])).rows[0];
    const website = (await client.query<WebsiteRow>(`select * from websites where id = $1`, [o.website_id])).rows[0] ?? null;
    const settings = (await client.query<Settings>(`select * from settings where id = true`)).rows[0];
    const sentToday = await countSentToday(client);
    const optedOut = await isOptedOut(o.email);
    const otherContacted = Number(
      (
        await client.query<{ n: string }>(
          `select count(*) as n from outreach where company_id = $1 and id <> $2 and kind = 'initial'
             and superseded = false and status in ('sent','bounced','sending')`,
          [company.id, o.id],
        )
      ).rows[0].n,
    ) > 0;

    const checks = evaluateReadiness({ company, outreach: o, website, settings, sentToday, optedOut, otherContacted, demo });
    const blocking = checks.filter((c) => !c.passed && !c.needsConfirmation);
    if (blocking.length) {
      throw new AppError(
        `Niet verstuurd: ${blocking.map((c) => `${c.label}${c.detail ? ` (${c.detail})` : ""}`).join("; ")}`,
        422,
        "send_blocked",
      );
    }
    const review = checks.find((c) => c.needsConfirmation && !c.passed);
    if (review && !(opts.confirmReview && (opts.reviewNote ?? "").trim().length >= 5)) {
      throw new AppError(
        "Deze lead vraagt om handmatige controle (NEEDS_REVIEW). Bevestig dat je het gecontroleerd hebt en noteer wat je gecontroleerd hebt (bijv. 'KvK: B.V., info@ is algemeen adres').",
        409,
        "needs_confirmation",
      );
    }

    const footer = complianceFooter(settings, unsubscribeUrl(o.unsubscribe_token));
    const previewUrl = website?.preview_url ?? null;
    const rendered = renderEmail(o.body, footer, {
      hrefFor: settings.track_clicks && previewUrl ? (url) => (url === previewUrl ? trackingUrl(o.tracking_token) : url) : undefined,
      openPixelUrl: settings.track_opens ? openPixelUrl(o.tracking_token) : null,
    });
    const from = `${settings.email_sender_name} <${settings.email_sender_address}>`;
    const claimed = await updateOutreach(
      o.id,
      {
        status: "sending",
        sending_started_at: "now()",
        "attempts+1": true,
        html: rendered.html,
        from_address: from,
        error: null,
        review_confirmed_at: review ? "now()" : undefined,
        review_note: review ? opts.reviewNote!.trim() : undefined,
      },
      client,
    );
    if (review) {
      await logActivity(company.id, "review_confirmed", `Handmatige controle bevestigd vóór verzending: ${opts.reviewNote!.trim()}`, undefined, client);
    }
    return { o: claimed, company, settings, rendered, from };
  });

  // 2. Versturen (buiten de transactie; idempotency key voorkomt dubbele mails bij herhaling).
  const { o, company, settings, rendered, from } = prepared;
  const p = provider ?? defaultEmailProvider();
  const unsub = unsubscribeUrl(o.unsubscribe_token);
  try {
    const { id } = await p.send({
      from,
      to: o.email,
      replyTo: settings.email_reply_to || null,
      subject: o.subject,
      text: rendered.text,
      html: rendered.html,
      headers: {
        "List-Unsubscribe": `<${unsub}>${settings.email_reply_to || settings.email_sender_address ? `, <mailto:${settings.email_reply_to || settings.email_sender_address}?subject=Afmelden>` : ""}`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      idempotencyKey: `outreach-${o.id}`,
      tags: { kind: "initial", company: company.slug },
    });
    const sent = await updateOutreach(o.id, { status: "sent", sent_at: "now()", provider: p.name, provider_message_id: id, error: null });
    await query(`insert into email_events (outreach_id, type, source, data) values ($1, 'sent', 'app', $2)`, [o.id, JSON.stringify({ provider: p.name, id })]);
    await setCompanyStatus(
      company.id,
      company.status,
      "EMAIL_SENT",
      `E-mail ${p.name === "demo" ? "(DEMO — niet echt) " : ""}verstuurd naar ${o.email}: "${o.subject}"`,
    );
    return sent;
  } catch (err) {
    if (err instanceof EmailSendError) {
      const status = err.retryable ? "approved" : "failed";
      await updateOutreach(o.id, { status, error: err.message.slice(0, 1000) });
      await logActivity(company.id, "email_error", `Versturen mislukt${err.retryable ? " (later opnieuw proberen)" : ""}: ${err.message}`);
      if (!err.retryable && company.status === "EMAIL_READY") {
        await query(`update companies set status = 'NEEDS_REVIEW', status_reason = $2 where id = $1`, [company.id, `E-mail kon niet verstuurd worden: ${err.message}`.slice(0, 1000)]);
      }
      throw new AppError(`Versturen mislukt: ${err.message}`, err.retryable ? 503 : 502, err.retryable ? "send_retryable" : "send_failed");
    }
    // Onbekend of de mail weg is: status blijft "sending". Een nieuwe poging na 10 min is veilig
    // dankzij de idempotency key bij de provider.
    logger.error("Onverwachte fout bij versturen", { outreachId: o.id, err });
    await updateOutreach(o.id, { error: `Onverwachte fout: ${(err as Error).message}`.slice(0, 1000) });
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Heractiveren en afmelden
// ---------------------------------------------------------------------------

/** Expliciet toestaan dat een bedrijf nog een eerste mail mag krijgen. */
export async function reactivateCompany(companyId: string, reason: string): Promise<void> {
  if (reason.trim().length < 5) throw new AppError("Geef een reden op voor het opnieuw activeren.", 422, "reason_required");
  const company = await getCompanyOrThrow(companyId);
  if (company.do_not_contact || (await isOptedOut(company.email))) {
    throw new AppError("Dit bedrijf staat op de afmeldlijst en kan niet opnieuw geactiveerd worden.", 409, "opted_out");
  }
  const rows = await query<{ id: string }>(
    `update outreach set superseded = true
      where company_id = $1 and kind = 'initial' and superseded = false and status in ('sent','bounced','failed','cancelled')
      returning id`,
    [companyId],
  );
  if (!rows.length) throw new AppError("Er is geen eerdere mail om te vervangen.", 409, "nothing_to_reactivate");
  await logActivity(companyId, "reactivated", `Opnieuw geactiveerd voor outreach: ${reason.trim()}`);
  const website = await getActiveWebsite(companyId);
  await setCompanyStatus(companyId, company.status, website?.status === "published" ? "WEBSITE_READY" : "QUALIFIED");
}

/** Afmelden via de link in de mail (of List-Unsubscribe one-click). Idempotent. */
export async function unsubscribeByToken(token: string): Promise<{ businessName: string; email: string } | null> {
  const o = await findByUnsubscribeToken(token);
  if (!o) return null;
  await addOptOut({ email: o.email, company_id: o.company_id, source: "unsubscribe_link", reason: "Afgemeld via link in e-mail" });
  if (!o.unsubscribed_at) {
    await updateOutreach(o.id, { unsubscribed_at: "now()" });
  }
  return { businessName: o.business_name, email: o.email };
}
