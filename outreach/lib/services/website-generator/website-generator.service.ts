/**
 * Website-generator — Fase 3.
 *
 * Goedgekeurde lead → AI schrijft teksten → renderen → automatische QA →
 * bij fouten max. 3 reparatiepogingen → gepubliceerd op een publieke preview-URL.
 * Lukt het niet: status NEEDS_REVIEW en NIETS wordt gepubliceerd of gemaild.
 */
import crypto from "node:crypto";
import { logActivity } from "@/database/repositories/activity";
import { getCompanyOrThrow } from "@/database/repositories/companies";
import { isOptedOut } from "@/database/repositories/optOuts";
import { getSettings } from "@/database/repositories/settings";
import {
  countGenerationsToday,
  createWebsite,
  getActiveWebsite,
  logGenerationEvent,
  updateWebsite,
  type WebsiteRow,
} from "@/database/repositories/websites";
import type { Company } from "@/database/types";
import { query, queryOne } from "@/lib/db";
import { appBaseUrl, optionalEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { slugify } from "@/lib/slug";
import { STATUS_LABELS, type CompanyStatus } from "@/lib/statuses";
import { isDemoMode } from "../demo";
import { normalizePhone } from "../lead-finder/lead-normalizer";
import { browserChecks, playwrightBrowserQa, type BrowserQaRunner } from "./browser-qa";
import {
  AnthropicContentGenerator,
  DemoContentGenerator,
  GenerationError,
  type ContentGenerator,
  type GenerationFacts,
} from "./content-generator";
import type { SiteContent } from "./content-schema";
import { profileFor, type IndustryProfile } from "./profiles";
import { runStaticQa, summarizeFailures, type QaCheck, type QaReport } from "./qa";
import { orderedHours, renderSite, type SiteFacts } from "./render";

export const MAX_REPAIR_ATTEMPTS = 3;
const STALE_LOCK_MINUTES = 10;

export interface GeneratorDeps {
  generator: ContentGenerator;
  browserQa: BrowserQaRunner | null;
}

export function defaultGeneratorDeps(model: string): GeneratorDeps {
  return {
    generator: isDemoMode() ? new DemoContentGenerator() : new AnthropicContentGenerator({ model }),
    browserQa: playwrightBrowserQa,
  };
}

/** Basis-URL voor previews: PREVIEW_BASE_URL (eigen (sub)domein) of <APP_BASE_URL>/demo. */
export function previewBaseUrl(): string {
  const custom = optionalEnv("PREVIEW_BASE_URL");
  return custom ? custom.replace(/\/+$/, "") : `${appBaseUrl()}/demo`;
}

export function previewUrlFor(slug: string): string {
  return `${previewBaseUrl()}/${slug}`;
}

export function buildFacts(c: Company): SiteFacts {
  return {
    businessName: c.business_name,
    category: c.category,
    address: c.address,
    postalCode: c.postal_code,
    city: c.city,
    phone: c.phone,
    phoneE164: normalizePhone(c.phone),
    email: c.do_not_contact ? null : c.email,
    openingHours: orderedHours(c.opening_hours),
    rating: c.rating !== null ? Number(c.rating) : null,
    reviewCount: c.review_count,
    mapsUrl: c.google_maps_url,
    kvkNumber: c.kvk_number,
    socialLinks: c.social_links ?? {},
  };
}

function generationFacts(c: Company): GenerationFacts {
  const check = (c.website_check ?? null) as { title?: string | null; metaDescription?: string | null } | null;
  return {
    businessName: c.business_name,
    category: c.category,
    city: c.city,
    description: c.description,
    existingSiteTitle: check?.title ?? null,
    existingSiteDescription: check?.metaDescription ?? null,
    rating: c.rating !== null ? Number(c.rating) : null,
    reviewCount: c.review_count,
    hasPhone: Boolean(c.phone),
    hasEmail: Boolean(c.email),
    hasOpeningHours: Boolean(c.opening_hours && Object.keys(c.opening_hours).length),
  };
}

export function renderForCompany(
  c: Company,
  content: SiteContent,
  opts: { preview: boolean; slug: string; senderName: string },
): string {
  return renderSite(content, buildFacts(c), profileFor(c.category), {
    previewBanner: opts.preview ? { senderName: opts.senderName } : null,
    canonicalUrl: opts.preview ? previewUrlFor(opts.slug) : null,
    noindex: opts.preview,
  });
}

/** Controleert of er voor dit bedrijf (nu) een website gemaakt mag worden. */
export async function assertCanGenerate(c: Company): Promise<void> {
  if (!c.approved_at) throw new AppError("Keur de lead eerst goed (Approve) voordat er een website gemaakt wordt.", 409, "not_approved");
  if (c.do_not_contact || (await isOptedOut(c.email))) {
    throw new AppError("Dit bedrijf staat op de afmeldlijst; er wordt geen website gemaakt.", 409, "opted_out");
  }
  if (c.website_status === "professional") throw new AppError("Dit bedrijf heeft al een professionele website.", 409, "has_website");
  if (["SOLD", "REJECTED", "SKIPPED"].includes(c.status)) {
    throw new AppError(`Geen website maken voor status "${STATUS_LABELS[c.status]}".`, 409, "invalid_status");
  }
  if ((c.business_name.startsWith("[DEMO]") || c.source === "demo" || c.source === "demo-seed") && !isDemoMode()) {
    throw new AppError("Demo-leads kunnen alleen in DEMO_MODE een website krijgen.", 409, "demo_data");
  }
}

/** Zet WEBSITE_GENERATING als slot: twee gelijktijdige generaties voor één bedrijf kunnen niet. */
async function acquireLock(c: Company): Promise<CompanyStatus> {
  const row = await queryOne<{ id: string }>(
    `update companies set status = 'WEBSITE_GENERATING'
      where id = $1 and (status <> 'WEBSITE_GENERATING' or updated_at < now() - ($2 || ' minutes')::interval)
      returning id`,
    [c.id, String(STALE_LOCK_MINUTES)],
  );
  if (!row) throw new AppError("Er wordt al een website voor dit bedrijf gemaakt.", 409, "generation_running");
  const previous = c.status === "WEBSITE_GENERATING" ? "QUALIFIED" : c.status;
  await logActivity(c.id, "status_change", `Status: ${STATUS_LABELS[previous]} → ${STATUS_LABELS.WEBSITE_GENERATING}`, { from: previous, to: "WEBSITE_GENERATING", by: "system" });
  return previous;
}

async function setStatus(id: string, to: CompanyStatus, reason: string | null, message: string): Promise<void> {
  await query(`update companies set status = $2, status_reason = $3 where id = $1`, [id, to, reason]);
  await logActivity(id, "status_change", message, { to, by: "system" });
}

export interface GenerateResult {
  website: WebsiteRow;
  qa: QaReport;
  attempts: number;
  published: boolean;
}

export async function generateWebsite(companyId: string, depsOverride?: Partial<GeneratorDeps>): Promise<GenerateResult> {
  const company = await getCompanyOrThrow(companyId);
  await assertCanGenerate(company);
  const settings = await getSettings();

  const today = await countGenerationsToday();
  if (today >= settings.max_generations_per_day) {
    throw new AppError(
      `Daglimiet bereikt: ${settings.max_generations_per_day} AI-generaties per dag (instelbaar onder Instellingen).`,
      429,
      "daily_limit",
    );
  }

  // Deps pas na de goedkope checks maken (zonder key/demo komt er een duidelijke fout).
  const deps: GeneratorDeps = {
    generator: depsOverride?.generator ?? defaultGeneratorDeps(settings.ai_model).generator,
    browserQa: depsOverride && "browserQa" in depsOverride ? (depsOverride.browserQa ?? null) : playwrightBrowserQa,
  };
  const previousStatus = await acquireLock(company);
  const started = Date.now();

  let website = await getActiveWebsite(company.id);
  const isRevision = Boolean(website?.content);
  const wasPublished = website?.status === "published";
  if (!website) {
    const slug = `${slugify(company.business_name.replace(/^\[DEMO\]\s*/, "demo ")).slice(0, 50)}-${crypto.randomBytes(3).toString("hex")}`;
    website = await createWebsite(company.id, slug);
  } else {
    website = await updateWebsite(website.id, { status: "generating", error: null, repair_attempts: 0 });
  }
  const previewUrl = previewUrlFor(website.slug);
  const profile: IndustryProfile = profileFor(company.category);
  const senderName = settings.sender_company_name || settings.email_sender_name || "een lokale webdesigner";
  const production = process.env.NODE_ENV === "production" && !isDemoMode();

  let feedback: string[] | undefined;
  let lastReport: QaReport | null = null;
  let lastContent: SiteContent | null = null;
  let lastHtml: string | null = null;
  let tokensIn = 0;
  let tokensOut = 0;
  let model: string | null = null;
  let attempt = 0;
  let fatal: string | null = null;

  try {
    for (attempt = 0; attempt <= MAX_REPAIR_ATTEMPTS; attempt++) {
      // 1. Teksten genereren
      let content: SiteContent;
      try {
        const res = await deps.generator.generate({
          facts: generationFacts(company),
          profile,
          feedback,
          variantSeed: `${website.slug}:${website.revision_count + (isRevision ? 1 : 0)}:${attempt}`,
        });
        content = res.content;
        model = res.model;
        tokensIn += res.inputTokens;
        tokensOut += res.outputTokens;
        await logGenerationEvent({ companyId: company.id, websiteId: website.id, generator: res.generator, model: res.model, ok: true, inputTokens: res.inputTokens, outputTokens: res.outputTokens });
      } catch (err) {
        const msg = (err as Error).message;
        await logGenerationEvent({ companyId: company.id, websiteId: website.id, generator: deps.generator.kind, model: null, ok: false, error: msg });
        if (err instanceof GenerationError && err.retryable && attempt < MAX_REPAIR_ATTEMPTS) {
          feedback = [`De vorige poging leverde geen bruikbaar resultaat op (${msg}). Lever volledige, geldige teksten volgens het schema.`];
          continue;
        }
        fatal = msg;
        break;
      }

      // 2. Renderen + 3. QA
      const html = renderForCompany(company, content, { preview: true, slug: website.slug, senderName });
      const { checks, websiteScore } = await runStaticQa({ html, content, facts: buildFacts(company), previewUrl, production });
      const browser = deps.browserQa ? await deps.browserQa(html) : null;
      const allChecks: QaCheck[] = [...checks, ...browserChecks(browser)];
      const passed = allChecks.every((c) => c.passed || c.severity !== "error");
      lastReport = { passed, checks: allChecks, websiteScore, browser, ranAt: new Date().toISOString() };
      lastContent = content;
      lastHtml = html;

      if (passed) break;
      const { repairable, blocking } = summarizeFailures(allChecks);
      logger.warn("Website-QA afgekeurd", { companyId, attempt, repairable, blocking });
      if (blocking.length || !repairable.length) break; // niet met AI op te lossen
      feedback = repairable;
    }
  } catch (err) {
    fatal = `Onverwachte fout: ${(err as Error).message}`;
    logger.error("Websitegeneratie gecrasht", { companyId, err });
  }

  const repairs = Math.min(attempt, MAX_REPAIR_ATTEMPTS);
  const common = {
    model,
    generator: deps.generator.kind,
    input_tokens: (website.input_tokens ?? 0) + tokensIn,
    output_tokens: (website.output_tokens ?? 0) + tokensOut,
    generation_ms: Date.now() - started,
    repair_attempts: repairs,
    revision_count: website.revision_count + (isRevision ? 1 : 0),
    template: `${profile.key}/${lastContent?.style.layout ?? "-"}/${lastContent?.style.palette ?? "-"}`,
  };

  if (!fatal && lastReport?.passed && lastContent && lastHtml) {
    website = await updateWebsite(website.id, {
      ...common,
      status: "published",
      content: lastContent,
      html: lastHtml,
      qa_report: lastReport,
      qa_passed: true,
      preview_url: previewUrl,
      error: null,
      generated_at: "now()",
      published_at: "now()",
    });
    await setStatus(
      company.id,
      "WEBSITE_READY",
      null,
      `Website ${isRevision ? "opnieuw " : ""}gegenereerd en gepubliceerd${repairs ? ` na ${repairs} reparatiepoging(en)` : ""}: ${previewUrl}`,
    );
    return { website, qa: lastReport, attempts: attempt + 1, published: true };
  }

  const failures = lastReport ? summarizeFailures(lastReport.checks) : { repairable: [], blocking: [] };
  const reason =
    fatal ??
    `Website faalde de kwaliteitscontrole${repairs >= MAX_REPAIR_ATTEMPTS ? ` na ${MAX_REPAIR_ATTEMPTS} reparatiepogingen` : ""}: ${[...failures.blocking, ...failures.repairable].slice(0, 3).join(" | ")}`;
  if (wasPublished) {
    // De eerder goedgekeurde versie blijft online (de link kan al gemaild zijn).
    website = await updateWebsite(website.id, {
      status: "published",
      repair_attempts: repairs,
      input_tokens: common.input_tokens,
      output_tokens: common.output_tokens,
      error: `Nieuwe versie afgekeurd: ${reason}`.slice(0, 2000),
    });
    await setStatus(company.id, "NEEDS_REVIEW", `Nieuwe versie afgekeurd; vorige versie blijft online. ${reason}`.slice(0, 1000), `Nieuwe websiteversie afgekeurd — vorige versie blijft online. ${reason.slice(0, 300)}`);
    return { website, qa: lastReport ?? { passed: false, checks: [], websiteScore: null, browser: null, ranAt: new Date().toISOString() }, attempts: attempt + 1, published: false };
  }
  website = await updateWebsite(website.id, {
    ...common,
    status: "needs_review",
    content: lastContent,
    html: lastHtml,
    qa_report: lastReport,
    qa_passed: false,
    preview_url: null,
    error: reason.slice(0, 2000),
  });
  await setStatus(company.id, "NEEDS_REVIEW", reason.slice(0, 1000), `Website niet gepubliceerd — handmatige controle nodig. ${reason.slice(0, 300)}`);
  logger.warn("Website naar handmatige controle", { companyId, previousStatus, reason });
  return { website, qa: lastReport ?? { passed: false, checks: [], websiteScore: null, browser: null, ranAt: new Date().toISOString() }, attempts: attempt + 1, published: false };
}

/** Rendert de site opnieuw zonder voorbeeldbalk, voor oplevering/afzonderlijke publicatie. */
export async function exportWebsiteHtml(websiteId: string): Promise<{ filename: string; html: string }> {
  const website = await queryOne<WebsiteRow>(`select * from websites where id = $1`, [websiteId]);
  if (!website?.content) throw new AppError("Deze website heeft nog geen inhoud.", 404, "not_found");
  if (!website.qa_passed) throw new AppError("Alleen websites die de kwaliteitscontrole doorstaan kunnen geëxporteerd worden.", 409, "qa_failed");
  const company = await getCompanyOrThrow(website.company_id);
  const html = renderForCompany(company, website.content as SiteContent, { preview: false, slug: website.slug, senderName: "" });
  return { filename: `${company.slug}.html`, html };
}
