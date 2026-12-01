/**
 * Rendert een complete, zelfstandige one-page website (één HTML-bestand, inline CSS).
 * - Geen externe scripts, fonts of afbeeldingen: snel, privacyvriendelijk, CSP-strikt.
 * - Feiten komen uitsluitend uit SiteFacts (database), teksten uit SiteContent (AI).
 * - Alle tekst wordt ge-escaped: AI-uitvoer wordt als onbetrouwbaar behandeld.
 */
import type { SiteContent } from "./content-schema";
import {
  CTA_LABELS,
  FONT_PAIRS,
  PALETTES,
  type IndustryProfile,
  type SectionId,
} from "./profiles";

export interface SiteFacts {
  businessName: string;
  category: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  phone: string | null;
  phoneE164: string | null;
  email: string | null;
  openingHours: { day: string; hours: string }[];
  rating: number | null;
  reviewCount: number | null;
  mapsUrl: string | null;
  kvkNumber: string | null;
  socialLinks: Record<string, string>;
}

export interface RenderOptions {
  /** Toon de "voorbeeldwebsite"-balk (previews). Uit bij export voor oplevering. */
  previewBanner: { senderName: string } | null;
  canonicalUrl: string | null;
  noindex: boolean;
  year?: number;
}

const DAY_ORDER = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];

export function esc(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function orderedHours(hours: Record<string, string> | null): { day: string; hours: string }[] {
  if (!hours) return [];
  return DAY_ORDER.filter((d) => hours[d]).map((d) => ({ day: d, hours: hours[d] }));
}

export function routeUrl(f: SiteFacts): string | null {
  if (f.mapsUrl && /^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl)/.test(f.mapsUrl)) return f.mapsUrl;
  const q = [f.businessName, f.address, f.postalCode, f.city].filter(Boolean).join(", ");
  if (!f.address && !f.city) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

function icon(path: string, size = 24, extra = ""): string {
  return `<svg ${extra} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}

const I = {
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  mail: "M4 6h16v12H4V6Zm0 0 8 7 8-7",
  pin: "M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2",
  check: "M5 12.5l4.5 4.5L19 7",
  star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z",
  arrow: "M5 12h14m-6-6 6 6-6 6",
};

function stars(rating: number): string {
  const full = Math.round(rating);
  return Array.from({ length: 5 }, (_, i) =>
    `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="${I.star}" fill="${i < full ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.4"/></svg>`,
  ).join("");
}

const NAV_LABELS: Record<SectionId, string> = {
  services: "Diensten",
  usps: "Waarom wij",
  about: "Over ons",
  reviews: "Reviews",
  hours: "Openingstijden",
  location: "Locatie",
  closing: "Contact",
};

/** Secties die daadwerkelijk getoond worden (secties zonder echte data vallen weg). */
export function visibleSections(profile: IndustryProfile, f: SiteFacts): SectionId[] {
  // Bekende openingstijden altijd tonen, ook als het branche-profiel ze standaard niet heeft.
  const sections = [...profile.sections];
  if (f.openingHours.length && !sections.includes("hours")) {
    const at = sections.indexOf("location");
    sections.splice(at === -1 ? sections.length : at, 0, "hours");
  }
  return sections.filter((s) => {
    if (s === "reviews") return f.rating !== null && (f.reviewCount ?? 0) >= 3;
    if (s === "hours") return f.openingHours.length > 0;
    if (s === "location") return Boolean(f.address || f.city);
    return true;
  });
}

function css(c: SiteContent, profile: IndustryProfile): string {
  const p = PALETTES[c.style.palette] ?? PALETTES[profile.palettes[0]];
  const f = FONT_PAIRS[c.style.fontPair] ?? FONT_PAIRS.modern;
  return `
:root{--bg:${p.bg};--surface:${p.surface};--text:${p.text};--muted:${p.muted};--primary:${p.primary};--on-primary:${p.primaryText};--accent:${p.accent};--hero-bg:${p.heroBg};--hero-text:${p.heroText};--radius:14px;--max:1120px}
*{box-sizing:border-box;margin:0;padding:0}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{font-family:${f.body};background:var(--bg);color:var(--text);line-height:1.6;font-size:17px;overflow-wrap:anywhere}
h1,h2,h3{font-family:${f.heading};font-weight:${f.headingWeight};line-height:1.15;letter-spacing:-.01em}
a{color:inherit}
img,svg{display:block}
.wrap{max-width:var(--max);margin:0 auto;padding:0 20px}
.skip{position:absolute;left:-999px;top:0;background:var(--primary);color:var(--on-primary);padding:8px 12px;z-index:100}
.skip:focus{left:8px}
.demo-bar{background:#111;color:#fff;font-size:13.5px;text-align:center;padding:8px 16px}
.demo-bar strong{font-weight:600}
header.top{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--surface) 92%,transparent);backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid color-mix(in srgb,var(--text) 8%,transparent)}
header.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:64px}
.brand{display:flex;align-items:center;gap:10px;font-family:${f.heading};font-weight:${f.headingWeight};font-size:18px;text-decoration:none}
.brand .mark{width:36px;height:36px;border-radius:10px;background:var(--primary);color:var(--on-primary);display:grid;place-items:center}
nav.menu{display:flex;gap:22px;font-size:15px}
nav.menu a{text-decoration:none;color:var(--muted)}
nav.menu a:hover{color:var(--text)}
.btn{white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 22px;border-radius:999px;font-weight:600;font-size:16px;text-decoration:none;transition:transform .15s ease,box-shadow .15s ease,background .15s}
.btn:hover{transform:translateY(-1px)}
.btn:focus-visible,a:focus-visible{outline:3px solid var(--primary);outline-offset:3px}
.btn-primary{background:var(--primary);color:var(--on-primary);box-shadow:0 8px 24px -10px var(--primary)}
.btn-ghost{border:1.5px solid currentColor;color:inherit}
.btn-sm{min-height:40px;padding:8px 16px;font-size:15px}
.hero{background:var(--hero-bg);color:var(--hero-text);overflow:hidden}
.hero .wrap{display:grid;gap:40px;padding-top:72px;padding-bottom:80px;align-items:center}
.hero h1{font-size:clamp(34px,6vw,60px)}
.hero p.lead{font-size:clamp(17px,2.2vw,20px);opacity:.88;margin-top:18px;max-width:38em}
.hero .eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:14px;letter-spacing:.06em;text-transform:uppercase;opacity:.8;margin-bottom:16px}
.hero .actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:30px}
.hero .facts{display:flex;flex-wrap:wrap;gap:18px;margin-top:28px;font-size:15px;opacity:.9}
.hero .facts span{display:inline-flex;align-items:center;gap:8px}
.art{position:relative;aspect-ratio:1/1;max-width:440px;width:100%;justify-self:center}
.art .blob{position:absolute;inset:6%;border-radius:38% 62% 55% 45%/45% 40% 60% 55%;background:var(--primary);opacity:.9}
.art .blob2{position:absolute;inset:22% 0 0 26%;border-radius:50%;background:var(--accent);opacity:.55;mix-blend-mode:multiply}
.art .glyph{position:absolute;inset:0;display:grid;place-items:center;color:var(--on-primary)}
.layout-centered .hero .wrap{text-align:center;justify-items:center}
.layout-centered .hero .actions,.layout-centered .hero .facts{justify-content:center}
.layout-centered .art{display:none}
.layout-bold .hero h1{font-size:clamp(40px,7.5vw,76px);text-transform:none}
.layout-bold .hero{background:linear-gradient(135deg,var(--hero-bg) 0%,color-mix(in srgb,var(--hero-bg) 70%,var(--primary)) 100%)}
section.block{padding:84px 0}
section.alt{background:var(--surface)}
.kicker{color:var(--primary);font-weight:700;font-size:14px;letter-spacing:.08em;text-transform:uppercase}
h2{font-size:clamp(28px,4vw,40px);margin:8px 0 14px}
.intro{color:var(--muted);max-width:42em;font-size:18px}
.grid{display:grid;gap:20px;margin-top:36px}
.card{background:var(--surface);border:1px solid color-mix(in srgb,var(--text) 8%,transparent);border-radius:var(--radius);padding:26px}
section.alt .card{background:var(--bg)}
.card h3{font-size:20px;margin-bottom:8px}
.card p{color:var(--muted)}
.card .ic{width:44px;height:44px;border-radius:12px;background:color-mix(in srgb,var(--primary) 16%,transparent);color:var(--primary);display:grid;place-items:center;margin-bottom:16px}
.about p+p{margin-top:14px}
.about p{font-size:18px;color:var(--muted)}
.rating{display:flex;flex-wrap:wrap;align-items:center;gap:22px;margin-top:28px}
.rating .score{font-size:64px;font-weight:800;line-height:1}
.rating .stars{display:flex;gap:2px;color:var(--primary)}
.hours{margin-top:28px;border-collapse:collapse;width:100%;max-width:520px}
.hours th,.hours td{padding:12px 0;border-bottom:1px solid color-mix(in srgb,var(--text) 10%,transparent);text-align:left;font-weight:400}
.hours th{text-transform:capitalize;color:var(--muted)}
.hours td{text-align:right;font-variant-numeric:tabular-nums}
.contact-grid{display:grid;gap:20px;margin-top:32px}
.contact-item{display:flex;gap:14px;align-items:flex-start}
.contact-item .ic{flex:none;width:44px;height:44px;border-radius:12px;background:var(--primary);color:var(--on-primary);display:grid;place-items:center}
.contact-item a{font-weight:600;text-decoration:none;overflow-wrap:anywhere}
.contact-grid>*,.contact-item>div{min-width:0}
h1,h2,h3,p,td,th,.brand{overflow-wrap:anywhere;hyphens:auto}
.hero .wrap>*,.grid>*,header.top .wrap>*{min-width:0}
.closing{background:var(--hero-bg);color:var(--hero-text);border-radius:24px;padding:48px 28px;text-align:center}
.closing p{opacity:.88;max-width:36em;margin:10px auto 26px}
footer{padding:40px 0 110px;color:var(--muted);font-size:14.5px}
footer .wrap{display:flex;flex-wrap:wrap;gap:12px 28px;justify-content:space-between}
.mobile-cta{position:fixed;left:12px;right:12px;bottom:12px;z-index:30;display:flex;gap:10px;padding:10px;border-radius:18px;background:color-mix(in srgb,var(--surface) 94%,transparent);backdrop-filter:blur(10px);box-shadow:0 12px 32px -12px rgba(0,0,0,.35)}
.mobile-cta .btn{flex:1;min-height:46px;padding:10px 12px;font-size:15px}
.reveal{animation:rise .5s cubic-bezier(.2,.7,.2,1) backwards}
.d1{animation-delay:.06s}.d2{animation-delay:.12s}.d3{animation-delay:.18s}
@keyframes rise{from{opacity:.001;transform:translateY(12px)}to{opacity:1;transform:none}}
@media (min-width:760px){
  .hero .wrap{grid-template-columns:1.15fr .85fr;padding-top:96px;padding-bottom:110px}
  .layout-centered .hero .wrap{grid-template-columns:1fr}
  .grid.cols-3{grid-template-columns:repeat(3,1fr)}
  .grid.cols-2{grid-template-columns:repeat(2,1fr)}
  .contact-grid{grid-template-columns:repeat(3,1fr)}
  .mobile-cta{display:none}
  footer{padding-bottom:40px}
  .closing{padding:64px 48px}
}
@media (max-width:759px){nav.menu{display:none}header.top .btn{display:none}.art{display:none}.hero .wrap{padding-top:48px;padding-bottom:56px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`.trim();
}

export function renderSite(c: SiteContent, f: SiteFacts, profile: IndustryProfile, opts: RenderOptions): string {
  const year = opts.year ?? new Date().getFullYear();
  const sections = visibleSections(profile, f);
  const route = routeUrl(f);
  const tel = f.phoneE164 ? `tel:${f.phoneE164}` : null;
  const mail = f.email ? `mailto:${f.email}` : null;
  const ctaLabel = c.hero.ctaLabel || CTA_LABELS[profile.ctaKind];
  const ctaHref = tel ?? mail ?? "#contact";
  const fullAddress = [f.address, [f.postalCode, f.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const navItems = [...sections.map((s) => [s, NAV_LABELS[s]] as const), ["contact", "Contact"] as const];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": profile.schemaType,
    name: f.businessName,
    ...(f.phoneE164 ? { telephone: f.phoneE164 } : {}),
    ...(f.email ? { email: f.email } : {}),
    ...(f.address || f.city
      ? { address: { "@type": "PostalAddress", streetAddress: f.address ?? undefined, postalCode: f.postalCode ?? undefined, addressLocality: f.city ?? undefined, addressCountry: "NL" } }
      : {}),
    ...(f.rating !== null && (f.reviewCount ?? 0) >= 3
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: f.rating, reviewCount: f.reviewCount } }
      : {}),
    ...(opts.canonicalUrl ? { url: opts.canonicalUrl } : {}),
  };

  const sectionHtml: Record<SectionId, () => string> = {
    services: () => `
<section id="services" class="block alt" aria-labelledby="h-services"><div class="wrap">
  <div class="kicker">Diensten</div><h2 id="h-services">${esc(c.services.title)}</h2>
  <p class="intro">${esc(c.services.intro)}</p>
  <div class="grid cols-3">${c.services.items
    .map((s, i) => `<article class="card reveal d${(i % 3) + 1}"><div class="ic">${icon(profile.icon, 22)}</div><h3>${esc(s.name)}</h3><p>${esc(s.description)}</p></article>`)
    .join("")}</div>
</div></section>`,
    usps: () => `
<section id="usps" class="block" aria-labelledby="h-usps"><div class="wrap">
  <div class="kicker">Waarom ${esc(f.businessName)}</div><h2 id="h-usps">${esc(c.usps.title)}</h2>
  <div class="grid cols-3">${c.usps.items
    .map((u, i) => `<div class="card reveal d${i + 1}"><div class="ic">${icon(I.check, 22)}</div><h3>${esc(u.title)}</h3><p>${esc(u.text)}</p></div>`)
    .join("")}</div>
</div></section>`,
    about: () => `
<section id="about" class="block" aria-labelledby="h-about"><div class="wrap about">
  <div class="kicker">Over ons</div><h2 id="h-about">${esc(c.about.title)}</h2>
  ${c.about.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}
</div></section>`,
    reviews: () => `
<section id="reviews" class="block alt" aria-labelledby="h-reviews"><div class="wrap">
  <div class="kicker">Reviews</div><h2 id="h-reviews">Ervaringen van klanten</h2>
  <div class="rating">
    <div class="score">${esc(String(f.rating).replace(".", ","))}</div>
    <div><div class="stars" role="img" aria-label="${esc(String(f.rating))} van 5 sterren">${stars(f.rating ?? 0)}</div>
    <p>Gemiddelde beoordeling op Google, op basis van ${esc(String(f.reviewCount))} reviews.</p></div>
    ${f.mapsUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(f.mapsUrl)}" target="_blank" rel="noopener">Lees de reviews op Google</a>` : ""}
  </div>
</div></section>`,
    hours: () => `
<section id="hours" class="block" aria-labelledby="h-hours"><div class="wrap">
  <div class="kicker">Geopend</div><h2 id="h-hours">Openingstijden</h2>
  <table class="hours"><tbody>${f.openingHours
    .map((h) => `<tr><th scope="row">${esc(h.day)}</th><td>${esc(h.hours)}</td></tr>`)
    .join("")}</tbody></table>
</div></section>`,
    location: () => `
<section id="location" class="block alt" aria-labelledby="h-location"><div class="wrap">
  <div class="kicker">Route</div><h2 id="h-location">Locatie</h2>
  <p class="intro">${esc(f.businessName)} vindt u op ${esc(fullAddress)}.</p>
  ${route ? `<p style="margin-top:22px"><a class="btn btn-primary" href="${esc(route)}" target="_blank" rel="noopener">${icon(I.pin, 20)} Plan uw route</a></p>` : ""}
</div></section>`,
    closing: () => "",
  };

  const contactItems = [
    f.phone && tel ? `<div class="contact-item"><div class="ic">${icon(I.phone, 22)}</div><div><div>Bel ons</div><a href="${esc(tel)}">${esc(f.phone)}</a></div></div>` : "",
    f.email && mail ? `<div class="contact-item"><div class="ic">${icon(I.mail, 22)}</div><div><div>Mail ons</div><a href="${esc(mail)}">${esc(f.email)}</a></div></div>` : "",
    fullAddress ? `<div class="contact-item"><div class="ic">${icon(I.pin, 22)}</div><div><div>Adres</div>${route ? `<a href="${esc(route)}" target="_blank" rel="noopener">${esc(fullAddress)}</a>` : `<span>${esc(fullAddress)}</span>`}</div></div>` : "",
  ].filter(Boolean);

  const title = c.meta.title.includes(f.businessName) ? c.meta.title : `${f.businessName} | ${c.meta.title}`;

  return `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(c.meta.description)}">
${opts.noindex ? `<meta name="robots" content="noindex, nofollow">` : ""}
${opts.canonicalUrl ? `<link rel="canonical" href="${esc(opts.canonicalUrl)}">` : ""}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(c.meta.description)}">
<meta property="og:type" content="website">
<meta name="theme-color" content="${PALETTES[c.style.palette]?.primary ?? "#333"}">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect width='24' height='24' rx='6' fill='${PALETTES[c.style.palette]?.primary ?? "#333"}'/></svg>`)}">
<style>${css(c, profile)}</style>
<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
</head>
<body class="layout-${esc(c.style.layout)}">
<a class="skip" href="#main">Naar de inhoud</a>
${opts.previewBanner ? `<div class="demo-bar" role="note"><strong>Voorbeeldwebsite</strong> voor ${esc(f.businessName)} — vrijblijvend gemaakt door ${esc(opts.previewBanner.senderName)}. Teksten en diensten zijn een voorstel.</div>` : ""}
<header class="top"><div class="wrap">
  <a class="brand" href="#top"><span class="mark">${icon(profile.icon, 20)}</span>${esc(f.businessName)}</a>
  <nav class="menu" aria-label="Hoofdmenu">${navItems.map(([id, label]) => `<a href="#${id}">${esc(label)}</a>`).join("")}</nav>
  <a class="btn btn-primary btn-sm" href="${esc(ctaHref)}">${esc(ctaLabel)}</a>
</div></header>
<main id="main">
<section class="hero" id="top"><div class="wrap">
  <div>
    <div class="eyebrow reveal">${icon(I.pin, 16)} ${esc([f.category, f.city].filter(Boolean).join(" in "))}</div>
    <h1 class="reveal d1">${esc(f.businessName)}<span style="display:block;font-size:.55em;margin-top:.35em;opacity:.92">${esc(c.hero.headline)}</span></h1>
    <p class="lead reveal d2">${esc(c.hero.subheadline)}</p>
    <div class="actions reveal d3">
      <a class="btn btn-primary" href="${esc(ctaHref)}">${esc(ctaLabel)} ${icon(I.arrow, 18)}</a>
      <a class="btn btn-ghost" href="#contact">Neem contact op</a>
    </div>
    <div class="facts reveal d3">
      ${f.rating !== null && (f.reviewCount ?? 0) >= 3 ? `<span>${icon(I.star, 18)} ${esc(String(f.rating).replace(".", ","))} op Google (${esc(String(f.reviewCount))} reviews)</span>` : ""}
      ${f.openingHours.length ? `<span>${icon(I.clock, 18)} <a href="#hours">Bekijk openingstijden</a></span>` : ""}
    </div>
  </div>
  <div class="art" aria-hidden="true"><div class="blob"></div><div class="blob2"></div><div class="glyph">${icon(profile.icon, 150)}</div></div>
</div></section>
${sections.map((s) => sectionHtml[s]()).join("\n")}
<section id="contact" class="block" aria-labelledby="h-contact"><div class="wrap">
  <div class="closing reveal">
    <h2 id="h-contact">${esc(c.closing.title)}</h2>
    <p>${esc(c.closing.text)}</p>
    <a class="btn btn-primary" href="${esc(ctaHref)}">${esc(ctaLabel)}</a>
  </div>
  ${contactItems.length ? `<div class="contact-grid">${contactItems.join("")}</div>` : ""}
</div></section>
</main>
<footer><div class="wrap">
  <div><strong>${esc(f.businessName)}</strong>${fullAddress ? ` · ${esc(fullAddress)}` : ""}${f.kvkNumber ? ` · KvK ${esc(f.kvkNumber)}` : ""}</div>
  <div>© ${year} ${esc(f.businessName)}</div>
</div></footer>
<div class="mobile-cta">
  ${ctaHref === tel
    ? route ? `<a class="btn btn-ghost" href="${esc(route)}" target="_blank" rel="noopener">${icon(I.pin, 18)} Route</a>` : ""
    : tel ? `<a class="btn btn-ghost" href="${esc(tel)}">${icon(I.phone, 18)} Bellen</a>` : ""}
  <a class="btn btn-primary" href="${esc(ctaHref)}">${esc(ctaLabel)}</a>
</div>
</body>
</html>`;
}
