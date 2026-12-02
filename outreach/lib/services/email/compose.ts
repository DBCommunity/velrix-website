/**
 * Stelt de persoonlijke verkoopmail op uit ECHTE gegevens: de situatie van de
 * huidige website (website-check uit Fase 2) en wat er in de gegenereerde site
 * zit (Fase 3). Geen AI-aanroep, dus geen verzonnen claims en geen kosten.
 *
 * Vaste onderdelen (prijs, link, ondertekening, KvK, afmeldlink) komen altijd
 * uit settings; de afzendergegevens en afmeldlink staan in een footer die bij
 * het versturen automatisch wordt toegevoegd en niet weggehaald kan worden.
 */
import type { Company, Settings } from "@/database/types";
import { formatEuro } from "@/lib/format";
import type { SiteContent } from "../website-generator/content-schema";
import { hashString, profileFor } from "../website-generator/profiles";
import { socialPlatform } from "../website-checker/website-checker.service";

export interface DraftEmail {
  subject: string;
  body: string;
}

const PLATFORM_NAMES: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  linktree: "Linktree",
  treatwell: "Treatwell",
  salonized: "Salonized",
  thuisbezorgd: "Thuisbezorgd",
  werkspot: "Werkspot",
};

/** Mislukte website-checks vertaald naar gewone taal (alleen wat echt gemeten is). */
const ISSUE_PHRASES: Record<string, string> = {
  viewport: "niet goed werkt op een mobiele telefoon",
  responsive: "niet goed werkt op een mobiele telefoon",
  cta: "geen duidelijke knop heeft om contact op te nemen",
  https: "geen beveiligde verbinding (https) heeft",
  contact: "het lastig maakt om contact op te nemen",
  opening_hours: "jullie openingstijden niet laat zien",
  services: "weinig vertelt over wat jullie aanbieden",
};

function pick<T>(items: T[], seed: number): T {
  return items[seed % items.length];
}

function joinNl(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} en ${parts[parts.length - 1]}`;
}

export function situationSentence(c: Company): string {
  switch (c.website_status) {
    case "none":
      return "zag dat jullie nog geen eigen website hebben";
    case "social_only": {
      const platform = c.existing_website ? socialPlatform(c.existing_website) : Object.keys(c.social_links ?? {})[0];
      const name = platform ? (PLATFORM_NAMES[platform] ?? platform) : "social media";
      return `zag dat jullie vooral via ${name} te vinden zijn, maar nog geen eigen website hebben`;
    }
    case "broken":
      return "zag dat jullie website op dit moment niet goed bereikbaar is";
    case "outdated": {
      const check = (c.website_check ?? null) as { checks?: { id: string; passed: boolean }[] } | null;
      const failed = [...new Set((check?.checks ?? []).filter((x) => !x.passed && ISSUE_PHRASES[x.id]).map((x) => ISSUE_PHRASES[x.id]))];
      return failed.length
        ? `zag dat jullie huidige website ${joinNl(failed.slice(0, 2))}`
        : "zag dat jullie huidige website wat verouderd is";
    }
    default:
      return "keek even naar hoe jullie online te vinden zijn";
  }
}

const CTA_HIGHLIGHT: Record<string, string> = {
  afspraak: "een duidelijke knop om direct een afspraak te maken",
  reserveren: "een duidelijke knop om direct te reserveren",
  offerte: "een duidelijke knop om een offerte aan te vragen",
  bellen: "een knop waarmee klanten jullie met één tik kunnen bellen",
  proefles: "een duidelijke knop om een proefles te plannen",
  kennismaking: "een duidelijke knop om een kennismaking te plannen",
};

export function highlights(c: Company, content: SiteContent | null): string[] {
  const profile = profileFor(c.category);
  const out: string[] = [CTA_HIGHLIGHT[profile.ctaKind]];
  if (c.rating !== null && (c.review_count ?? 0) >= 3) {
    out.push(`jullie Google-beoordeling van ${String(Number(c.rating)).replace(".", ",")} sterren`);
  }
  if (c.opening_hours && Object.keys(c.opening_hours).length) out.push("jullie openingstijden overzichtelijk op een rij");
  if (content && profile.sections.includes("services")) out.push("een overzicht van wat jullie aanbieden");
  out.push("een opzet die op mobiel net zo goed werkt als op de computer");
  return out.slice(0, 3);
}

/** "€200" i.p.v. "€ 200" (zoals in de verkoopzin). */
const euro = (cents: number, currency: string) => formatEuro(cents, currency).replace(/\s/g, "");

export function priceParagraph(s: Settings): string {
  const price = euro(s.price_cents, s.currency);
  const lines = [
    `Als jullie de website willen gebruiken, kan ik hem volledig voor jullie opleveren. De volledige website kan voor ${price} worden overgenomen. Dat is een eenmalig bedrag.`,
  ];
  if (s.maintenance_offer_enabled && s.maintenance_price_cents !== null) {
    lines.push(
      `Hosting en onderhoud kan ik desgewenst apart verzorgen voor ${euro(s.maintenance_price_cents, s.currency)} per ${s.maintenance_interval === "year" ? "jaar" : "maand"}; dat is niet verplicht.`,
    );
  } else {
    lines.push("Om hem op jullie eigen domeinnaam online te zetten is daarnaast hosting nodig; daar help ik graag bij.");
  }
  return lines.join(" ");
}

export function signature(s: Settings): string {
  return [s.email_sender_name, s.sender_company_name, s.email_reply_to || s.email_sender_address, s.sender_phone]
    .filter((x) => x && x.trim())
    .join("\n");
}

export function composeDraft(args: { company: Company; content: SiteContent | null; settings: Settings; previewUrl: string }): DraftEmail {
  const { company: c, settings: s, previewUrl } = args;
  const name = c.business_name;
  const seed = hashString(`${c.id}:${name}`);
  const where = c.source === "google_places" || c.google_place_id ? " op Google Maps" : "";

  const opening = pick(
    [
      `Ik kwam ${name}${where} tegen en ${situationSentence(c)}.`,
      `Toen ik ${name}${where} tegenkwam, ${situationSentence(c).replace(/^zag/, "zag ik")}.`,
    ],
    seed,
  );
  const offer = pick(
    [
      "Daarom heb ik alvast vrijblijvend een voorbeeldwebsite voor jullie gemaakt. Je kunt hem hier bekijken:",
      "Daarom heb ik alvast, geheel vrijblijvend, een voorbeeldwebsite voor jullie gemaakt. Je bekijkt hem hier:",
    ],
    seed >>> 2,
  );
  const tailored = `Ik heb hem specifiek afgestemd op ${name}, met onder andere ${joinNl(highlights(c, args.content))}.`;
  const closing = pick(
    [
      `Geen verplichting natuurlijk — ik dacht dat het misschien interessant zou zijn om alvast te zien hoe ${name} online professioneler gepresenteerd kan worden.`,
      `Geen enkele verplichting — ik dacht dat het leuk zou zijn om alvast te laten zien hoe ${name} er online professioneler uit kan zien.`,
    ],
    seed >>> 4,
  );

  const subject = `Ik heb alvast een nieuwe website voor ${name} gemaakt`;
  const body = [
    `Beste ${name},`,
    opening,
    offer,
    previewUrl,
    tailored,
    priceParagraph(s),
    `${closing} Is het niets voor jullie, dan hoor ik dat ook graag.`,
    `Groet,\n\n${signature(s)}`,
  ].join("\n\n");
  return { subject, body };
}

/** Footer die bij het versturen ALTIJD wordt toegevoegd (identificatie + afmelden). */
export function complianceFooter(s: Settings, unsubscribeUrl: string): string {
  const id = [s.sender_company_name, s.sender_address, s.sender_kvk_number ? `KvK ${s.sender_kvk_number}` : ""].filter(Boolean).join(" · ");
  return `--\n${id}\nWil je geen e-mails meer van ons ontvangen? Meld je hier af: ${unsubscribeUrl}`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function linkify(escaped: string, hrefFor: (url: string) => string = (u) => u): string {
  return escaped.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (url) => `<a href="${hrefFor(url)}">${url}</a>`);
}

export interface RenderEmailOptions {
  /** Kliktracking: de zichtbare link blijft gelijk, alleen de href gaat via de redirect. */
  hrefFor?: (url: string) => string;
  /** Optionele open-pixel (standaard uit). */
  openPixelUrl?: string | null;
}

/** Plain text + eenvoudige, persoonlijk ogende HTML (goed voor deliverability). */
export function renderEmail(body: string, footer: string, opts: RenderEmailOptions = {}): { text: string; html: string } {
  const text = `${body.trim()}\n\n${footer}`;
  const paragraphs = body
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${linkify(escapeHtml(p), opts.hrefFor).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
  const foot = `<p style="margin:24px 0 0;color:#6b7280;font-size:12px;line-height:1.5">${linkify(escapeHtml(footer.replace(/^--\n/, ""))).replace(/\n/g, "<br>")}</p>`;
  const pixel = opts.openPixelUrl ? `<img src="${opts.openPixelUrl}" width="1" height="1" alt="" style="display:block;border:0">` : "";
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"></head><body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111">${paragraphs}\n${foot}${pixel}</body></html>`;
  return { text, html };
}

/** Controles op een (door jou bewerkte) concepttekst. */
export function validateDraft(d: DraftEmail, previewUrl: string): string[] {
  const problems: string[] = [];
  if (!d.subject.trim() || d.subject.length > 150) problems.push("Onderwerp ontbreekt of is te lang (max. 150 tekens).");
  if (!d.body.includes(previewUrl)) problems.push(`De voorbeeldlink (${previewUrl}) moet in de tekst staan.`);
  if (/\[[^\]]{1,40}\]|\{\{|lorem|ipsum|\bTODO\b/i.test(d.body.replace(/\[DEMO\]/g, "") + d.subject.replace(/\[DEMO\]/g, ""))) {
    problems.push("De tekst bevat nog placeholder-tekst (zoals [naam] of {{…}}).");
  }
  if (d.body.length > 5000) problems.push("De tekst is te lang (max. 5000 tekens).");
  return problems;
}
