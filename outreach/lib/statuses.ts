/** Alle lead-statussen in pipeline-volgorde. */
export const COMPANY_STATUSES = [
  "NEW",
  "RESEARCHING",
  "QUALIFIED",
  "WEBSITE_GENERATING",
  "WEBSITE_READY",
  "EMAIL_READY",
  "EMAIL_SENT",
  "OPENED",
  "CLICKED",
  "REPLIED",
  "INTERESTED",
  "SOLD",
  "REJECTED",
  "SKIPPED",
  "NEEDS_REVIEW",
] as const;

export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

export const STATUS_LABELS: Record<CompanyStatus, string> = {
  NEW: "Nieuw",
  RESEARCHING: "Onderzoek",
  QUALIFIED: "Gekwalificeerd",
  WEBSITE_GENERATING: "Website wordt gemaakt",
  WEBSITE_READY: "Website klaar",
  EMAIL_READY: "E-mail klaar",
  EMAIL_SENT: "E-mail verstuurd",
  OPENED: "Geopend",
  CLICKED: "Geklikt",
  REPLIED: "Gereageerd",
  INTERESTED: "Geïnteresseerd",
  SOLD: "Verkocht",
  REJECTED: "Afgewezen",
  SKIPPED: "Overgeslagen",
  NEEDS_REVIEW: "Handmatige controle",
};

/**
 * Statussen die alleen het systeem mag zetten (op basis van echte gebeurtenissen:
 * generatie gestart, mail daadwerkelijk verstuurd, open/klik getrackt). Zo kan
 * het dashboard nooit "verstuurd" tonen voor een mail die niet verstuurd is.
 */
export const SYSTEM_ONLY_STATUSES: ReadonlySet<CompanyStatus> = new Set([
  "WEBSITE_GENERATING",
  "EMAIL_SENT",
  "OPENED",
  "CLICKED",
]);

/** Statussen waarin een bedrijf nooit (meer) gemaild mag worden. */
export const NO_CONTACT_STATUSES: ReadonlySet<CompanyStatus> = new Set([
  "REJECTED",
  "SKIPPED",
  "NEEDS_REVIEW",
  "SOLD",
]);

export function isCompanyStatus(value: unknown): value is CompanyStatus {
  return typeof value === "string" && (COMPANY_STATUSES as readonly string[]).includes(value);
}

export interface TransitionCheck {
  ok: boolean;
  reason?: string;
}

/**
 * Mag een gebruiker handmatig van `from` naar `to`?
 * - system-only statussen kunnen niet handmatig gezet worden
 * - een bedrijf op de opt-out-lijst kan niet terug naar een outreach-status
 */
export function canManuallyTransition(
  from: CompanyStatus,
  to: CompanyStatus,
  opts: { doNotContact: boolean },
): TransitionCheck {
  if (from === to) return { ok: false, reason: "Status is al " + STATUS_LABELS[to] };
  if (SYSTEM_ONLY_STATUSES.has(to)) {
    return {
      ok: false,
      reason: `"${STATUS_LABELS[to]}" wordt automatisch gezet door het systeem.`,
    };
  }
  if (opts.doNotContact && (to === "QUALIFIED" || to === "EMAIL_READY")) {
    return {
      ok: false,
      reason: "Dit bedrijf staat op de opt-out-lijst en mag niet benaderd worden.",
    };
  }
  return { ok: true };
}

export const STATUS_COLORS: Record<CompanyStatus, string> = {
  NEW: "bg-slate-100 text-slate-700 ring-slate-200",
  RESEARCHING: "bg-sky-50 text-sky-700 ring-sky-200",
  QUALIFIED: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  WEBSITE_GENERATING: "bg-violet-50 text-violet-700 ring-violet-200",
  WEBSITE_READY: "bg-violet-100 text-violet-800 ring-violet-300",
  EMAIL_READY: "bg-amber-50 text-amber-800 ring-amber-200",
  EMAIL_SENT: "bg-blue-50 text-blue-700 ring-blue-200",
  OPENED: "bg-cyan-50 text-cyan-700 ring-cyan-200",
  CLICKED: "bg-teal-50 text-teal-700 ring-teal-200",
  REPLIED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  INTERESTED: "bg-emerald-100 text-emerald-800 ring-emerald-300",
  SOLD: "bg-green-600 text-white ring-green-700",
  REJECTED: "bg-rose-50 text-rose-700 ring-rose-200",
  SKIPPED: "bg-zinc-100 text-zinc-500 ring-zinc-200",
  NEEDS_REVIEW: "bg-orange-100 text-orange-800 ring-orange-300",
};

export const WEBSITE_STATUSES = [
  "unknown",
  "none",
  "broken",
  "outdated",
  "social_only",
  "professional",
] as const;
export type WebsiteStatus = (typeof WEBSITE_STATUSES)[number];

export const WEBSITE_STATUS_LABELS: Record<WebsiteStatus, string> = {
  unknown: "Nog niet gecontroleerd",
  none: "A · Geen website",
  broken: "B · Website werkt niet",
  outdated: "C · Verouderd / slecht",
  social_only: "D · Alleen social media",
  professional: "E · Professionele website",
};
