/**
 * Veilig een externe webpagina ophalen:
 * - alleen http/https, standaardpoorten
 * - weigert interne/privé IP-adressen (SSRF-bescherming), ook na elke redirect
 * - harde timeout en maximale grootte, zodat een kapotte site niets blokkeert
 * - volgt redirects zelf (max. 5) zodat we ze kunnen tellen
 */
import { promises as dns } from "node:dns";
import net from "node:net";

export interface FetchedPage {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  contentType: string;
  body: string;
  redirects: string[];
  timeMs: number;
  bytes: number;
  truncated: boolean;
}

export type PageFetcher = (url: string) => Promise<FetchedPage>;

export type FetchErrorCode = "invalid_url" | "blocked" | "dns" | "timeout" | "network" | "tls" | "too_many_redirects";

export class PageFetchError extends Error {
  constructor(
    message: string,
    public code: FetchErrorCode,
  ) {
    super(message);
    this.name = "PageFetchError";
  }
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Alleen voor tests (lokale testserver). Nooit in productie aanzetten. */
  allowPrivateHosts?: boolean;
  userAgent?: string;
}

const USER_AGENT =
  "Mozilla/5.0 (compatible; WebsiteQualityCheck/1.0; +https://example.invalid/bot)";

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateIp(v6.slice(7));
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}

async function assertPublicHost(url: URL, allowPrivate: boolean): Promise<void> {
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new PageFetchError(`Protocol ${url.protocol} niet toegestaan`, "invalid_url");
  }
  if (url.port && !["80", "443"].includes(url.port) && !allowPrivate) {
    throw new PageFetchError(`Poort ${url.port} niet toegestaan`, "blocked");
  }
  if (allowPrivate) return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new PageFetchError("Interne hostnaam geblokkeerd", "blocked");
  }
  let addresses: { address: string }[];
  try {
    addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  } catch {
    throw new PageFetchError(`Domein ${host} bestaat niet of is onbereikbaar (DNS)`, "dns");
  }
  if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) {
    throw new PageFetchError("Adres wijst naar een intern netwerk — geblokkeerd", "blocked");
  }
}

async function readLimited(res: Response, maxBytes: number): Promise<{ text: string; bytes: number; truncated: boolean }> {
  if (!res.body) return { text: "", bytes: 0, truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      chunks.push(value.slice(0, value.byteLength - (bytes - maxBytes)));
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  const charset = /charset=([\w-]+)/i.exec(res.headers.get("content-type") ?? "")?.[1]?.toLowerCase();
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset && charset !== "utf8" ? charset : "utf-8");
  } catch {
    decoder = new TextDecoder("utf-8");
  }
  return { text: decoder.decode(buf), bytes, truncated };
}

export function createSafeFetcher(opts: SafeFetchOptions = {}): PageFetcher {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const maxBytes = opts.maxBytes ?? 1_500_000;
  const maxRedirects = opts.maxRedirects ?? 5;
  const allowPrivate = opts.allowPrivateHosts ?? false;

  return async (input: string) => {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      throw new PageFetchError(`Ongeldige URL: ${input}`, "invalid_url");
    }
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const redirects: string[] = [];
    try {
      for (;;) {
        await assertPublicHost(url, allowPrivate);
        let res: Response;
        try {
          res = await fetch(url, {
            redirect: "manual",
            signal: controller.signal,
            headers: {
              "User-Agent": opts.userAgent ?? USER_AGENT,
              Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
              "Accept-Language": "nl-NL,nl;q=0.9,en;q=0.5",
            },
          });
        } catch (err) {
          if (controller.signal.aborted) throw new PageFetchError(`Geen reactie binnen ${timeoutMs / 1000}s`, "timeout");
          const cause = (err as { cause?: { code?: string; message?: string } }).cause;
          const code = cause?.code ?? "";
          if (/CERT|SSL|TLS/i.test(code + (cause?.message ?? ""))) {
            throw new PageFetchError(`SSL/TLS-fout: ${cause?.message ?? code}`, "tls");
          }
          if (code === "ENOTFOUND" || code === "EAI_AGAIN") throw new PageFetchError("Domein niet gevonden (DNS)", "dns");
          throw new PageFetchError(`Verbinding mislukt (${code || (err as Error).message})`, "network");
        }
        const location = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && location) {
          await res.body?.cancel().catch(() => {});
          if (redirects.length >= maxRedirects) throw new PageFetchError("Te veel redirects", "too_many_redirects");
          url = new URL(location, url);
          redirects.push(url.toString());
          continue;
        }
        const { text, bytes, truncated } = await readLimited(res, maxBytes);
        return {
          requestedUrl: input,
          finalUrl: url.toString(),
          status: res.status,
          contentType: res.headers.get("content-type") ?? "",
          body: text,
          redirects,
          timeMs: Date.now() - started,
          bytes,
          truncated,
        };
      }
    } catch (err) {
      if (controller.signal.aborted && !(err instanceof PageFetchError)) {
        throw new PageFetchError(`Geen reactie binnen ${timeoutMs / 1000}s`, "timeout");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };
}
