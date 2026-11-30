/**
 * Haalt e-mailadressen uit de HTML van de EIGEN website van het bedrijf.
 * Dat zijn publiek gepubliceerde contactgegevens; de pagina-URL wordt als bron bewaard.
 */
export interface FoundEmail {
  email: string;
  source: string;
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;
const IGNORED_DOMAINS = /(example\.(com|org|net)|sentry\.io|wixpress\.com|sentry-next\.wixpress\.com|domain\.(com|nl)|email\.(com|nl)|yourdomain|jouwdomein|uwdomein|godaddy\.com|wordpress\.(com|org))$/i;
const FILE_LIKE = /\.(png|jpe?g|gif|webp|svg|css|js)$/i;

function decodeEntities(html: string): string {
  return html
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&commat;|&#64;/gi, "@")
    .replace(/&period;/gi, ".")
    .replace(/&amp;/gi, "&");
}

export function extractEmails(html: string, pageUrl: string, opts: { allowExampleDomains?: boolean } = {}): FoundEmail[] {
  const decoded = decodeEntities(html);
  const found = new Map<string, FoundEmail>();
  const add = (raw: string) => {
    const email = raw.trim().toLowerCase().replace(/^mailto:/, "").split("?")[0];
    const domain = email.split("@")[1] ?? "";
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/.test(email)) return;
    if (FILE_LIKE.test(email)) return;
    if (!opts.allowExampleDomains && IGNORED_DOMAINS.test(domain)) return;
    if (!found.has(email)) found.set(email, { email, source: pageUrl });
  };
  for (const m of decoded.matchAll(/href\s*=\s*["']mailto:([^"'?]+)/gi)) add(decodeURIComponent(m[1]));
  for (const m of decoded.matchAll(EMAIL_RE)) add(m[0]);
  return [...found.values()];
}

/**
 * Kies het beste adres: voorkeur voor een algemeen adres op het eigen domein.
 */
export function pickBestEmail(emails: FoundEmail[], siteDomain: string | null, isGeneric: (e: string) => boolean): FoundEmail | null {
  if (!emails.length) return null;
  const score = (e: FoundEmail) => {
    const domain = e.email.split("@")[1];
    let s = 0;
    if (siteDomain && (domain === siteDomain || domain.endsWith(`.${siteDomain}`) || siteDomain.endsWith(`.${domain}`))) s += 2;
    if (isGeneric(e.email)) s += 3;
    return s;
  };
  return [...emails].sort((a, b) => score(b) - score(a))[0];
}
