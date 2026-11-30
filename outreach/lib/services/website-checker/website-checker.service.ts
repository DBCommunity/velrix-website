/**
 * Website-checker: bezoekt de website van een bedrijf veilig en bepaalt
 * - situatie A-E (geen / kapot / verouderd / alleen social / professioneel)
 * - een kwaliteitsscore 0-100 met per check de reden
 * - publiek vermelde e-mailadressen en een eventuele rechtsvorm-vermelding
 *
 * Verzint niets: alles wat hier staat is direct uit de opgehaalde HTML afgeleid.
 */
import { parse, type HTMLElement } from "node-html-parser";
import type { WebsiteStatus } from "@/lib/statuses";
import { analyzeEmail, detectLegalForm, type LegalForm } from "../compliance/contact-classifier";
import { withRetry } from "../util/retry";
import { extractEmails, pickBestEmail, type FoundEmail } from "./email-extractor";
import { PageFetchError, createSafeFetcher, type FetchedPage, type PageFetcher } from "./safe-fetch";
import {
  CHECK_WEIGHTS as W,
  PROFESSIONAL_THRESHOLD,
  computeWebsiteScore,
  type CheckItem,
  type Penalty,
} from "./website-score";

export type WebsiteCheckStatus = "ok" | "unreachable" | "error" | "social" | "not_checked" | "skipped";

export interface WebsiteCheckResult {
  hasWebsite: boolean;
  reachable: boolean;
  https: boolean;
  mobileFriendly: boolean;
  websiteQualityScore: number;
  websiteStatus: WebsiteStatus;
  checkStatus: WebsiteCheckStatus;
  summary: string;
  url: string | null;
  finalUrl: string | null;
  httpStatus: number | null;
  redirects: string[];
  responseTimeMs: number | null;
  title: string | null;
  metaDescription: string | null;
  internalPages: number;
  checks: CheckItem[];
  penalties: Penalty[];
  issues: string[];
  emails: FoundEmail[];
  bestEmail: FoundEmail | null;
  legalForm: LegalForm;
  socialLinks: Record<string, string>;
  pagesFetched: number;
  checkedAt: string;
}

const SOCIAL_HOSTS: Record<string, string> = {
  "facebook.com": "facebook",
  "fb.com": "facebook",
  "m.facebook.com": "facebook",
  "instagram.com": "instagram",
  "tiktok.com": "tiktok",
  "linkedin.com": "linkedin",
  "twitter.com": "x",
  "x.com": "x",
  "youtube.com": "youtube",
  "linktr.ee": "linktree",
  "pinterest.com": "pinterest",
  "wa.me": "whatsapp",
  "treatwell.nl": "treatwell",
  "salonized.com": "salonized",
  "thuisbezorgd.nl": "thuisbezorgd",
  "werkspot.nl": "werkspot",
};

/** Platform-domeinen waar veel bedrijven onder vallen: niet bruikbaar als dedupe-sleutel. */
export const SHARED_PLATFORM_DOMAINS = new Set([
  ...Object.keys(SOCIAL_HOSTS),
  "google.com",
  "business.site",
  "sites.google.com",
  "wixsite.com",
  "jimdosite.com",
  "webnode.nl",
]);

export function hostnameOf(url: string): string | null {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function socialPlatform(url: string): string | null {
  const host = hostnameOf(url);
  if (!host) return null;
  for (const [h, name] of Object.entries(SOCIAL_HOSTS)) {
    if (host === h || host.endsWith(`.${h}`)) return name;
  }
  return null;
}

/** Domein voor deduplicatie; null voor social/platform-domeinen. */
export function dedupeDomain(url: string | null | undefined): string | null {
  if (!url) return null;
  const host = hostnameOf(url);
  if (!host) return null;
  if (socialPlatform(url)) return null;
  for (const d of SHARED_PLATFORM_DOMAINS) if (host === d) return null;
  return host;
}

function emptyResult(url: string | null): WebsiteCheckResult {
  return {
    hasWebsite: Boolean(url),
    reachable: false,
    https: false,
    mobileFriendly: false,
    websiteQualityScore: 0,
    websiteStatus: "none",
    checkStatus: "ok",
    summary: "",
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
    issues: [],
    emails: [],
    bestEmail: null,
    legalForm: "unknown",
    socialLinks: {},
    pagesFetched: 0,
    checkedAt: new Date().toISOString(),
  };
}

const CTA_RE =
  /\b(maak (een |direct een )?afspraak|afspraak maken|plan (een |je )?afspraak|boek (nu|direct|online|een)|online boeken|reserveer|reserveren|bel (ons|nu|direct)|neem contact|contact opnemen|vraag (een |direct een )?offerte|offerte aanvragen|bestel (nu|online)|direct boeken|inschrijven|meld je aan|proefles|gratis (advies|kennismaking|proefles))\b/i;
const HOURS_RE =
  /openingstijden|openingsuren|geopend|\b(ma|maandag)\s*(t\/m|-|–|tot)\s*(vr|vrijdag|za|zaterdag)\b|\bmaandag\b[^<]{0,40}\d{1,2}[:.]\d{2}/i;
const SERVICES_RE =
  /\b(diensten|onze diensten|behandelingen|tarieven|prijzen|prijslijst|menukaart|menu|assortiment|werkzaamheden|specialisaties|wat wij doen|aanbod|lessen|pakketten)\b/i;
const PHONE_RE = /(\+31|0031|\b0)[\s.-]?(\d[\s.-]?){8,9}\b/;
const PARKED_RE =
  /(under construction|coming soon|binnenkort online|website in aanbouw|site in aanbouw|deze domeinnaam is geregistreerd|this domain (is|may be) for sale|domein (is )?te koop|parked (free|domain)|default web site page|apache2 (ubuntu|debian) default page|welcome to nginx|it works!|index of \/)/i;
const OUTDATED_TAGS = ["font", "center", "marquee", "blink", "frameset", "frame"];

interface PageAnalysis {
  root: HTMLElement;
  text: string;
  html: string;
  css: string;
}

function analyze(html: string): PageAnalysis {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: true, noscript: true, pre: true } });
  const css = root.querySelectorAll("style").map((s) => s.text).join("\n");
  // Zichtbare tekst: zonder scripts/styles.
  const textRoot = parse(html, { comment: false, blockTextElements: { pre: true } });
  textRoot.querySelectorAll("script, style, noscript, template").forEach((n) => n.remove());
  const bodyText = (textRoot.querySelector("body") ?? textRoot).structuredText.replace(/\s+/g, " ").trim();
  return { root, text: bodyText, html, css };
}

function internalLinks(root: HTMLElement, base: URL): Set<string> {
  const set = new Set<string>();
  for (const a of root.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href") ?? "";
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) continue;
    try {
      const u = new URL(href, base);
      if (u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
      if (/\.(pdf|jpe?g|png|gif|zip|docx?)$/i.test(u.pathname)) continue;
      const path = u.pathname.replace(/\/+$/, "") || "/";
      if (path !== "/") set.add(path);
    } catch {
      /* negeren */
    }
  }
  return set;
}

function findContactUrl(root: HTMLElement, base: URL): string | null {
  for (const a of root.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href") ?? "";
    const text = a.text.trim().toLowerCase();
    if (/contact|over-ons|over ons|about/i.test(href) || /^(contact|neem contact op|over ons)$/.test(text)) {
      try {
        const u = new URL(href, base);
        if (u.hostname.replace(/^www\./, "") === base.hostname.replace(/^www\./, "") && u.toString() !== base.toString()) {
          return u.toString();
        }
      } catch {
        /* negeren */
      }
    }
  }
  return null;
}

function collectSocialLinks(root: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of root.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href") ?? "";
    if (!/^https?:\/\//i.test(href)) continue;
    const p = socialPlatform(href);
    if (p && !out[p]) out[p] = href;
  }
  return out;
}

function check(id: keyof typeof W, label: string, passed: boolean | number, detail?: string): CheckItem {
  const points = W[id];
  const earned = typeof passed === "number" ? Math.round(points * Math.max(0, Math.min(1, passed))) : passed ? points : 0;
  return { id, label, points, earned, passed: earned === points, detail };
}

function evaluate(page: FetchedPage, a: PageAnalysis, now: Date) {
  const { root, html, text, css: inlineCss } = a;
  const final = new URL(page.finalUrl);
  const checks: CheckItem[] = [];
  const penalties: Penalty[] = [];

  const https = final.protocol === "https:";
  checks.push(check("https", "Beveiligde verbinding (HTTPS)", https, https ? undefined : "Site draait zonder HTTPS"));

  const viewport = root.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "";
  const hasViewport = /width\s*=\s*device-width/i.test(viewport);
  checks.push(check("viewport", "Mobiele viewport ingesteld", hasViewport, hasViewport ? undefined : "Geen mobiele viewport-tag"));

  const responsiveHints =
    /@media[^{]*(max|min)-width/i.test(inlineCss) ||
    /\b(col-(sm|md|lg)-\d|(sm|md|lg|xl):[a-z]|elementor|wp-block|framer|webflow|squarespace|wix|bootstrap|tailwind|srcset=)/i.test(html);
  checks.push(check("responsive", "Responsive opmaak gedetecteerd", hasViewport && responsiveHints, responsiveHints ? undefined : "Geen responsive CSS/framework gevonden"));

  const title = root.querySelector("title")?.text.trim().replace(/\s+/g, " ") ?? "";
  const goodTitle = title.length >= 10 && title.length <= 70;
  checks.push(check("title", "Paginatitel", title ? (goodTitle ? true : 0.5) : false, title ? (goodTitle ? undefined : `Titel te kort/lang (${title.length} tekens)`) : "Geen <title>"));

  const desc = root.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() ?? "";
  checks.push(check("meta_description", "Meta description", desc.length >= 50 ? true : desc.length > 0 ? 0.5 : false, desc ? undefined : "Geen meta description"));

  const h1 = root.querySelector("h1")?.text.trim() ?? "";
  checks.push(check("h1", "Hoofdkop (H1)", h1.length > 0, h1 ? undefined : "Geen H1-kop"));

  const hasTel = /href\s*=\s*["']tel:/i.test(html) || PHONE_RE.test(text);
  const hasMail = /href\s*=\s*["']mailto:/i.test(html) || /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text);
  const hasContactPage = /href\s*=\s*["'][^"']*contact/i.test(html);
  const hasForm = root.querySelectorAll("form").length > 0;
  const contactSignals = [hasTel, hasMail, hasContactPage || hasForm].filter(Boolean).length;
  checks.push(check("contact", "Contactmogelijkheden", contactSignals / 2, contactSignals ? undefined : "Geen telefoon, e-mail of contactpagina gevonden"));

  const ctaText = root
    .querySelectorAll("a, button, input[type=submit]")
    .map((e) => `${e.text} ${e.getAttribute("value") ?? ""} ${e.getAttribute("aria-label") ?? ""}`)
    .join(" | ");
  const hasCta = CTA_RE.test(ctaText);
  checks.push(check("cta", "Duidelijke call-to-action", hasCta, hasCta ? undefined : "Geen duidelijke CTA (afspraak/boeken/bellen/offerte)"));

  const hours = HOURS_RE.test(text);
  checks.push(check("opening_hours", "Openingstijden vermeld", hours, hours ? undefined : "Geen openingstijden gevonden"));

  const services = SERVICES_RE.test(text) || root.querySelectorAll("li").length >= 6;
  checks.push(check("services", "Diensten/producten beschreven", services, services ? undefined : "Geen diensten/prijzen gevonden"));

  const pages = internalLinks(root, final).size;
  checks.push(check("pages", "Meerdere pagina's", pages >= 5 ? true : pages >= 2 ? 0.5 : false, `${pages} interne pagina('s) gelinkt`));

  const t = page.timeMs;
  const perf = t < 1000 ? 1 : t < 2500 ? 0.6 : t < 5000 ? 0.25 : 0;
  const heavy = page.bytes > 600_000;
  checks.push(check("performance", "Laadsnelheid", heavy ? perf / 2 : perf, `Server-respons ${t} ms, HTML ${Math.round(page.bytes / 1024)} KB`));

  const html5 = /^\s*<!doctype html>/i.test(html);
  const oldTags = OUTDATED_TAGS.filter((tag) => root.querySelector(tag));
  const flash = /\.swf\b|application\/x-shockwave-flash/i.test(html);
  const oldJquery = /jquery[.-]?(1\.\d+|2\.\d+)(\.\d+)?(\.min)?\.js/i.exec(html);
  const tableLayout = root.querySelectorAll("table").length >= 3 && !root.querySelector("main, header, nav, section, article");
  const modernIssues = [
    !html5 && "Geen HTML5-doctype",
    oldTags.length && `Verouderde HTML-tags: ${oldTags.join(", ")}`,
    flash && "Gebruikt Flash",
    oldJquery && `Oude jQuery-versie (${oldJquery[1]})`,
    tableLayout && "Layout met tabellen",
  ].filter(Boolean) as string[];
  checks.push(check("modern_tech", "Moderne techniek", modernIssues.length === 0 ? true : modernIssues.length === 1 ? 0.5 : false, modernIssues.join("; ") || undefined));

  const lang = Boolean(root.querySelector("html")?.getAttribute("lang"));
  const canonicalOrOg = Boolean(root.querySelector('link[rel="canonical"], meta[property="og:title"]'));
  checks.push(check("seo_extras", "SEO-basis (lang, canonical/OG)", (Number(lang) + Number(canonicalOrOg)) / 2));

  const mixed = https && /(src|href)\s*=\s*["']http:\/\/[^"']+\.(js|css|png|jpe?g|gif|webp)/i.test(html);
  const techErrors = [
    mixed && "Onveilige (http) bronnen op https-pagina",
    page.redirects.length > 2 && `${page.redirects.length} redirects`,
    !/text\/html|xhtml/i.test(page.contentType) && `Onverwacht content-type (${page.contentType || "onbekend"})`,
    page.truncated && "Pagina extreem groot",
  ].filter(Boolean) as string[];
  checks.push(check("no_tech_errors", "Geen technische fouten", techErrors.length === 0, techErrors.join("; ") || undefined));

  // Aftrekposten
  const years = [...text.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?((?:19|20)\d{2})/gi)].map((m) => Number(m[1]));
  const latestYear = years.length ? Math.max(...years) : null;
  if (latestYear && now.getFullYear() - latestYear >= 4) {
    penalties.push({ id: "old_copyright", label: `Copyright-jaar ${latestYear} — site lijkt niet bijgehouden`, points: -10 });
  }
  const host = final.hostname;
  if (/\.(wixsite\.com|jimdosite\.com|webnode\.\w+|business\.site|weebly\.com|blogspot\.com)$/.test(host)) {
    penalties.push({ id: "free_subdomain", label: `Gratis subdomein (${host})`, points: -5 });
  }
  let cap: number | undefined;
  const parked = PARKED_RE.test(`${title} ${text.slice(0, 3000)}`) || text.length < 80;
  if (parked) {
    penalties.push({ id: "placeholder", label: text.length < 80 ? "Vrijwel geen inhoud op de pagina" : "Placeholder/geparkeerde pagina", points: 0 });
    cap = 10;
  }

  return {
    checks,
    penalties,
    cap,
    https,
    hasViewport,
    responsive: hasViewport && responsiveHints,
    title: title || null,
    desc: desc || null,
    pages,
  };
}

export interface CheckWebsiteOptions {
  fetcher?: PageFetcher;
  businessName?: string;
  now?: Date;
  /** Extra pagina (contact) ophalen als er op de homepage geen e-mail staat. */
  fetchContactPage?: boolean;
  allowExampleEmails?: boolean;
}

function fetchWithRetry(fetcher: PageFetcher, url: string): Promise<FetchedPage> {
  return withRetry(() => fetcher(url), {
    retries: 1,
    baseDelayMs: 800,
    label: "website-check",
    shouldRetry: (e) => e instanceof PageFetchError && (e.code === "timeout" || e.code === "network"),
  });
}

export async function checkWebsite(rawUrl: string | null | undefined, opts: CheckWebsiteOptions = {}): Promise<WebsiteCheckResult> {
  const url = rawUrl ? (/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`) : null;
  const res = emptyResult(url);

  if (!url) {
    res.summary = "Geen website gevonden";
    res.issues = ["Geen website"];
    return res;
  }

  const platform = socialPlatform(url);
  if (platform) {
    res.websiteStatus = "social_only";
    res.checkStatus = "social";
    res.websiteQualityScore = 5;
    res.socialLinks = { [platform]: url };
    res.summary = `Alleen een ${platform}-pagina, geen eigen website`;
    res.issues = [`Alleen social media (${platform})`];
    return res;
  }

  const fetcher = opts.fetcher ?? createSafeFetcher();
  let page: FetchedPage;
  try {
    page = await fetchWithRetry(fetcher, url);
  } catch (err) {
    const msg = err instanceof PageFetchError ? err.message : `Onverwachte fout: ${(err as Error).message}`;
    res.websiteStatus = "broken";
    res.checkStatus = err instanceof PageFetchError && err.code !== "blocked" && err.code !== "invalid_url" ? "unreachable" : "error";
    res.summary = `Website werkt niet: ${msg}`;
    res.issues = [msg];
    return res;
  }

  res.pagesFetched = 1;
  res.finalUrl = page.finalUrl;
  res.httpStatus = page.status;
  res.redirects = page.redirects;
  res.responseTimeMs = page.timeMs;
  res.https = page.finalUrl.startsWith("https:");

  if (page.status >= 400) {
    res.websiteStatus = "broken";
    res.checkStatus = "unreachable";
    res.summary = `Website geeft een foutmelding (HTTP ${page.status})`;
    res.issues = [`HTTP ${page.status}`];
    return res;
  }

  res.reachable = true;
  const analysis = analyze(page.body);
  const ev = evaluate(page, analysis, opts.now ?? new Date());
  res.checks = ev.checks;
  res.penalties = ev.penalties;
  res.title = ev.title;
  res.metaDescription = ev.desc;
  res.internalPages = ev.pages;
  res.mobileFriendly = ev.hasViewport && ev.responsive;
  res.websiteQualityScore = computeWebsiteScore(ev.checks, ev.penalties, ev.cap);
  res.socialLinks = collectSocialLinks(analysis.root);
  res.issues = [
    ...ev.checks.filter((c) => !c.passed).map((c) => c.detail ?? c.label),
    ...ev.penalties.map((p) => p.label),
  ];

  // E-mail en rechtsvorm (homepage, eventueel contactpagina)
  let emails = extractEmails(page.body, page.finalUrl, { allowExampleDomains: opts.allowExampleEmails });
  let legalText = analysis.text;
  if ((opts.fetchContactPage ?? true) && !emails.length) {
    const contactUrl = findContactUrl(analysis.root, new URL(page.finalUrl));
    if (contactUrl) {
      try {
        const contact = await fetcher(contactUrl);
        res.pagesFetched++;
        if (contact.status < 400) {
          emails = extractEmails(contact.body, contact.finalUrl, { allowExampleDomains: opts.allowExampleEmails });
          legalText += " " + analyze(contact.body).text;
        }
      } catch {
        /* contactpagina is optioneel */
      }
    }
  }
  res.emails = emails;
  const siteDomain = hostnameOf(page.finalUrl);
  res.bestEmail = pickBestEmail(emails, siteDomain, (e) => analyzeEmail(e, opts.businessName).kind !== "personal");
  res.legalForm = detectLegalForm(opts.businessName ?? "", legalText);

  if (res.websiteQualityScore >= PROFESSIONAL_THRESHOLD) {
    res.websiteStatus = "professional";
    res.summary = `Professionele website (${res.websiteQualityScore}/100)`;
  } else {
    res.websiteStatus = "outdated";
    res.summary = `${res.websiteQualityScore < 25 ? "Zeer slechte" : res.websiteQualityScore < 50 ? "Slechte/verouderde" : "Matige"} website (${res.websiteQualityScore}/100): ${res.issues.slice(0, 3).join(", ")}`;
  }
  return res;
}
