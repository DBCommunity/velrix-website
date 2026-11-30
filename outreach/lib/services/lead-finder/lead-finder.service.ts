/**
 * Lead finder — Fase 2: FIND → CHECK → SCORE → STORE (→ DISPLAY in dashboard).
 * Genereert GEEN websites en verstuurt GEEN e-mail.
 *
 * Verloop van een zoekactie:
 * 1. startDiscovery(): locatie bepalen, Places doorzoeken per categorie,
 *    normaliseren, filteren (radius, gesloten), ontdubbelen → kandidaten opslaan.
 * 2. processNextBatch(): per batch van 10 kandidaten (parallel, geïsoleerd)
 *    website controleren, classificeren, scoren en opslaan. Het dashboard roept
 *    dit herhaald aan en toont zo live de voortgang. Werkt ook op serverless
 *    hosting (elke aanroep is kort) en is hervatbaar.
 */
import {
  getCompanyOrThrow,
  hasBeenContacted,
  insertDiscoveredCompany,
  saveScoring,
  type DiscoveredCompanyData,
} from "@/database/repositories/companies";
import {
  claimCandidates,
  countOpenCandidates,
  createRun,
  finishCandidate,
  getActiveRun,
  getRunProgress,
  insertCandidates,
  updateRun,
  type CounterKey,
  type RunCounters,
  type RunProgress,
} from "@/database/repositories/discovery";
import { isOptedOut } from "@/database/repositories/optOuts";
import { cacheGeocode, getSettings } from "@/database/repositories/settings";
import type { Company, Settings } from "@/database/types";
import { query } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import type { CompanyStatus, WebsiteStatus } from "@/lib/statuses";
import type { DiscoverInput } from "@/lib/validation";
import { classifyContact, detectLegalForm, type LegalForm } from "../compliance/contact-classifier";
import { DEMO_SOURCE, assertNotDemoData, isDemoMode } from "../demo";
import { mapWithConcurrency } from "../util/batch";
import { createSafeFetcher, type PageFetcher } from "../website-checker/safe-fetch";
import { checkWebsite, type WebsiteCheckResult } from "../website-checker/website-checker.service";
import { planSearch } from "./cost";
import { DemoPlacesClient, createDemoFetcher } from "./demo-data";
import { GooglePlacesClient } from "./google-places.service";
import { dedupeInMemory, findDuplicate } from "./lead-deduplicator";
import { normalizePlace } from "./lead-normalizer";
import { calculateLeadScore } from "./lead-scorer";
import type { GeoPoint, NormalizedLead, PlacesClient } from "./types";

export const BATCH_SIZE = 10;
export const MAX_ATTEMPTS = 2;
export const SKIPPED_EXISTING_WEBSITE = "Skipped - existing website";

export interface LeadFinderDeps {
  places: PlacesClient & { requestCount?: number };
  fetcher: PageFetcher;
  demo: boolean;
  /** example.com-adressen toestaan (alleen demo/tests). */
  allowExampleEmails: boolean;
}

/** Kiest echte of demo-afhankelijkheden. Demo kan alleen met DEMO_MODE=true. */
export function defaultDeps(): LeadFinderDeps {
  if (isDemoMode()) {
    return { places: new DemoPlacesClient(), fetcher: createDemoFetcher(), demo: true, allowExampleEmails: true };
  }
  return { places: new GooglePlacesClient(), fetcher: createSafeFetcher(), demo: false, allowExampleEmails: false };
}

/** Alleen de website-checker (geen Places-key nodig). */
export function defaultFetcherDeps(): Pick<LeadFinderDeps, "fetcher" | "allowExampleEmails"> {
  return isDemoMode()
    ? { fetcher: createDemoFetcher(), allowExampleEmails: true }
    : { fetcher: createSafeFetcher(), allowExampleEmails: false };
}

// ---------------------------------------------------------------------------
// 1. Zoeken
// ---------------------------------------------------------------------------

async function resolveCenter(location: string, settings: Settings, places: PlacesClient): Promise<{ center: GeoPoint; geocoded: boolean }> {
  if (location === settings.location && settings.latitude !== null && settings.longitude !== null) {
    return { center: { latitude: settings.latitude, longitude: settings.longitude }, geocoded: false };
  }
  const g = await places.geocode(location);
  if (places.kind === "google") await cacheGeocode(location, g.latitude, g.longitude);
  return { center: { latitude: g.latitude, longitude: g.longitude }, geocoded: true };
}

export async function startDiscovery(input: DiscoverInput, deps: LeadFinderDeps = defaultDeps()): Promise<RunProgress> {
  const settings = await getSettings();

  // Kostenbescherming: harde limieten uit settings.
  if (input.max_results > settings.max_leads_per_search) {
    throw new AppError(
      `Maximaal ${settings.max_leads_per_search} resultaten per zoekactie (instelbaar via Instellingen → MAX_LEADS_PER_SEARCH).`,
      422,
      "limit_exceeded",
    );
  }
  const active = await getActiveRun();
  if (active) {
    throw new AppError("Er loopt al een zoekactie. Wacht tot die klaar is of hervat hem.", 409, "run_active");
  }

  const categories = input.category ? [input.category.toLowerCase()] : settings.categories;
  if (!categories.length) throw new AppError("Geen categorieën ingesteld.", 422);

  const needsGeocode = !(input.location === settings.location && settings.latitude !== null && settings.longitude !== null);
  const plan = planSearch({
    categories: categories.length,
    maxResults: input.max_results,
    pricePer1000Usd: Number(settings.places_cost_per_1000_usd),
    needsGeocode,
  });

  let run = await createRun({
    demo: deps.demo,
    location: input.location,
    latitude: null,
    longitude: null,
    radius_km: input.radius_km,
    categories,
    max_results: input.max_results,
    max_website_checks: settings.max_website_checks_per_run,
    estimated_cost_usd: deps.demo ? 0 : plan.estimatedCostUsd,
  });

  const startRequests = deps.places.requestCount ?? 0;
  try {
    const { center } = await resolveCenter(input.location, settings, deps.places);
    run = await updateRun(run.id, { latitude: center.latitude, longitude: center.longitude });

    const collected: NormalizedLead[] = [];
    let skippedClosed = 0;
    let outsideRadius = 0;

    for (const category of categories) {
      if (collected.length >= input.max_results) break;
      let pageToken: string | undefined;
      let categoryCount = 0;
      for (let page = 0; page < plan.pagesPerCategory; page++) {
        const res = await deps.places.textSearch({
          query: category,
          center,
          radiusMeters: input.radius_km * 1000,
          pageSize: plan.pageSize,
          pageToken,
        });
        for (const raw of res.places) {
          const lead = normalizePlace(raw, {
            category,
            center,
            source: deps.places.kind === "google" ? "google_places" : deps.places.kind,
          });
          if (!lead) continue;
          if (lead.business_status === "CLOSED_PERMANENTLY") {
            skippedClosed++;
            continue;
          }
          if (lead.distance_km !== null && lead.distance_km > input.radius_km) {
            outsideRadius++;
            continue;
          }
          if (!deps.demo) assertNotDemoData({ business_name: lead.business_name, source: lead.source });
          collected.push(lead);
          categoryCount++;
        }
        pageToken = res.nextPageToken;
        if (!pageToken || categoryCount >= plan.perCategory || collected.length >= input.max_results) break;
      }
    }

    const { unique, duplicates: inRunDuplicates } = dedupeInMemory(collected);
    const limited = unique.slice(0, input.max_results);

    // Bestaande leads meteen overslaan — kost geen website-check.
    const items: { lead: NormalizedLead; status: "pending" | "duplicate"; companyId?: string | null }[] = [];
    let dbDuplicates = 0;
    for (const lead of limited) {
      const dup = await findDuplicate(lead);
      if (dup) {
        dbDuplicates++;
        items.push({ lead, status: "duplicate", companyId: dup.companyId });
      } else {
        items.push({ lead, status: "pending" });
      }
    }
    await insertCandidates(run.id, items);

    const requests = (deps.places.requestCount ?? 0) - startRequests;
    run = await updateRun(
      run.id,
      { status: "processing" },
      {
        found: limited.length,
        duplicates: inRunDuplicates + dbDuplicates,
        skipped_closed: skippedClosed,
        outside_radius: outsideRadius,
        places_requests: requests,
      },
    );
    logger.info("Lead discovery: zoeken klaar", {
      runId: run.id,
      found: limited.length,
      duplicates: inRunDuplicates + dbDuplicates,
      requests,
    });
    if ((await countOpenCandidates(run.id)) === 0) {
      await updateRun(run.id, { status: "completed", completed: true });
    }
  } catch (err) {
    const requests = (deps.places.requestCount ?? 0) - startRequests;
    await updateRun(run.id, { status: "failed", error: (err as Error).message, completed: true }, { places_requests: requests });
    logger.error("Lead discovery mislukt", { runId: run.id, err });
    throw err;
  }
  return (await getRunProgress(run.id))!;
}

// ---------------------------------------------------------------------------
// 2. Controleren, classificeren, scoren en opslaan
// ---------------------------------------------------------------------------

function notCheckedResult(url: string | null, reason: string): WebsiteCheckResult {
  return {
    hasWebsite: Boolean(url),
    reachable: false,
    https: false,
    mobileFriendly: false,
    websiteQualityScore: 0,
    websiteStatus: url ? "unknown" : "none",
    checkStatus: url ? "skipped" : "ok",
    summary: url ? reason : "Geen website gevonden",
    url,
    finalUrl: null,
    httpStatus: null,
    redirects: [],
    responseTimeMs: null,
    title: null,
    metaDescription: null,
    internalPages: 0,
    checks: [],
    penalties: [],
    issues: url ? [reason] : ["Geen website"],
    emails: [],
    bestEmail: null,
    legalForm: "unknown",
    socialLinks: {},
    pagesFetched: 0,
    checkedAt: new Date().toISOString(),
  };
}

interface Evaluation {
  websiteStatus: WebsiteStatus;
  quality: number | null;
  email: string | null;
  emailSource: string | null;
  legalForm: LegalForm;
  classification: ReturnType<typeof classifyContact>;
  score: ReturnType<typeof calculateLeadScore>;
  status: CompanyStatus | null;
  statusReason: string | null;
  selectionReason: string | null;
  doNotContact: boolean;
}

/** Eén plek waar classificatie + lead score + status uit de feiten volgen. */
async function evaluate(args: {
  businessName: string;
  check: WebsiteCheckResult;
  checked: boolean;
  existingEmail: string | null;
  existingEmailSource: string | null;
  existingLegalForm: LegalForm;
  doNotContact: boolean;
  previouslyContacted: boolean;
  lead: {
    reviewCount: number | null;
    rating: number | null;
    category: string | null;
    phone: string | null;
    address: string | null;
    openingHours: Record<string, string> | null;
    businessStatus: string | null;
    distanceKm: number | null;
    city: string | null;
  };
  radiusKm: number;
}): Promise<Evaluation> {
  const { check } = args;
  const email = args.existingEmail ?? check.bestEmail?.email ?? null;
  const emailSource = args.existingEmail ? args.existingEmailSource : (check.bestEmail?.source ?? null);
  const legalForm: LegalForm =
    args.existingLegalForm !== "unknown"
      ? args.existingLegalForm
      : check.legalForm !== "unknown"
        ? check.legalForm
        : detectLegalForm(args.businessName);
  const doNotContact = args.doNotContact || (await isOptedOut(email));
  const websiteStatus: WebsiteStatus = args.checked || !check.url ? check.websiteStatus : "unknown";
  const quality = websiteStatus === "unknown" ? null : check.websiteQualityScore;

  const classification = classifyContact({
    email,
    businessName: args.businessName,
    legalForm,
    doNotContact,
    previouslyContacted: args.previouslyContacted,
  });
  const score = calculateLeadScore({
    businessName: args.businessName,
    websiteStatus,
    websiteQualityScore: quality,
    email,
    classification: classification.classification,
    reviewCount: args.lead.reviewCount,
    rating: args.lead.rating,
    category: args.lead.category,
    phone: args.lead.phone,
    address: args.lead.address,
    openingHours: args.lead.openingHours,
    businessStatus: args.lead.businessStatus,
    distanceKm: args.lead.distanceKm,
    radiusKm: args.radiusKm,
    city: args.lead.city,
    doNotContact,
    previouslyContacted: args.previouslyContacted,
  });

  let status: CompanyStatus | null = null;
  let statusReason: string | null = null;
  if (websiteStatus === "professional") {
    status = "SKIPPED";
    statusReason = SKIPPED_EXISTING_WEBSITE;
  }
  const selectionReason =
    websiteStatus === "professional"
      ? null
      : [check.summary, ...score.reasons.filter((r) => r.points > 0).slice(1, 4).map((r) => r.reason)]
          .filter(Boolean)
          .join(" · ");

  return {
    websiteStatus,
    quality,
    email,
    emailSource,
    legalForm,
    classification,
    score,
    status,
    statusReason,
    selectionReason,
    doNotContact,
  };
}

/** Compacte versie van het check-resultaat voor opslag (zonder grote velden). */
function storableCheck(c: WebsiteCheckResult) {
  return {
    hasWebsite: c.hasWebsite,
    reachable: c.reachable,
    https: c.https,
    mobileFriendly: c.mobileFriendly,
    websiteQualityScore: c.websiteQualityScore,
    websiteStatus: c.websiteStatus,
    checkStatus: c.checkStatus,
    summary: c.summary,
    url: c.url,
    finalUrl: c.finalUrl,
    httpStatus: c.httpStatus,
    redirects: c.redirects,
    responseTimeMs: c.responseTimeMs,
    title: c.title,
    metaDescription: c.metaDescription,
    internalPages: c.internalPages,
    checks: c.checks,
    penalties: c.penalties,
    issues: c.issues,
    emailsFound: c.emails,
    legalForm: c.legalForm,
    pagesFetched: c.pagesFetched,
    checkedAt: c.checkedAt,
  };
}

type CandidateOutcome =
  | { type: "duplicate"; companyId: string }
  | { type: "imported"; company: Company; websiteStatus: WebsiteStatus; classification: string; checked: boolean };

async function processLead(
  lead: NormalizedLead,
  runId: string,
  radiusKm: number,
  doCheck: boolean,
  deps: Pick<LeadFinderDeps, "fetcher" | "allowExampleEmails" | "demo">,
): Promise<CandidateOutcome> {
  if (!deps.demo) assertNotDemoData({ business_name: lead.business_name, source: lead.source });

  const dup = await findDuplicate(lead);
  if (dup) return { type: "duplicate", companyId: dup.companyId };

  const check = doCheck
    ? await checkWebsite(lead.website, {
        fetcher: deps.fetcher,
        businessName: lead.business_name,
        allowExampleEmails: deps.allowExampleEmails,
      })
    : notCheckedResult(lead.website, "Niet gecontroleerd: maximum aantal website-checks voor deze zoekactie bereikt");
  const checked = doCheck || !lead.website;

  const ev = await evaluate({
    businessName: lead.business_name,
    check,
    checked,
    existingEmail: null,
    existingEmailSource: null,
    existingLegalForm: "unknown",
    doNotContact: false,
    previouslyContacted: false,
    lead: {
      reviewCount: lead.review_count,
      rating: lead.rating,
      category: lead.category,
      phone: lead.phone,
      address: lead.address,
      openingHours: lead.opening_hours,
      businessStatus: lead.business_status,
      distanceKm: lead.distance_km,
      city: lead.city,
    },
    radiusKm,
  });

  const data: DiscoveredCompanyData = {
    business_name: lead.business_name,
    category: lead.category,
    address: lead.address,
    postal_code: lead.postal_code,
    city: lead.city,
    latitude: lead.latitude,
    longitude: lead.longitude,
    phone: lead.phone,
    phone_normalized: lead.phone_normalized,
    email: ev.email,
    email_source: ev.emailSource,
    existing_website: lead.website,
    website_domain: lead.website_domain,
    website_status: ev.websiteStatus,
    website_quality_score: ev.quality,
    website_check: checked && lead.website ? storableCheck(check) : null,
    website_check_status: check.checkStatus,
    website_check_reason: check.summary,
    lead_score: ev.score.score,
    lead_score_reasons: ev.score.reasons,
    selection_reason: ev.selectionReason,
    contact_classification: ev.classification.classification,
    contact_classification_reasons: ev.classification.reasons,
    legal_form: ev.legalForm,
    business_status: lead.business_status,
    distance_km: lead.distance_km,
    google_place_id: lead.google_place_id,
    google_maps_url: lead.google_maps_url,
    opening_hours: lead.opening_hours,
    rating: lead.rating,
    review_count: lead.review_count,
    social_links: check.socialLinks,
    extra: { primary_type: lead.primary_type },
    source: lead.source === "demo" ? DEMO_SOURCE : lead.source,
    status: ev.status ?? "NEW",
    status_reason: ev.statusReason,
    do_not_contact: ev.doNotContact,
    discovery_run_id: runId,
    checked,
  };

  try {
    const company = await insertDiscoveredCompany(data);
    return {
      type: "imported",
      company,
      websiteStatus: ev.websiteStatus,
      classification: ev.classification.classification,
      checked: doCheck && Boolean(lead.website),
    };
  } catch (err) {
    // Race: tegelijk door een ander proces toegevoegd → duplicaat.
    if ((err as { code?: string }).code === "23505") {
      const again = await findDuplicate(lead);
      if (again) return { type: "duplicate", companyId: again.companyId };
    }
    throw err;
  }
}

export async function processNextBatch(
  runId: string,
  deps: Pick<LeadFinderDeps, "fetcher" | "allowExampleEmails"> = defaultFetcherDeps(),
  batchSize = BATCH_SIZE,
): Promise<RunProgress> {
  const progress = await getRunProgress(runId);
  if (!progress) throw new AppError("Zoekactie niet gevonden", 404, "not_found");
  if (progress.status !== "processing") return progress;
  if (progress.demo && !isDemoMode()) {
    throw new AppError("Deze zoekactie gebruikt demo-data; zet DEMO_MODE=true om hem af te ronden.", 409);
  }
  const runDeps = { ...deps, demo: progress.demo };

  const candidates = await claimCandidates(runId, batchSize);
  if (!candidates.length) {
    if ((await countOpenCandidates(runId)) === 0) {
      await updateRun(runId, { status: "completed", completed: true });
    }
    return (await getRunProgress(runId))!;
  }

  // Website-check-budget verdelen (kostenbescherming).
  let budget = Math.max(0, progress.max_website_checks - progress.website_checks);
  const plan = candidates.map((c) => {
    const doCheck = Boolean(c.payload.website) && budget > 0;
    if (doCheck) budget--;
    return { candidate: c, doCheck };
  });

  const results = await mapWithConcurrency(plan, BATCH_SIZE, ({ candidate, doCheck }) =>
    processLead(candidate.payload, runId, progress.radius_km, doCheck, runDeps),
  );

  const inc: RunCounters = {};
  const bump = (k: CounterKey, n = 1) => (inc[k] = (inc[k] ?? 0) + n);
  for (let i = 0; i < results.length; i++) {
    const { candidate, doCheck } = plan[i];
    const r = results[i];
    if (doCheck) bump("website_checks");
    if (!r.ok) {
      const final = candidate.attempts >= MAX_ATTEMPTS;
      logger.error("Kandidaat verwerken mislukt", { runId, place: candidate.place_id, final, error: r.error.message });
      await finishCandidate(candidate.id, final ? "error" : "pending", null, r.error.message);
      if (final) bump("errors");
      continue;
    }
    const out = r.value;
    if (out.type === "duplicate") {
      bump("duplicates");
      await finishCandidate(candidate.id, "duplicate", out.companyId);
      continue;
    }
    bump("new_count");
    if (out.websiteStatus === "none") bump("no_website");
    else if (["broken", "outdated", "social_only"].includes(out.websiteStatus)) bump("poor_website");
    else if (out.websiteStatus === "professional") bump("good_website");
    if (out.classification === "NEEDS_REVIEW") bump("needs_review");
    await finishCandidate(candidate.id, "imported", out.company.id);
  }

  await updateRun(runId, {}, inc);
  if ((await countOpenCandidates(runId)) === 0) {
    await updateRun(runId, { status: "completed", completed: true });
  }
  return (await getRunProgress(runId))!;
}

/** Draait een volledige zoekactie in één keer (scripts/tests). Het dashboard doet dit stap voor stap. */
export async function runDiscoveryToCompletion(input: DiscoverInput, deps: LeadFinderDeps = defaultDeps()): Promise<RunProgress> {
  let progress = await startDiscovery(input, deps);
  for (let guard = 0; progress.status === "processing" && guard < 1000; guard++) {
    progress = await processNextBatch(progress.id, deps);
  }
  return progress;
}

export async function cancelRun(runId: string): Promise<RunProgress> {
  const run = await getRunProgress(runId);
  if (!run) throw new AppError("Zoekactie niet gevonden", 404, "not_found");
  if (run.status === "processing" || run.status === "searching") {
    await updateRun(runId, { status: "cancelled", completed: true });
  }
  return (await getRunProgress(runId))!;
}

// ---------------------------------------------------------------------------
// Bestaande leads (opnieuw) controleren en scoren
// ---------------------------------------------------------------------------

/** Herberekent classificatie + lead score uit opgeslagen gegevens (bijv. na bewerken). */
export async function rescoreCompany(id: string, check?: WebsiteCheckResult): Promise<Company> {
  const company = await getCompanyOrThrow(id);
  const settings = await getSettings();
  const previouslyContacted = await hasBeenContacted(id);

  const stored = company.website_check as Partial<WebsiteCheckResult> | null;
  const effectiveCheck: WebsiteCheckResult =
    check ??
    ({
      ...notCheckedResult(company.existing_website, company.website_check_reason ?? "Website nog niet gecontroleerd"),
      websiteStatus: company.website_status,
      websiteQualityScore: company.website_quality_score ?? 0,
      summary: company.website_check_reason ?? stored?.summary ?? "",
    } as WebsiteCheckResult);
  const checked = Boolean(check) || company.website_status !== "unknown";

  const ev = await evaluate({
    businessName: company.business_name,
    check: effectiveCheck,
    checked,
    existingEmail: company.email,
    existingEmailSource: company.email_source,
    existingLegalForm: company.legal_form,
    doNotContact: company.do_not_contact,
    previouslyContacted,
    lead: {
      reviewCount: company.review_count,
      rating: company.rating !== null ? Number(company.rating) : null,
      category: company.category,
      phone: company.phone,
      address: company.address,
      openingHours: company.opening_hours,
      businessStatus: company.business_status,
      distanceKm: company.distance_km !== null ? Number(company.distance_km) : null,
      city: company.city,
    },
    radiusKm: settings.search_radius_km,
  });

  // Status alleen automatisch aanpassen bij vroege pipeline-statussen.
  let status: CompanyStatus | undefined;
  let statusReason: string | null | undefined;
  const early = ["NEW", "RESEARCHING", "QUALIFIED", "NEEDS_REVIEW"].includes(company.status);
  if (ev.status === "SKIPPED" && early) {
    status = "SKIPPED";
    statusReason = SKIPPED_EXISTING_WEBSITE;
  } else if (company.status === "SKIPPED" && company.status_reason === SKIPPED_EXISTING_WEBSITE && ev.websiteStatus !== "professional") {
    status = "NEW";
    statusReason = null;
  }

  const updated = await saveScoring(id, {
    ...(check
      ? {
          website_status: ev.websiteStatus,
          website_quality_score: ev.quality,
          website_check: company.existing_website ? storableCheck(check) : null,
          website_check_status: check.checkStatus,
          website_check_reason: check.summary,
          social_links: { ...company.social_links, ...check.socialLinks },
          checked: true,
        }
      : {}),
    email: company.email ? undefined : ev.email,
    email_source: company.email ? undefined : ev.emailSource,
    legal_form: ev.legalForm,
    lead_score: ev.score.score,
    lead_score_reasons: ev.score.reasons,
    contact_classification: ev.classification.classification,
    contact_classification_reasons: ev.classification.reasons,
    selection_reason: ev.selectionReason,
    status,
    status_reason: statusReason,
  });
  if (status && status !== company.status) {
    await query(
      `insert into activity_log (company_id, type, message, data) values ($1, 'status_change', $2, $3)`,
      [id, `Status automatisch: ${company.status} → ${status}${statusReason ? ` (${statusReason})` : ""}`, JSON.stringify({ from: company.status, to: status, by: "system" })],
    );
  }
  return updated;
}

/** POST /api/leads/:id/check-website */
export async function checkCompanyWebsite(
  id: string,
  deps: Pick<LeadFinderDeps, "fetcher" | "allowExampleEmails"> = defaultFetcherDeps(),
): Promise<Company> {
  const company = await getCompanyOrThrow(id);
  const check = await checkWebsite(company.existing_website, {
    fetcher: deps.fetcher,
    businessName: company.business_name,
    allowExampleEmails: deps.allowExampleEmails,
  });
  const updated = await rescoreCompany(id, check);
  await query(`insert into activity_log (company_id, type, message) values ($1, 'website_check', $2)`, [
    id,
    `Website gecontroleerd: ${check.summary}. Lead score ${updated.lead_score}.`,
  ]);
  return updated;
}

/** POST /api/leads/check-websites — batch, met limiet en foutisolatie. */
export async function checkWebsitesBatch(
  opts: { ids?: string[]; limit?: number },
  deps: Pick<LeadFinderDeps, "fetcher" | "allowExampleEmails"> = defaultFetcherDeps(),
): Promise<{ requested: number; checked: number; failed: { id: string; error: string }[]; limit: number }> {
  const settings = await getSettings();
  const limit = Math.min(opts.limit ?? settings.max_website_checks_per_run, settings.max_website_checks_per_run);
  const rows = opts.ids?.length
    ? await query<{ id: string }>(
        `select id from companies where id = any($1::uuid[]) and existing_website is not null limit $2`,
        [opts.ids, limit],
      )
    : await query<{ id: string }>(
        `select id from companies
          where existing_website is not null and website_check_status in ('not_checked','skipped')
          order by created_at limit $1`,
        [limit],
      );
  const results = await mapWithConcurrency(rows, BATCH_SIZE, (r) => checkCompanyWebsite(r.id, deps));
  const failed = results
    .map((r, i) => (r.ok ? null : { id: rows[i].id, error: r.error.message }))
    .filter(Boolean) as { id: string; error: string }[];
  for (const f of failed) logger.error("Website-check mislukt", f);
  return { requested: rows.length, checked: rows.length - failed.length, failed, limit };
}

