/**
 * Integratie + end-to-end: Search → results → website check → scoring → opslag → dashboard-query.
 * Gebruikt een test-Places-client en een echte lokale HTTP-server met testwebsites.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCompany, getCompany, listCompanies, updateCompany } from "@/database/repositories/companies";
import { listRunErrors } from "@/database/repositories/discovery";
import { addOptOut } from "@/database/repositories/optOuts";
import { getSettings, updateSettings } from "@/database/repositories/settings";
import { closePool, query } from "@/lib/db";
import {
  checkCompanyWebsite,
  checkWebsitesBatch,
  processNextBatch,
  rescoreCompany,
  runDiscoveryToCompletion,
  startDiscovery,
  type LeadFinderDeps,
} from "@/lib/services/lead-finder/lead-finder.service";
import type { PlacesClient, RawPlace, TextSearchParams } from "@/lib/services/lead-finder/types";
import { createSafeFetcher, type PageFetcher } from "@/lib/services/website-checker/safe-fetch";
import { companyInputSchema } from "@/lib/validation";
import { startFixtureServer } from "./fixtures-server";
import { resetDatabase } from "./helpers";

const CENTER = { latitude: 52.3077, longitude: 5.0417 };

function place(id: string, name: string, o: Partial<RawPlace> & { phone?: string; dLat?: number } = {}): RawPlace {
  return {
    id,
    displayName: { text: name },
    addressComponents: [
      { longText: "Teststraat", shortText: "Teststraat", types: ["route"] },
      { longText: id.replace(/\D/g, "") || "1", shortText: "1", types: ["street_number"] },
      { longText: `1381 ${id.toUpperCase().slice(-2)}`, shortText: "", types: ["postal_code"] },
      { longText: "Weesp", shortText: "Weesp", types: ["locality"] },
    ],
    location: { latitude: CENTER.latitude + (o.dLat ?? 0.001), longitude: CENTER.longitude },
    nationalPhoneNumber: o.phone ?? `0294 ${100000 + ([...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 900000, 7))}`,
    googleMapsUri: `https://maps.google.com/?cid=${id}`,
    rating: 4.5,
    userRatingCount: 40,
    businessStatus: "OPERATIONAL",
    ...o,
  };
}

/** Test-Places-client: geeft per categorie vaste resultaten, telt requests. */
class TestPlaces implements PlacesClient {
  readonly kind = "test" as const;
  requestCount = 0;
  constructor(private byCategory: Record<string, RawPlace[]>) {}
  async geocode() {
    this.requestCount++;
    return CENTER;
  }
  async textSearch(p: TextSearchParams) {
    this.requestCount++;
    const all = this.byCategory[p.query] ?? [];
    const offset = p.pageToken ? Number(p.pageToken) : 0;
    const next = offset + p.pageSize < all.length ? String(offset + p.pageSize) : undefined;
    return { places: all.slice(offset, offset + p.pageSize), nextPageToken: next };
  }
}

let server: { url: string; close: () => Promise<void> };
let deps: LeadFinderDeps;
const HOST_TO_PATH: Record<string, string> = {
  "good-site.test": "/good",
  "poor-site.test": "/poor",
  "schilders.test": "/mediocre",
  "broken.test": "/error",
  "extra1.test": "/poor",
  "extra2.test": "/poor",
  "unchecked.test": "/error",
};

const input = (o: Record<string, unknown>) => companyInputSchema.parse({ source: "test", ...o });

beforeAll(async () => {
  await resetDatabase();
  server = await startFixtureServer();
  const real = createSafeFetcher({ allowPrivateHosts: true, timeoutMs: 2000 });
  // Elke test-hostname wijst naar een pad op de lokale server (zodat domeinen verschillen).
  const fetcher: PageFetcher = async (url) => {
    const u = new URL(url);
    if (u.hostname === "explode.test") {
      // Simuleert een onverwachte crash tijdens verwerking (geen gewone netwerkfout).
      return { requestedUrl: url, finalUrl: url, status: 200, contentType: "text/html", body: undefined as unknown as string, redirects: [], timeMs: 1, bytes: 0, truncated: false };
    }
    const path = HOST_TO_PATH[u.hostname];
    if (!path) return real(url);
    return real(`${server.url}${path}`);
  };
  deps = {
    places: new TestPlaces({
      kapper: [
        place("pA1", "Kapsalon Zonder Site"),
        place("pC3", "Kapsalon Retro", { websiteUri: "http://poor-site.test/" }),
        place("pA1", "Kapsalon Zonder Site"), // zelfde place id → in-run duplicaat
        place("pI9", "Kapsalon Gesloten", { businessStatus: "CLOSED_PERMANENTLY" }),
        place("pJ0", "Kapsalon Ver Weg", { dLat: 0.6 }), // ±67 km
      ],
      garage: [
        place("pB2", "Autobedrijf Modern B.V.", { websiteUri: "http://good-site.test/?utm_source=gmb" }),
        place("pE5", "Garage Kapot", { websiteUri: "http://broken.test/" }),
        place("pF6", "Garage Zelfde Telefoon", { phone: "0294 999999" }),
        place("pX8", "Garage Explodeert", { websiteUri: "http://explode.test/" }),
      ],
      schilder: [
        place("pD4", "Schilders Kleur", { websiteUri: "http://schilders.test/" }),
        place("pG7", "Schilder Zelfde Domein", { websiteUri: "https://www.dup-domain.test/" }),
        place("pH8", "Schilder Zelfde Place", {}),
      ],
    }),
    fetcher,
    demo: false,
    allowExampleEmails: false,
  };

  // Bestaande leads voor de dedupe-tests
  await createCompany(input({ business_name: "Bestaand Telefoon", city: "Diemen", phone: "0294-999 999" }));
  await createCompany(input({ business_name: "Bestaand Domein", city: "Muiden", existing_website: "http://dup-domain.test/contact" }));
  await createCompany(input({ business_name: "Bestaand Place", city: "Bussum", google_place_id: "pH8" }));
  // Opt-out vooraf: het adres op de site van Schilders Kleur
  await addOptOut({ email: "info@schilders-kleur.nl", source: "manual" });

  const s = await getSettings();
  await updateSettings({
    ...s,
    location: "Weesp, Nederland",
    search_radius_km: 30,
    categories: ["kapper", "garage", "schilder"],
    maintenance_interval: s.maintenance_interval,
    places_cost_per_1000_usd: 35,
    max_leads_per_search: 100,
    max_website_checks_per_run: 100,
  });
});

afterAll(async () => {
  await server.close();
  await closePool();
});

describe("end-to-end: search → results → website check → scoring → dashboard", () => {
  let runId: string;

  it("voert een volledige zoekactie uit met juiste tellingen", async () => {
    const run = await runDiscoveryToCompletion({ location: "Weesp, Nederland", radius_km: 30, category: null, max_results: 50 }, deps);
    runId = run.id;
    expect(run.status).toBe("completed");
    expect(run.skipped_closed).toBe(1);
    expect(run.outside_radius).toBe(1);
    expect(run.found).toBe(9); // A,C,B,E,F,X,D,G,H (na in-run dedupe)
    expect(run.duplicates).toBe(4); // A dubbel + F (telefoon) + G (domein) + H (place id)
    expect(run.new_count).toBe(5); // A,B,C,D,E
    expect(run.errors).toBe(1); // X
    expect(run.no_website).toBe(1);
    expect(run.poor_website).toBe(3); // C (slecht), D (matig), E (kapot)
    expect(run.good_website).toBe(1); // B
    expect(run.needs_review).toBe(1); // C (persoonlijk adres)
    expect(run.website_checks).toBe(4 + 2); // B,C,D,E + X twee pogingen
    expect(run.places_requests).toBe(1 + 3); // geocode + 3 categorieën
    const errors = await listRunErrors(run.id);
    expect(errors[0].name).toBe("Garage Explodeert");
  });

  it("1. duplicaat Google Place ID wordt overgeslagen", async () => {
    const rows = await query(`select count(*)::int as n from companies where google_place_id = 'pH8'`);
    expect(rows[0].n).toBe(1);
    expect((await listCompanies({ search: "Zelfde Place" })).total).toBe(0);
  });

  it("2. duplicaat domein wordt overgeslagen", async () => {
    expect((await listCompanies({ search: "Zelfde Domein" })).total).toBe(0);
  });

  it("3. duplicaat telefoonnummer wordt overgeslagen", async () => {
    expect((await listCompanies({ search: "Zelfde Telefoon" })).total).toBe(0);
  });

  it("4. bedrijf zonder website: score 0, hoge lead score, WEBSITE_ONLY", async () => {
    const [c] = (await listCompanies({ search: "Zonder Site" })).rows;
    expect(c.website_status).toBe("none");
    expect(c.website_quality_score).toBe(0);
    expect(c.lead_score).toBeGreaterThanOrEqual(70);
    expect(c.contact_classification).toBe("WEBSITE_ONLY");
    expect(c.status).toBe("NEW");
    expect(c.source).toBe("test");
    expect(c.lead_score_reasons?.[0]).toEqual({ points: 40, reason: "Geen website" });
  });

  it("5. kapotte website: broken, check-status unreachable", async () => {
    const [c] = (await listCompanies({ search: "Garage Kapot" })).rows;
    expect(c.website_status).toBe("broken");
    expect(c.website_check_status).toBe("unreachable");
    expect(c.website_check_reason).toMatch(/HTTP 500/);
  });

  it("6. goede website: SKIPPED - existing website, SAFE_TO_REVIEW, geen tracking-params", async () => {
    const { rows } = await listCompanies({ search: "Modern", includeSkipped: true });
    const c = rows[0];
    expect(c.website_status).toBe("professional");
    expect(c.status).toBe("SKIPPED");
    expect(c.status_reason).toBe("Skipped - existing website");
    expect(c.existing_website).toBe("http://good-site.test/");
    expect(c.email).toBe("info@good-site.nl");
    expect(c.email_source).toContain("/good");
    expect(c.legal_form).toBe("bv");
    expect(c.contact_classification).toBe("SAFE_TO_REVIEW");
    // Niet zichtbaar in de standaard leadlijst
    expect((await listCompanies({ search: "Modern" })).total).toBe(0);
  });

  it("7. slechte website met persoonlijk adres: outdated + NEEDS_REVIEW", async () => {
    const [c] = (await listCompanies({ search: "Retro" })).rows;
    expect(c.website_status).toBe("outdated");
    expect(c.website_quality_score).toBeLessThan(25);
    expect(c.email).toBe("jan.jansen@poor-site.nl");
    expect(c.contact_classification).toBe("NEEDS_REVIEW");
    expect(c.website_check).toBeTruthy();
    expect(c.last_checked_at).not.toBeNull();
  });

  it("10. opt-out blokkeert: DO_NOT_CONTACT en lead score 0", async () => {
    const [c] = (await listCompanies({ search: "Schilders Kleur" })).rows;
    expect(c.email).toBe("info@schilders-kleur.nl");
    expect(c.do_not_contact).toBe(true);
    expect(c.contact_classification).toBe("DO_NOT_CONTACT");
    expect(c.lead_score).toBe(0);
  });

  it("dashboard: snelfilters en sortering op lead score", async () => {
    const run = (await listCompanies({ runId, includeSkipped: true })).rows;
    expect(run).toHaveLength(5);
    const scores = run.map((r) => r.lead_score ?? -1);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect((await listCompanies({ runId, quick: "no_website" })).rows.map((r) => r.business_name)).toEqual(["Kapsalon Zonder Site"]);
    expect((await listCompanies({ runId, quick: "poor_website" })).total).toBe(3);
    expect((await listCompanies({ runId, quick: "NEEDS_REVIEW" })).rows[0].business_name).toBe("Kapsalon Retro");
    expect((await listCompanies({ runId, quick: "DO_NOT_CONTACT" })).rows[0].business_name).toBe("Schilders Kleur");
    expect((await listCompanies({ runId, quick: "SAFE_TO_REVIEW", includeSkipped: true })).total).toBe(1);
    expect((await listCompanies({ runId, quick: "no_email" })).total).toBe(2);
    expect((await listCompanies({ runId, quick: "score_60" })).total).toBeGreaterThanOrEqual(1);
  });

  it("dezelfde zoekactie opnieuw: niets dubbel geïmporteerd", async () => {
    const before = (await query(`select count(*)::int as n from companies`))[0].n;
    const run = await runDiscoveryToCompletion({ location: "Weesp, Nederland", radius_km: 30, category: null, max_results: 50 }, deps);
    expect(run.new_count).toBe(0);
    expect(run.duplicates).toBeGreaterThanOrEqual(8);
    expect((await query(`select count(*)::int as n from companies`))[0].n).toBe(before);
  });
});

describe("kostenbescherming en batch-checks", () => {
  it("weigert meer resultaten dan MAX_LEADS_PER_SEARCH", async () => {
    await expect(
      startDiscovery({ location: "Weesp, Nederland", radius_km: 30, category: null, max_results: 101 }, deps),
    ).rejects.toThrow(/Maximaal 100 resultaten/);
  });

  it("weigert een tweede zoekactie terwijl er één loopt", async () => {
    const extra = { ...deps, places: new TestPlaces({ kapper: [place("pZ1", "Kapper Extra Een", { websiteUri: "http://extra1.test/" })] }) };
    const run = await startDiscovery({ location: "Weesp, Nederland", radius_km: 30, category: "kapper", max_results: 10 }, extra);
    expect(run.status).toBe("processing");
    await expect(
      startDiscovery({ location: "Weesp, Nederland", radius_km: 30, category: "kapper", max_results: 10 }, extra),
    ).rejects.toThrow(/loopt al/);
    let p = run;
    while (p.status === "processing") p = await processNextBatch(p.id, deps);
    expect(p.new_count).toBe(1);
  });

  it("MAX_WEBSITE_CHECKS_PER_RUN: overige websites worden niet bezocht; later in batch te controleren", async () => {
    const s = await getSettings();
    await updateSettings({ ...s, places_cost_per_1000_usd: 35, max_website_checks_per_run: 1 });
    const limited = {
      ...deps,
      places: new TestPlaces({
        garage: [
          place("pL1", "Garage Limiet Een", { websiteUri: "http://extra2.test/" }),
          place("pL2", "Garage Limiet Twee", { websiteUri: "http://good-site.test/twee" }),
        ],
      }),
    };
    const run = await runDiscoveryToCompletion({ location: "Weesp, Nederland", radius_km: 30, category: "garage", max_results: 10 }, limited);
    expect(run.website_checks).toBe(1);
    expect(run.new_count).toBe(1); // tweede is domein-duplicaat van good-site.test → overgeslagen
    const [c] = (await listCompanies({ search: "Limiet Een" })).rows;
    expect(c.website_check_status).toBe("ok");

    // Een niet-gecontroleerde lead maken en via de batch-route controleren
    const manual = await createCompany(input({ business_name: "Handmatig Met Site", city: "Weesp", existing_website: "http://unchecked.test/" }));
    expect(manual.duplicate).toBe(false);
    await rescoreCompany(manual.company.id);
    expect((await getCompany(manual.company.id))!.website_status).toBe("unknown");
    const batch = await checkWebsitesBatch({ ids: [manual.company.id] }, deps);
    expect(batch.limit).toBe(1);
    expect(batch.checked).toBe(1);
    const after = (await getCompany(manual.company.id))!;
    expect(after.website_status).toBe("broken");
    expect(after.last_checked_at).not.toBeNull();
    await updateSettings({ ...s, places_cost_per_1000_usd: 35, max_website_checks_per_run: 100 });
  });
});

describe("herscoren van bestaande leads", () => {
  it("rechtsvorm aanpassen verandert de classificatie; website-check werkt bij", async () => {
    const { company } = await createCompany(
      input({ business_name: "Loodgieter Info", city: "Weesp", email: "info@loodgieter-info.nl", email_source: "https://loodgieter-info.nl" }),
    );
    let c = await rescoreCompany(company.id);
    expect(c.contact_classification).toBe("NEEDS_REVIEW"); // rechtsvorm onbekend
    await updateCompany(company.id, { legal_form: "bv" });
    c = await rescoreCompany(company.id);
    expect(c.contact_classification).toBe("SAFE_TO_REVIEW");
    expect(c.lead_score).toBeGreaterThan(0);

    // Bedrijf krijgt later een goede site → SKIPPED - existing website
    await updateCompany(company.id, { existing_website: "http://good-site.test/" });
    c = await checkCompanyWebsite(company.id, deps);
    expect(c.website_status).toBe("professional");
    expect(c.status).toBe("SKIPPED");
    expect(c.email).toBe("info@loodgieter-info.nl"); // bestaand adres blijft behouden
  });

  it("opt-out na import zet DO_NOT_CONTACT en score 0", async () => {
    const [c] = (await listCompanies({ search: "Retro" })).rows;
    await addOptOut({ email: c.email!, source: "unsubscribe_link" });
    const after = (await getCompany(c.id))!;
    expect(after.contact_classification).toBe("DO_NOT_CONTACT");
    expect(after.lead_score).toBe(0);
    const rescored = await rescoreCompany(c.id);
    expect(rescored.contact_classification).toBe("DO_NOT_CONTACT");
  });
});
