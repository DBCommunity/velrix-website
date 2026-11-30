import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import {
  analyzeEmail,
  classifyContact,
  detectLegalForm,
} from "@/lib/services/compliance/contact-classifier";
import { assertNotDemoData } from "@/lib/services/demo";
import { planSearch } from "@/lib/services/lead-finder/cost";
import { DemoPlacesClient, createDemoFetcher } from "@/lib/services/lead-finder/demo-data";
import { GooglePlacesClient } from "@/lib/services/lead-finder/google-places.service";
import { dedupeInMemory } from "@/lib/services/lead-finder/lead-deduplicator";
import {
  cleanWebsiteUrl,
  normalizePhone,
  normalizePlace,
  parseOpeningHours,
} from "@/lib/services/lead-finder/lead-normalizer";
import { LEAD_SCORE_RULES, calculateLeadScore, type LeadScoreInput } from "@/lib/services/lead-finder/lead-scorer";
import { mapWithConcurrency } from "@/lib/services/util/batch";
import { ExternalApiError, withRetry } from "@/lib/services/util/retry";
import { createSafeFetcher, isPrivateIp } from "@/lib/services/website-checker/safe-fetch";
import { checkWebsite, dedupeDomain } from "@/lib/services/website-checker/website-checker.service";
import {
  CHECK_WEIGHTS,
  TOTAL_CHECK_POINTS,
  computeWebsiteScore,
  scoreBand,
} from "@/lib/services/website-checker/website-score";
import { startFixtureServer } from "./fixtures-server";

const noSleep = async () => {};

let server: { url: string; close: () => Promise<void> };
const fetcher = createSafeFetcher({ allowPrivateHosts: true, timeoutMs: 1500 });

beforeAll(async () => {
  server = await startFixtureServer();
});
afterAll(async () => server.close());

// ---------------------------------------------------------------------------
describe("website score", () => {
  it("12. alle checks samen zijn precies 100 punten", () => {
    expect(TOTAL_CHECK_POINTS).toBe(100);
  });
  it("12. telt behaalde punten op, trekt aftrekposten af, respecteert plafond", () => {
    const checks = Object.entries(CHECK_WEIGHTS).map(([id, points]) => ({
      id, label: id, points, earned: points, passed: true,
    }));
    expect(computeWebsiteScore(checks, [])).toBe(100);
    expect(computeWebsiteScore(checks, [{ id: "old", label: "oud", points: -10 }])).toBe(90);
    expect(computeWebsiteScore(checks, [], 10)).toBe(10);
    expect(computeWebsiteScore([], [{ id: "x", label: "x", points: -10 }])).toBe(0);
  });
  it("12. scorebanden", () => {
    expect(scoreBand(95)?.label).toBe("Uitstekende website");
    expect(scoreBand(80)?.label).toBe("Goede website");
    expect(scoreBand(60)?.label).toBe("Matige website");
    expect(scoreBand(30)?.label).toBe("Slechte/verouderde website");
    expect(scoreBand(0)?.label).toBe("Geen of vrijwel geen website");
    expect(scoreBand(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe("website checker (echte HTTP-server)", () => {
  it("4. bedrijf zonder website → score 0, status none", async () => {
    const r = await checkWebsite(null);
    expect(r.hasWebsite).toBe(false);
    expect(r.websiteQualityScore).toBe(0);
    expect(r.websiteStatus).toBe("none");
  });

  it("6. goede website → professioneel, hoge score, e-mail + rechtsvorm gevonden", async () => {
    const r = await checkWebsite(`${server.url}/good`, { fetcher, businessName: "Autobedrijf Voorbeeld" });
    expect(r.reachable).toBe(true);
    expect(r.httpStatus).toBe(200);
    expect(r.mobileFriendly).toBe(true);
    expect(r.websiteQualityScore).toBeGreaterThanOrEqual(80); // alleen https ontbreekt lokaal
    expect(r.websiteStatus).toBe("professional");
    expect(r.checks.find((c) => c.id === "https")?.passed).toBe(false);
    expect(r.checks.find((c) => c.id === "cta")?.passed).toBe(true);
    expect(r.checks.find((c) => c.id === "opening_hours")?.passed).toBe(true);
    expect(r.bestEmail?.email).toBe("info@good-site.nl");
    expect(r.bestEmail?.source).toContain("/good");
    expect(r.legalForm).toBe("bv");
  });

  it("7. slechte website → verouderd, lage score, concrete redenen", async () => {
    const r = await checkWebsite(`${server.url}/poor`, { fetcher, businessName: "Kapsalon Voorbeeld" });
    expect(r.reachable).toBe(true);
    expect(r.websiteStatus).toBe("outdated");
    expect(r.websiteQualityScore).toBeLessThan(25);
    expect(r.mobileFriendly).toBe(false);
    expect(r.issues).toEqual(
      expect.arrayContaining([
        "Geen mobiele viewport-tag",
        expect.stringContaining("Verouderde HTML-tags"),
        expect.stringMatching(/Copyright-jaar 2014/),
      ]),
    );
    expect(r.bestEmail?.email).toBe("jan.jansen@poor-site.nl");
  });

  it("matige website → haalt e-mail van de contactpagina", async () => {
    const r = await checkWebsite(`${server.url}/mediocre`, { fetcher, businessName: "Schilders Kleur" });
    expect(r.websiteStatus).toBe("outdated");
    expect(r.pagesFetched).toBe(2);
    expect(r.bestEmail?.email).toBe("info@schilders-kleur.nl");
    expect(r.bestEmail?.source).toContain("/mediocre-contact");
    expect(r.legalForm).toBe("vof");
  });

  it("geparkeerde pagina → maximaal 10 punten", async () => {
    const r = await checkWebsite(`${server.url}/parked`, { fetcher });
    expect(r.websiteQualityScore).toBeLessThanOrEqual(10);
    expect(r.issues.join(" ")).toMatch(/Placeholder|inhoud/);
  });

  it("5. kapotte website: HTTP 500 / 404 / redirect-lus / geen server / timeout", async () => {
    const r500 = await checkWebsite(`${server.url}/error`, { fetcher });
    expect(r500.websiteStatus).toBe("broken");
    expect(r500.websiteQualityScore).toBe(0);
    expect(r500.summary).toContain("HTTP 500");

    expect((await checkWebsite(`${server.url}/notfound`, { fetcher })).websiteStatus).toBe("broken");

    const loop = await checkWebsite(`${server.url}/loop`, { fetcher });
    expect(loop.websiteStatus).toBe("broken");
    expect(loop.summary).toMatch(/redirects/);

    const refused = await checkWebsite("http://127.0.0.1:1/", { fetcher });
    expect(refused.websiteStatus).toBe("broken");
    expect(refused.checkStatus).toBe("unreachable");

    const slow = await checkWebsite(`${server.url}/slow`, {
      fetcher: createSafeFetcher({ allowPrivateHosts: true, timeoutMs: 300 }),
    });
    expect(slow.websiteStatus).toBe("broken");
    expect(slow.summary).toMatch(/Geen reactie/);
  }, 15_000);

  it("volgt redirects en telt ze", async () => {
    const r = await checkWebsite(`${server.url}/redirect`, { fetcher });
    expect(r.redirects).toHaveLength(1);
    expect(r.finalUrl).toContain("/good");
  });

  it("alleen social media → social_only zonder netwerkverzoek", async () => {
    const spy = vi.fn();
    const r = await checkWebsite("https://www.instagram.com/kapper", { fetcher: spy });
    expect(r.websiteStatus).toBe("social_only");
    expect(spy).not.toHaveBeenCalled();
  });

  it("SSRF-bescherming: interne adressen worden geblokkeerd", async () => {
    const prod = createSafeFetcher();
    await expect(prod(`${server.url}/good`)).rejects.toMatchObject({ code: "blocked" });
    await expect(prod("http://localhost/")).rejects.toMatchObject({ code: "blocked" });
    await expect(prod("ftp://example.com/")).rejects.toMatchObject({ code: "invalid_url" });
    expect(isPrivateIp("10.1.2.3")).toBe(true);
    expect(isPrivateIp("192.168.1.1")).toBe(true);
    expect(isPrivateIp("169.254.169.254")).toBe(true);
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("8.8.8.8")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("contact-classificatie", () => {
  it("8. persoonlijk e-mailadres → NEEDS_REVIEW", () => {
    for (const email of ["jan@bedrijf.nl", "peter@bedrijf.nl", "jan.jansen@bedrijf.nl", "j.jansen@bedrijf.nl"]) {
      expect(analyzeEmail(email, "Garage Noord").kind).toBe("personal");
      expect(classifyContact({ email, businessName: "Garage Noord", legalForm: "bv", doNotContact: false }).classification).toBe("NEEDS_REVIEW");
    }
  });

  it("9. algemeen zakelijk adres van een B.V. → SAFE_TO_REVIEW", () => {
    for (const email of ["info@bedrijf.nl", "contact@bedrijf.nl", "sales@bedrijf.nl", "office@bedrijf.nl", "info.weesp@bedrijf.nl"]) {
      expect(analyzeEmail(email).kind).toBe("generic");
      const r = classifyContact({ email, businessName: "Bedrijf", legalForm: "bv", doNotContact: false });
      expect(r.classification).toBe("SAFE_TO_REVIEW");
      expect(r.reasons.join(" ")).toMatch(/handmatige goedkeuring/);
    }
  });

  it("eenmanszaak of onbekende rechtsvorm → NEEDS_REVIEW, ook bij info@", () => {
    expect(classifyContact({ email: "info@x.nl", businessName: "X", legalForm: "eenmanszaak", doNotContact: false }).classification).toBe("NEEDS_REVIEW");
    const unknown = classifyContact({ email: "info@x.nl", businessName: "X", legalForm: "unknown", doNotContact: false });
    expect(unknown.classification).toBe("NEEDS_REVIEW");
    expect(unknown.reasons[0]).toMatch(/KvK/);
  });

  it("freemail → NEEDS_REVIEW", () => {
    const r = classifyContact({ email: "kapsalonanna@gmail.com", businessName: "Kapsalon Anna", legalForm: "bv", doNotContact: false });
    expect(r.classification).toBe("NEEDS_REVIEW");
  });

  it("10. opt-out → DO_NOT_CONTACT; geen e-mail → WEBSITE_ONLY", () => {
    expect(classifyContact({ email: "info@x.nl", businessName: "X", legalForm: "bv", doNotContact: true }).classification).toBe("DO_NOT_CONTACT");
    expect(classifyContact({ email: null, businessName: "X", legalForm: "bv", doNotContact: false }).classification).toBe("WEBSITE_ONLY");
  });

  it("rechtsvorm herkennen zonder 'bv.' (bijvoorbeeld) verkeerd te lezen", () => {
    expect(detectLegalForm("Garage Jansen B.V.")).toBe("bv");
    expect(detectLegalForm("Stichting Sport")).toBe("stichting");
    expect(detectLegalForm("Kapper", "Wij knippen bv. ook kinderen")).toBe("unknown");
    expect(detectLegalForm("Kapper", "Eenmanszaak ingeschreven bij KvK")).toBe("eenmanszaak");
  });
});

// ---------------------------------------------------------------------------
describe("lead score", () => {
  const base: LeadScoreInput = {
    businessName: "Kapsalon Test",
    websiteStatus: "none",
    websiteQualityScore: 0,
    email: null,
    classification: "WEBSITE_ONLY",
    reviewCount: 142,
    rating: 4.6,
    category: "kapper",
    phone: "0294 123456",
    address: "Straat 1",
    openingHours: { maandag: "09:00–17:00" },
    businessStatus: "OPERATIONAL",
    distanceKm: 2.1,
    radiusKm: 30,
    city: "Weesp",
    doNotContact: false,
    previouslyContacted: false,
  };

  it("11. geen website + veel reviews + contactgegevens + lokaal = 87", () => {
    const r = calculateLeadScore(base);
    expect(r.score).toBe(87);
    expect(r.reasons.map((x) => x.reason)).toEqual(
      expect.arrayContaining(["Geen website", "142 Google-reviews", "Zakelijk telefoonnummer beschikbaar", "Lokaal bedrijf (2.1 km)"]),
    );
    expect(r.reasons.reduce((s, x) => s + x.points, 0)).toBe(87);
  });

  it("11. goede website wordt zwaar afgestraft, maximum 100, minimum 0", () => {
    const good = calculateLeadScore({ ...base, websiteStatus: "professional", websiteQualityScore: 88 });
    expect(good.reasons[0]).toEqual({ points: LEAD_SCORE_RULES.goodWebsitePenalty, reason: "Heeft al een goede website (88/100)" });
    expect(good.score).toBe(0); // 87 - 40 + (-50) → begrensd op 0
    const max = calculateLeadScore({ ...base, email: "info@kapsalontest.nl" });
    expect(max.score).toBe(100);
    const min = calculateLeadScore({ ...base, websiteStatus: "professional", reviewCount: 0, phone: null, category: null, businessStatus: "CLOSED_TEMPORARILY", previouslyContacted: true });
    expect(min.score).toBe(0);
  });

  it("11. opt-out → altijd 0", () => {
    expect(calculateLeadScore({ ...base, doNotContact: true }).score).toBe(0);
  });

  it("11. websitekwaliteit bepaalt de punten voor een slechte site", () => {
    const s = (q: number) => calculateLeadScore({ ...base, websiteStatus: "outdated", websiteQualityScore: q }).reasons[0];
    expect(s(10).points).toBe(LEAD_SCORE_RULES.veryPoorWebsite);
    expect(s(40).points).toBe(LEAD_SCORE_RULES.poorWebsite);
    expect(s(60).points).toBe(LEAD_SCORE_RULES.mediocreWebsite);
  });
});

// ---------------------------------------------------------------------------
describe("Google Places client", () => {
  const okBody = { places: [{ id: "p1", displayName: { text: "Test" } }], nextPageToken: "n" };
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
  const params = { query: "kapper", center: { latitude: 52.3, longitude: 5.04 }, radiusMeters: 30_000, pageSize: 20 };

  it("stuurt key in header (nooit in URL), field mask, en begrenst radius op 50 km", async () => {
    const fetchFn = vi.fn(async () => json(200, okBody));
    const client = new GooglePlacesClient({ apiKey: "test-key", fetchFn: fetchFn as unknown as typeof fetch, sleepFn: noSleep, minIntervalMs: 0 });
    const res = await client.textSearch({ ...params, radiusMeters: 90_000 });
    expect(res.places).toHaveLength(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("test-key");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Goog-Api-Key"]).toBe("test-key");
    expect(headers["X-Goog-FieldMask"]).toContain("places.websiteUri");
    expect(JSON.parse(init.body as string).locationBias.circle.radius).toBe(50_000);
  });

  it("13. API-fout (403) → duidelijke fout, geen retries", async () => {
    const fetchFn = vi.fn(async () => json(403, { error: { message: "API key not valid", status: "PERMISSION_DENIED" } }));
    const client = new GooglePlacesClient({ apiKey: "k", fetchFn: fetchFn as unknown as typeof fetch, sleepFn: noSleep, minIntervalMs: 0 });
    const err = await client.textSearch(params).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.message).toMatch(/403.*PERMISSION_DENIED.*Places API \(New\)/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("14. rate limit (429) → wacht (Retry-After) en probeert opnieuw", async () => {
    const waits: number[] = [];
    let n = 0;
    const fetchFn = vi.fn(async () => (++n <= 2 ? json(429, { error: { message: "quota" } }, { "Retry-After": "2" }) : json(200, okBody)));
    const client = new GooglePlacesClient({
      apiKey: "k",
      fetchFn: fetchFn as unknown as typeof fetch,
      sleepFn: async (ms) => void waits.push(ms),
      minIntervalMs: 0,
    });
    const res = await client.textSearch(params);
    expect(res.places).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(waits.filter((w) => w === 2000)).toHaveLength(2);
    expect(client.requestCount).toBe(3);
  });

  it("14. exponential backoff bij 5xx, geeft op na max. pogingen", async () => {
    const waits: number[] = [];
    const fn = vi.fn(async () => {
      throw new ExternalApiError("boom", 503);
    });
    await expect(withRetry(fn, { retries: 3, baseDelayMs: 100, sleepFn: async (ms) => void waits.push(ms) })).rejects.toThrow("boom");
    expect(fn).toHaveBeenCalledTimes(4);
    expect(waits[0]).toBeGreaterThanOrEqual(80);
    expect(waits[0]).toBeLessThanOrEqual(120);
    expect(waits[2]).toBeGreaterThanOrEqual(320);
    expect(waits[2]).toBeLessThanOrEqual(480);
  });

  it("zonder API-key: duidelijke configuratiefout", () => {
    const old = process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.GOOGLE_PLACES_API_KEY;
    expect(() => new GooglePlacesClient()).toThrow(/GOOGLE_PLACES_API_KEY/);
    if (old) process.env.GOOGLE_PLACES_API_KEY = old;
  });
});

// ---------------------------------------------------------------------------
describe("normalisatie, dedupe, kosten, batching", () => {
  it("normaliseert een Places-resultaat", () => {
    const lead = normalizePlace(
      {
        id: "ChIJ123",
        displayName: { text: "  Kapsalon   Vecht " },
        addressComponents: [
          { longText: "Slijkstraat", shortText: "Slijkstraat", types: ["route"] },
          { longText: "12", shortText: "12", types: ["street_number"] },
          { longText: "1381 bc", shortText: "1381 BC", types: ["postal_code"] },
          { longText: "Weesp", shortText: "Weesp", types: ["locality"] },
        ],
        location: { latitude: 52.31, longitude: 5.05 },
        websiteUri: "https://www.kapsalon.nl/?utm_source=gmb&utm_medium=x",
        nationalPhoneNumber: "0294 - 41 23 45",
        rating: 4.66,
        userRatingCount: 12,
        regularOpeningHours: { weekdayDescriptions: ["maandag: 09:00–17:00", "Sunday: Closed"] },
      },
      { category: "Kapper", center: { latitude: 52.3077, longitude: 5.0417 }, source: "google_places" },
    )!;
    expect(lead.business_name).toBe("Kapsalon Vecht");
    expect(lead.address).toBe("Slijkstraat 12");
    expect(lead.postal_code).toBe("1381 BC");
    expect(lead.phone_normalized).toBe("+31294412345");
    expect(lead.website).toBe("https://www.kapsalon.nl/");
    expect(lead.website_domain).toBe("kapsalon.nl");
    expect(lead.rating).toBe(4.7);
    expect(lead.category).toBe("kapper");
    expect(lead.opening_hours).toEqual({ maandag: "09:00–17:00", zondag: "Closed" });
    expect(lead.distance_km).toBeGreaterThan(0);
    expect(lead.distance_km).toBeLessThan(2);
  });

  it("hulpfuncties", () => {
    expect(normalizePhone("+31 (0)20 123 4567")).toBe("+31201234567");
    expect(normalizePhone("020-1234567")).toBe("+31201234567");
    expect(normalizePhone("0031 20 1234567")).toBe("+31201234567");
    expect(cleanWebsiteUrl("site.nl?gclid=1&page=2")).toBe("https://site.nl/?page=2");
    expect(parseOpeningHours(undefined)).toBeNull();
    expect(dedupeDomain("https://www.facebook.com/kapper")).toBeNull();
    expect(dedupeDomain("https://www.kapper.nl/home")).toBe("kapper.nl");
  });

  it("1-3. ontdubbelen binnen één zoekresultaat (place id, telefoon, domein)", () => {
    const mk = (o: Partial<{ google_place_id: string; phone_normalized: string | null; website_domain: string | null; business_name: string }>) => ({
      google_place_id: "x", phone_normalized: null, website_domain: null, business_name: "A", postal_code: null, city: null, ...o,
    });
    const { unique, duplicates } = dedupeInMemory([
      mk({ google_place_id: "1", business_name: "Een" }),
      mk({ google_place_id: "1", business_name: "Een (andere categorie)" }),
      mk({ google_place_id: "2", business_name: "Twee", phone_normalized: "+31201" }),
      mk({ google_place_id: "3", business_name: "Drie", phone_normalized: "+31201" }),
      mk({ google_place_id: "4", business_name: "Vier", website_domain: "vier.nl" }),
      mk({ google_place_id: "5", business_name: "Vijf", website_domain: "vier.nl" }),
      mk({ google_place_id: "6", business_name: "Zes" }),
    ]);
    expect(unique.map((u) => u.google_place_id)).toEqual(["1", "2", "4", "6"]);
    expect(duplicates).toBe(3);
  });

  it("kostenschatting", () => {
    const all = planSearch({ categories: 18, maxResults: 100, pricePer1000Usd: 35, needsGeocode: true });
    expect(all.pageSize).toBe(6);
    expect(all.requests).toBe(19);
    expect(all.estimatedCostUsd).toBeCloseTo(0.665, 3);
    const one = planSearch({ categories: 1, maxResults: 100, pricePer1000Usd: 35, needsGeocode: false });
    expect(one.pagesPerCategory).toBe(3); // Google geeft max. 60 per zoekterm
    expect(one.maxResultsReachable).toBe(60);
  });

  it("15. batch: één mislukt item laat de rest niet crashen en respecteert concurrency", async () => {
    let active = 0;
    let peak = 0;
    const results = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 4, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (n === 5) throw new Error("kapot");
      return n * 2;
    });
    expect(peak).toBeLessThanOrEqual(4);
    expect(results.filter((r) => r.ok)).toHaveLength(11);
    expect(results[4]).toMatchObject({ ok: false });
    expect(results[11]).toEqual({ ok: true, value: 24 });
  });
});

describe("demo mode", () => {
  it("demo-client en demo-import werken niet zonder DEMO_MODE=true", () => {
    delete process.env.DEMO_MODE;
    expect(() => new DemoPlacesClient()).toThrow(/DEMO_MODE/);
    expect(() => assertNotDemoData({ business_name: "[DEMO] Kapper" })).toThrow(/DEMO_MODE/);
    expect(() => assertNotDemoData({ business_name: "Kapper", source: "demo" })).toThrow();
    expect(() => assertNotDemoData({ business_name: "Kapper", source: "google_places" })).not.toThrow();
  });

  it("demo-fetcher serveert fixtures", async () => {
    const f = createDemoFetcher();
    const r = await checkWebsite("https://good.demo.example.com", { fetcher: f, allowExampleEmails: true });
    expect(r.websiteStatus).toBe("professional");
    expect(r.bestEmail?.email).toBe("info@good.demo.example.com");
  });
});
