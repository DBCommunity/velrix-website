/**
 * Contact-classificatie (Nederlandse/EU-regels voor commerciële e-mail).
 *
 * Achtergrond (geen juridisch advies): ongevraagde commerciële e-mail aan
 * rechtspersonen via een algemeen zakelijk adres is onder voorwaarden
 * toegestaan; aan natuurlijke personen (waaronder vaak eenmanszaken) in
 * principe alleen met toestemming. Daarom: bij elke twijfel → NEEDS_REVIEW.
 *
 * SAFE_TO_REVIEW betekent NIET "automatisch mailen" — het betekent dat er
 * geen bekende blokkade is en jij de lead kunt beoordelen. Verzending vereist
 * altijd jouw handmatige goedkeuring (Fase 4).
 */

export const CONTACT_CLASSIFICATIONS = [
  "SAFE_TO_REVIEW",
  "NEEDS_REVIEW",
  "DO_NOT_CONTACT",
  "WEBSITE_ONLY",
] as const;
export type ContactClassification = (typeof CONTACT_CLASSIFICATIONS)[number];

export const CLASSIFICATION_LABELS: Record<ContactClassification, string> = {
  SAFE_TO_REVIEW: "Safe to review",
  NEEDS_REVIEW: "Needs review",
  DO_NOT_CONTACT: "Do not contact",
  WEBSITE_ONLY: "Geen e-mail",
};

export const CLASSIFICATION_COLORS: Record<ContactClassification, string> = {
  SAFE_TO_REVIEW: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  NEEDS_REVIEW: "bg-orange-50 text-orange-800 ring-orange-200",
  DO_NOT_CONTACT: "bg-rose-100 text-rose-700 ring-rose-200",
  WEBSITE_ONLY: "bg-slate-100 text-slate-600 ring-slate-200",
};

export const LEGAL_FORMS = [
  "unknown",
  "eenmanszaak",
  "vof",
  "cv",
  "maatschap",
  "bv",
  "nv",
  "stichting",
  "vereniging",
  "cooperatie",
] as const;
export type LegalForm = (typeof LEGAL_FORMS)[number];

export const LEGAL_FORM_LABELS: Record<LegalForm, string> = {
  unknown: "Onbekend",
  eenmanszaak: "Eenmanszaak",
  vof: "Vof",
  cv: "CV",
  maatschap: "Maatschap",
  bv: "B.V.",
  nv: "N.V.",
  stichting: "Stichting",
  vereniging: "Vereniging",
  cooperatie: "Coöperatie",
};

/** Rechtsvormen die geen natuurlijk persoon zijn (geen eenmanszaak). */
const NON_NATURAL_PERSON: ReadonlySet<LegalForm> = new Set([
  "bv",
  "nv",
  "stichting",
  "vereniging",
  "cooperatie",
  "vof",
  "cv",
  "maatschap",
]);

/** Algemene, functionele mailboxen (geen persoon). */
const GENERIC_LOCAL_PARTS = new Set([
  "info", "contact", "sales", "office", "hallo", "hello", "hi", "welkom", "mail", "post",
  "service", "klantenservice", "support", "receptie", "balie", "reserveren", "reservering",
  "reserveringen", "reservations", "afspraak", "afspraken", "boeken", "booking", "bookings",
  "administratie", "planning", "verkoop", "werkplaats", "praktijk", "salon", "team", "studio",
  "bestellingen", "bestel", "orders", "offerte", "offertes", "kantoor", "algemeen", "vragen",
  "info.nl", "inbox", "mailbox", "secretariaat", "facturen", "winkel", "shop", "webshop",
  "restaurant", "keuken", "garage", "kapsalon", "rijschool",
]);

const FREEMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.nl", "outlook.com", "outlook.nl",
  "live.nl", "live.com", "msn.com", "yahoo.com", "yahoo.nl", "icloud.com", "me.com",
  "ziggo.nl", "kpnmail.nl", "planet.nl", "home.nl", "hetnet.nl", "xs4all.nl", "kpnplanet.nl",
  "chello.nl", "casema.nl", "upcmail.nl", "telfort.nl", "tele2.nl", "online.nl", "quicknet.nl",
  "proton.me", "protonmail.com", "gmx.com", "gmx.net",
]);

export type EmailKind = "generic" | "business_named" | "personal";

export interface EmailAnalysis {
  kind: EmailKind;
  freemail: boolean;
  local: string;
  domain: string;
}

function nameTokens(businessName: string): string[] {
  return businessName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !["demo", "voorbeeld"].includes(t));
}

/** Is dit een algemeen zakelijk adres (info@), een adres met de bedrijfsnaam, of (mogelijk) persoonlijk? */
export function analyzeEmail(email: string, businessName = ""): EmailAnalysis {
  const [rawLocal, rawDomain = ""] = email.trim().toLowerCase().split("@");
  const local = rawLocal.replace(/\+.*$/, "");
  const domain = rawDomain;
  const freemail = FREEMAIL_DOMAINS.has(domain);

  const base = local.split(/[._-]/)[0];
  if (GENERIC_LOCAL_PARTS.has(local) || GENERIC_LOCAL_PARTS.has(base)) {
    return { kind: "generic", freemail, local, domain };
  }
  const compactLocal = local.replace(/[^a-z0-9]/g, "");
  if (nameTokens(businessName).some((t) => compactLocal.includes(t))) {
    return { kind: "business_named", freemail, local, domain };
  }
  // jan@, peter@, jan.jansen@, j.jansen@, of iets anders onbekends → behandelen als persoonlijk.
  return { kind: "personal", freemail, local, domain };
}

/** Herken de rechtsvorm uit bedrijfsnaam of websitetekst (alleen als het er letterlijk staat). */
export function detectLegalForm(businessName: string, websiteText = ""): LegalForm {
  const sources = [businessName, websiteText.slice(-20_000)];
  for (const s of sources) {
    if (!s) continue;
    if (/\beenmanszaak\b/i.test(s)) return "eenmanszaak";
    // Hoofdletter-gevoelig: "bv." betekent in lopende tekst vaak "bijvoorbeeld".
    if (/\bB\.\s?V\.?(?![a-z])|\bBV\b/.test(s)) return "bv";
    if (/\bN\.\s?V\.(?![a-z])|\bNV\b/.test(s)) return "nv";
    if (/\bV\.?O\.?F\.?(?![a-z])|\bVof\b/.test(s)) return "vof";
    if (/^stichting\b/i.test(s.trim()) || /\bStichting\s+[A-Z]/.test(s)) return "stichting";
    if (/\bcoöperatie\b|\bcooperatie\b|\bU\.A\.(?![a-z])/i.test(s)) return "cooperatie";
  }
  return "unknown";
}

export interface ClassificationInput {
  email: string | null;
  businessName: string;
  legalForm: LegalForm;
  doNotContact: boolean;
  previouslyContacted?: boolean;
}

export interface ClassificationResult {
  classification: ContactClassification;
  reasons: string[];
}

export function classifyContact(input: ClassificationInput): ClassificationResult {
  if (input.doNotContact) {
    return { classification: "DO_NOT_CONTACT", reasons: ["Staat op de afmeldlijst (opt-out)."] };
  }
  if (!input.email) {
    return {
      classification: "WEBSITE_ONLY",
      reasons: ["Geen publiek zakelijk e-mailadres gevonden — alleen benaderbaar via andere kanalen."],
    };
  }

  const reasons: string[] = [];
  const a = analyzeEmail(input.email, input.businessName);
  if (a.kind === "personal") reasons.push(`Mogelijk persoonlijk e-mailadres (${a.local}@).`);
  if (a.freemail) reasons.push(`Adres bij een consumentenprovider (${a.domain}) — vaak persoonlijk.`);
  if (input.legalForm === "eenmanszaak") {
    reasons.push("Eenmanszaak: geldt vaak als natuurlijk persoon (toestemming vereist).");
  } else if (!NON_NATURAL_PERSON.has(input.legalForm)) {
    reasons.push("Rechtsvorm onbekend — controleer in het KvK-register of het geen eenmanszaak is.");
  }
  if (input.previouslyContacted) reasons.push("Dit bedrijf is al eerder benaderd.");

  if (reasons.length) return { classification: "NEEDS_REVIEW", reasons };
  return {
    classification: "SAFE_TO_REVIEW",
    reasons: [
      `Algemeen zakelijk adres (${a.local}@${a.domain}) van een ${LEGAL_FORM_LABELS[input.legalForm]}.`,
      "Nog steeds handmatige goedkeuring nodig vóór verzending.",
    ],
  };
}
