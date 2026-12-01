/**
 * Automatische kwaliteitscontrole van een gegenereerde website.
 * Een website wordt ALLEEN gepubliceerd (en kan later gemaild worden) als alle
 * checks met severity "error" slagen.
 *
 * "repairable" = het probleem zit in de AI-teksten en kan met een nieuwe
 * generatie (met feedback) opgelost worden. Overige fouten → handmatige controle.
 */
import { parse } from "node-html-parser";
import { checkWebsite } from "../website-checker/website-checker.service";
import type { FetchedPage } from "../website-checker/safe-fetch";
import { contentStrings, type SiteContent } from "./content-schema";
import type { SiteFacts } from "./render";

export interface QaCheck {
  id: string;
  label: string;
  passed: boolean;
  severity: "error" | "warning";
  repairable: boolean;
  detail?: string;
}

export interface BrowserQaResult {
  ran: boolean;
  reason?: string;
  consoleErrors: string[];
  failedRequests: string[];
  mobileOverflow: boolean | null;
  desktopOverflow: boolean | null;
  loadMs: number | null;
  hiddenContent?: string[];
}

export interface QaReport {
  passed: boolean;
  checks: QaCheck[];
  websiteScore: number | null;
  browser: BrowserQaResult | null;
  ranAt: string;
}

export const MIN_WEBSITE_SCORE = 75;
const MAX_HTML_BYTES = 120_000;

/** Patronen voor verzonnen of niet-controleerbare claims in AI-teksten. */
export const CLAIM_PATTERNS: { id: string; re: RegExp; label: string }[] = [
  { id: "year", re: /\b(19|20)\d{2}\b/, label: "jaartal" },
  { id: "since", re: /\bsinds\b/i, label: "'sinds …'" },
  { id: "years_experience", re: /\b\d+\s*\+?\s*(jaar|jaren)\b|\bjarenlange\b|\bdecennia\b/i, label: "aantal jaren ervaring" },
  { id: "percent", re: /\d\s*%|\bprocent\b/i, label: "percentage" },
  { id: "price", re: /€\s?\d|\b\d+[,.]?\d*\s*(euro|eur)\b|\bgratis\b|\bkorting\b/i, label: "prijs/korting" },
  { id: "certification", re: /\b(erkend|erkende|gecertificeerd|certificaat|certificering|keurmerk|bovag|rdw|nvm|vbo|award|prijswinnend|gediplomeerd|iso\s?\d+|lid van)\b/i, label: "keurmerk/certificaat/erkenning" },
  { id: "superlative", re: /\b(de beste|beste van|goedkoopste|nummer\s*(1|één|een)\b|nr\.?\s*1\b|marktleider|toonaangevend|onovertroffen|ongeëvenaard|uniek in)\b/i, label: "superlatief/onbewijsbare claim" },
  { id: "guarantee", re: /\b(garantie|gegarandeerd|geld[- ]terug)\b/i, label: "garantie" },
  { id: "customer_count", re: /\b\d[\d.]*\s*\+?\s*(tevreden\s+)?(klanten|cliënten|gasten|leerlingen|patiënten)\b|\bduizenden\b|\bhonderden\b/i, label: "aantal klanten" },
  { id: "testimonial", re: /[“"„][^”"]{15,}[”"]\s*[-–—]\s*\p{Lu}/u, label: "citaat/testimonial" },
  { id: "phone_in_text", re: /(\+31|0031|\b0)[\s.-]?(\d[\s.-]?){8,9}\b/, label: "telefoonnummer in tekst" },
  { id: "email_in_text", re: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i, label: "e-mailadres in tekst" },
  { id: "postcode_in_text", re: /\b\d{4}\s?[A-Z]{2}\b/, label: "postcode/adres in tekst" },
];

export const PLACEHOLDER_RE =
  /lorem|ipsum|\btodo\b|\btbd\b|\bxxx\b|\{\{|\}\}|placeholder|voorbeeldtekst|uw bedrijfsnaam|bedrijfsnaam hier|naam van het bedrijf|\bundefined\b|\bnull\b|\bNaN\b|\[object Object\]/i;
const BRACKETS_RE = /\[[^\]]{1,60}\]/;

export function allowedExternalHosts(facts: SiteFacts): Set<string> {
  const hosts = new Set(["www.google.com", "google.com", "maps.google.com", "maps.app.goo.gl"]);
  for (const url of [facts.mapsUrl, ...Object.values(facts.socialLinks)]) {
    try {
      if (url) hosts.add(new URL(url).hostname);
    } catch {
      /* negeren */
    }
  }
  return hosts;
}

/** Zoekt verzonnen claims, contactgegevens en placeholders in de AI-teksten. */
export function checkContentClaims(content: SiteContent, facts: SiteFacts): QaCheck[] {
  const strings = contentStrings(content);
  const claimHits: string[] = [];
  const placeholderHits: string[] = [];
  // Feiten die de AI wél mag herhalen (bijv. een jaartal of getal in de bedrijfsnaam).
  const allowedText = `${facts.businessName} ${facts.city ?? ""} ${facts.category ?? ""}`.toLowerCase();
  for (const { path, value: raw } of strings) {
    // De echte bedrijfsnaam (bijv. "Garage 2000" of "[DEMO] …") is een feit, geen claim of placeholder.
    const value = raw.split(facts.businessName).join(" ");
    for (const p of CLAIM_PATTERNS) {
      const m = p.re.exec(value);
      if (m && !allowedText.includes(m[0].toLowerCase().trim())) {
        claimHits.push(`${p.label} in ${path}: "${value.slice(Math.max(0, m.index - 25), m.index + m[0].length + 25).trim()}"`);
      }
    }
    if (PLACEHOLDER_RE.test(value) || BRACKETS_RE.test(value)) placeholderHits.push(`${path}: "${value.slice(0, 80)}"`);
  }
  return [
    {
      id: "no_invented_claims",
      label: "Geen verzonnen claims (jaartallen, prijzen, keurmerken, garanties, superlatieven, reviews)",
      passed: claimHits.length === 0,
      severity: "error",
      repairable: true,
      detail: claimHits.length ? `Verwijder: ${claimHits.slice(0, 12).join("; ")}` : undefined,
    },
    {
      id: "no_placeholders",
      label: "Geen placeholder- of opvultekst",
      passed: placeholderHits.length === 0,
      severity: "error",
      repairable: true,
      detail: placeholderHits.length ? `Vervang: ${placeholderHits.slice(0, 4).join("; ")}` : undefined,
    },
  ];
}

export interface StaticQaInput {
  html: string;
  content: SiteContent;
  facts: SiteFacts;
  previewUrl: string;
  production: boolean;
}

export async function runStaticQa(input: StaticQaInput): Promise<{ checks: QaCheck[]; websiteScore: number }> {
  const { html, facts, content } = input;
  const root = parse(html);
  const checks: QaCheck[] = [...checkContentClaims(content, facts)];
  const add = (c: Omit<QaCheck, "severity" | "repairable"> & Partial<Pick<QaCheck, "severity" | "repairable">>) =>
    checks.push({ severity: "error", repairable: false, ...c });

  // Visible text without the HTML tags (for fact checks).
  const visible = root.querySelector("body")?.text.replace(/\s+/g, " ") ?? "";
  const plainHtmlText = visible.replace(/&amp;/g, "&");

  // 1. Facts exactly right
  const title = root.querySelector("title")?.text ?? "";
  const h1s = root.querySelectorAll("h1");
  add({
    id: "business_name",
    label: "Correcte bedrijfsnaam (titel en H1)",
    passed: title.includes(facts.businessName) && h1s.some((h) => h.text.includes(facts.businessName)),
  });
  if (facts.phone && facts.phoneE164) {
    const telLinks = root.querySelectorAll('a[href^="tel:"]').map((a) => a.getAttribute("href"));
    add({
      id: "phone",
      label: "Correct telefoonnummer",
      passed: plainHtmlText.includes(facts.phone) && telLinks.length > 0 && telLinks.every((h) => h === `tel:${facts.phoneE164}`),
      detail: `Verwacht ${facts.phone} / tel:${facts.phoneE164}`,
    });
  }
  if (facts.email) {
    const mailLinks = root.querySelectorAll('a[href^="mailto:"]').map((a) => a.getAttribute("href"));
    add({
      id: "email",
      label: "Correct e-mailadres",
      passed: mailLinks.length > 0 && mailLinks.every((h) => h === `mailto:${facts.email}`),
    });
  }
  if (facts.address || facts.city) {
    add({
      id: "address",
      label: "Correct adres",
      passed: [facts.address, facts.postalCode, facts.city].filter(Boolean).every((p) => plainHtmlText.includes(p!)),
    });
  }
  if (facts.openingHours.length) {
    const rows = root.querySelectorAll("table.hours tr").map((tr) => tr.text.replace(/\s+/g, " ").trim().toLowerCase());
    const missing = facts.openingHours.filter((h) => !rows.some((r) => r.includes(h.day) && r.includes(h.hours.toLowerCase())));
    add({
      id: "opening_hours",
      label: "Correcte openingstijden",
      passed: missing.length === 0 && rows.length === facts.openingHours.length,
      detail: missing.length ? `Ontbreekt: ${missing.map((m) => m.day).join(", ")}` : undefined,
    });
  }
  if (facts.rating !== null && (facts.reviewCount ?? 0) >= 3) {
    add({
      id: "rating",
      label: "Beoordeling exact volgens Google",
      passed: plainHtmlText.includes(String(facts.rating).replace(".", ",")) && plainHtmlText.includes(`${facts.reviewCount} reviews`),
    });
  }

  // 2. CTA
  const ctas = root.querySelectorAll("a.btn-primary").filter((a) => /^(tel:|mailto:|#)/.test(a.getAttribute("href") ?? ""));
  add({ id: "cta", label: "Duidelijke call-to-action", passed: ctas.length >= 2 });

  // 3. Links
  const ids = new Set(root.querySelectorAll("[id]").map((e) => e.getAttribute("id")));
  const allowed = allowedExternalHosts(facts);
  const broken: string[] = [];
  for (const a of root.querySelectorAll("a")) {
    const href = a.getAttribute("href") ?? "";
    if (!href) broken.push("(lege href)");
    else if (href.startsWith("#")) {
      if (!ids.has(href.slice(1))) broken.push(href);
    } else if (href.startsWith("tel:")) {
      if (!/^tel:\+\d{8,15}$/.test(href)) broken.push(href);
    } else if (href.startsWith("mailto:")) {
      if (!/^mailto:[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(href)) broken.push(href);
    } else if (/^https:\/\//.test(href)) {
      try {
        const host = new URL(href).hostname;
        if (!allowed.has(host)) broken.push(`${href} (onbekend extern domein)`);
        if (a.getAttribute("target") === "_blank" && !/noopener/.test(a.getAttribute("rel") ?? "")) broken.push(`${href} (rel=noopener ontbreekt)`);
      } catch {
        broken.push(href);
      }
    } else {
      broken.push(href);
    }
  }
  add({ id: "links", label: "Geen kapotte links", passed: broken.length === 0, detail: broken.length ? broken.slice(0, 5).join(", ") : undefined });

  // 4. Afbeeldingen en externe bronnen
  const imgsWithoutAlt = root.querySelectorAll("img").filter((i) => !i.getAttribute("alt"));
  add({ id: "images", label: "Afbeeldingen met alt-tekst, geen gekopieerde foto's", passed: imgsWithoutAlt.length === 0 && root.querySelectorAll('img[src^="http"]').length === 0 });
  const external = [
    ...root.querySelectorAll("script[src]").map((s) => s.getAttribute("src")),
    ...root.querySelectorAll('link[rel="stylesheet"]').map((s) => s.getAttribute("href")),
    ...root.querySelectorAll("iframe").map((s) => s.getAttribute("src")),
  ];
  add({ id: "no_external_resources", label: "Geen externe scripts/fonts/iframes (snel en privacyvriendelijk)", passed: external.length === 0, detail: external.join(", ") || undefined });

  // 5. Formulieren
  const badForms = root.querySelectorAll("form").filter((f) => !/^https:\/\//.test(f.getAttribute("action") ?? ""));
  add({ id: "forms", label: "Formulieren werken (of contact via telefoon/e-mail)", passed: badForms.length === 0 });

  // 6. SEO-basis
  const desc = root.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
  let jsonLdOk = false;
  try {
    const ld = JSON.parse(root.querySelector('script[type="application/ld+json"]')?.text ?? "");
    jsonLdOk = ld.name === facts.businessName;
  } catch {
    jsonLdOk = false;
  }
  add({
    id: "seo",
    label: "SEO-basis (titel, description, taal, één H1, structured data)",
    passed: title.length >= 10 && title.length <= 90 && desc.length >= 50 && root.querySelector("html")?.getAttribute("lang") === "nl" && h1s.length === 1 && jsonLdOk,
    repairable: true,
    detail: `titel ${title.length} tekens, description ${desc.length} tekens, ${h1s.length} H1`,
  });
  add({ id: "viewport", label: "Mobiele viewport", passed: /width=device-width/.test(root.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "") });

  // 7. Performance
  const bytes = Buffer.byteLength(html, "utf8");
  add({ id: "size", label: "Snelle laadtijd (compacte pagina)", passed: bytes <= MAX_HTML_BYTES, detail: `${Math.round(bytes / 1024)} KB` });

  // 8. HTTPS
  const https = input.previewUrl.startsWith("https://");
  checks.push({
    id: "https",
    label: "HTTPS",
    passed: https,
    severity: input.production ? "error" : "warning",
    repairable: false,
    detail: https ? undefined : "Preview-URL is geen HTTPS (lokaal ontwikkelen is dit normaal).",
  });

  // 9. Onafhankelijke kwaliteitsscore met de website-checker uit Fase 2
  const fetcher = async (url: string): Promise<FetchedPage> => ({
    requestedUrl: url,
    finalUrl: input.previewUrl.replace(/^http:/, input.production ? "https:" : "http:"),
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: html,
    redirects: [],
    timeMs: 50,
    bytes,
    truncated: false,
  });
  const score = await checkWebsite(input.previewUrl, { fetcher, businessName: facts.businessName, fetchContactPage: false });
  add({
    id: "quality_score",
    label: `Websitekwaliteit ≥ ${MIN_WEBSITE_SCORE}/100 (website-checker)`,
    passed: score.websiteQualityScore >= MIN_WEBSITE_SCORE,
    detail: `${score.websiteQualityScore}/100${score.issues.length ? ` — ${score.issues.slice(0, 3).join(", ")}` : ""}`,
  });

  // 10. Tekstlengte/inhoud
  add({
    id: "content_complete",
    label: "Volledige inhoud (diensten, waarom wij, afsluiting)",
    passed: content.services.items.length >= 3 && content.usps.items.length === 3 && visible.length > 800,
    repairable: true,
  });

  return { checks, websiteScore: score.websiteQualityScore };
}

export function summarizeFailures(checks: QaCheck[]): { repairable: string[]; blocking: string[] } {
  const failed = checks.filter((c) => !c.passed && c.severity === "error");
  return {
    repairable: failed.filter((c) => c.repairable).map((c) => `${c.label}${c.detail ? `: ${c.detail}` : ""}`),
    blocking: failed.filter((c) => !c.repairable).map((c) => `${c.label}${c.detail ? `: ${c.detail}` : ""}`),
  };
}
