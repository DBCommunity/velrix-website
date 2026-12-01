/**
 * Browsercontrole met Playwright (als die beschikbaar is): console-fouten,
 * mislukte verzoeken, horizontaal scrollen op mobiel/desktop en laadtijd.
 *
 * Op serverless hosting (Vercel) is meestal geen browser aanwezig; dan wordt
 * deze stap overgeslagen en gemeld (de statische QA blijft verplicht).
 */
import { logger } from "@/lib/logger";

/**
 * Node's eigen require, buiten de bundler om (Next.js zou de import anders vervangen).
 * process.getBuiltinModule bestaat sinds Node 22.3.
 */
function nativeRequire(): (id: string) => unknown {
  const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
  const mod = (getBuiltin?.("node:module") ?? null) as { createRequire: (p: string) => (id: string) => unknown } | null;
  if (!mod) throw new Error("process.getBuiltinModule niet beschikbaar (Node < 22.3)");
  return mod.createRequire(`${process.cwd()}/package.json`);
}
import type { BrowserQaResult, QaCheck } from "./qa";

/** Minimale typering van het deel van Playwright dat we gebruiken. */
interface PwPage {
  on(event: "console", cb: (m: { type(): string; text(): string }) => void): void;
  on(event: "pageerror", cb: (e: Error) => void): void;
  on(event: "requestfailed", cb: (r: { url(): string }) => void): void;
  setContent(html: string, opts: { waitUntil: "load"; timeout: number }): Promise<void>;
  evaluate<T>(fn: () => T): Promise<T>;
  waitForTimeout(ms: number): Promise<void>;
  close(): Promise<void>;
}
interface PlaywrightLike {
  chromium: { launch(): Promise<{ newPage(o: { viewport: { width: number; height: number } }): Promise<PwPage>; close(): Promise<void> }> };
}

export type BrowserQaRunner = (html: string) => Promise<BrowserQaResult>;

const SKIPPED = (reason: string): BrowserQaResult => ({
  ran: false,
  reason,
  consoleErrors: [],
  failedRequests: [],
  mobileOverflow: null,
  desktopOverflow: null,
  loadMs: null,
});

export const playwrightBrowserQa: BrowserQaRunner = async (html) => {
  if (process.env.QA_BROWSER === "false") return SKIPPED("Uitgeschakeld (QA_BROWSER=false)");
  let pw: PlaywrightLike;
  try {
    // Playwright is optioneel en wordt niet meegebundeld; createRequire respecteert ook NODE_PATH.
    pw = nativeRequire()("playwright") as PlaywrightLike;
  } catch (err) {
    return SKIPPED(`Playwright niet beschikbaar op deze server (${(err as Error).message.split("\n")[0].slice(0, 120)})`);
  }
  let browser;
  try {
    browser = await pw.chromium.launch();
  } catch (err) {
    return SKIPPED(`Browser kon niet starten: ${(err as Error).message.split("\n")[0]}`);
  }
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  try {
    const measure = async (width: number, height: number) => {
      const page = await browser.newPage({ viewport: { width, height } });
      page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
      page.on("pageerror", (e) => consoleErrors.push(String(e)));
      page.on("requestfailed", (r) => failedRequests.push(r.url()));
      const started = Date.now();
      await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
      const loadMs = Date.now() - started;
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      // Na de (korte) intro-animaties moet de hoofdtekst volledig zichtbaar en leesbaar in beeld staan.
      await page.waitForTimeout(900);
      const hidden = await page.evaluate(() => {
        const problems: string[] = [];
        for (const sel of ["h1", ".hero p.lead", ".hero .btn-primary"]) {
          const el = document.querySelector(sel) as HTMLElement | null;
          if (!el) continue;
          const st = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (Number(st.opacity) < 0.5 || st.visibility === "hidden" || r.width === 0 || r.top > window.innerHeight) problems.push(sel);
        }
        return problems;
      });
      await page.close();
      return { overflow, loadMs, hidden };
    };
    const mobile = await measure(390, 844);
    const desktop = await measure(1366, 900);
    return {
      ran: true,
      consoleErrors,
      failedRequests,
      mobileOverflow: mobile.overflow,
      desktopOverflow: desktop.overflow,
      loadMs: Math.max(mobile.loadMs, desktop.loadMs),
      hiddenContent: [...new Set([...mobile.hidden.map((h) => `mobiel: ${h}`), ...desktop.hidden.map((h) => `desktop: ${h}`)])],
    };
  } catch (err) {
    logger.warn("Browser-QA mislukt", { error: (err as Error).message });
    return SKIPPED(`Browsercontrole mislukt: ${(err as Error).message.split("\n")[0]}`);
  } finally {
    await browser.close().catch(() => {});
  }
};

export function browserChecks(r: BrowserQaResult | null): QaCheck[] {
  if (!r || !r.ran) {
    return [
      {
        id: "browser",
        label: "Browsercontrole (console, mobiel, desktop)",
        passed: false,
        severity: "warning",
        repairable: false,
        detail: r?.reason ?? "Niet uitgevoerd",
      },
    ];
  }
  return [
    { id: "console_errors", label: "Geen console errors", passed: r.consoleErrors.length === 0 && r.failedRequests.length === 0, severity: "error", repairable: false, detail: [...r.consoleErrors, ...r.failedRequests].slice(0, 3).join("; ") || undefined },
    { id: "mobile_layout", label: "Mobiele layout (390px) zonder horizontaal scrollen", passed: r.mobileOverflow === false, severity: "error", repairable: false },
    { id: "desktop_layout", label: "Desktop layout (1366px) zonder horizontaal scrollen", passed: r.desktopOverflow === false, severity: "error", repairable: false },
    { id: "content_visible", label: "Hoofdtekst en knop zichtbaar boven de vouw (na animaties)", passed: (r.hiddenContent ?? []).length === 0, severity: "error", repairable: false, detail: r.hiddenContent?.join(", ") || undefined },
    { id: "load_time", label: "Laadtijd in browser < 3 s", passed: (r.loadMs ?? 0) < 3000, severity: "warning", repairable: false, detail: `${r.loadMs} ms` },
  ];
}
