import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as previewGET } from "@/app/demo/[slug]/route";
import { approveCompany, createCompany, getCompany, updateCompany } from "@/database/repositories/companies";
import { addOptOut } from "@/database/repositories/optOuts";
import { getSettings, updateSettings } from "@/database/repositories/settings";
import { getDashboardStats } from "@/database/repositories/stats";
import { getActiveWebsite } from "@/database/repositories/websites";
import { closePool, query } from "@/lib/db";
import { playwrightBrowserQa } from "@/lib/services/website-generator/browser-qa";
import {
  AnthropicContentGenerator,
  DemoContentGenerator,
  GenerationError,
  SYSTEM_PROMPT,
  type ContentGenerator,
  type GenerationInput,
  type GenerationResult,
} from "@/lib/services/website-generator/content-generator";
import { SiteContentSchema, type SiteContent } from "@/lib/services/website-generator/content-schema";
import { profileFor } from "@/lib/services/website-generator/profiles";
import { runStaticQa, checkContentClaims } from "@/lib/services/website-generator/qa";
import { renderSite, type SiteFacts } from "@/lib/services/website-generator/render";
import {
  MAX_REPAIR_ATTEMPTS,
  buildFacts,
  exportWebsiteHtml,
  generateWebsite,
} from "@/lib/services/website-generator/website-generator.service";
import { companyInputSchema } from "@/lib/validation";
import { resetDatabase } from "./helpers";

const FACTS: SiteFacts = {
  businessName: "Garage Vecht",
  category: "garage",
  address: "Slijkstraat 12",
  postalCode: "1381 BC",
  city: "Weesp",
  phone: "0294 412345",
  phoneE164: "+31294412345",
  email: "info@garagevecht.nl",
  openingHours: [
    { day: "maandag", hours: "08:00–17:30" },
    { day: "zaterdag", hours: "09:00–13:00" },
  ],
  rating: 4.6,
  reviewCount: 87,
  mapsUrl: "https://maps.google.com/?cid=123",
  kvkNumber: null,
  socialLinks: {},
};

async function goodContent(seed = "x"): Promise<SiteContent> {
  const r = await new DemoContentGenerator().generate({
    facts: { businessName: FACTS.businessName, category: "garage", city: "Weesp", description: null, existingSiteTitle: null, existingSiteDescription: null, rating: 4.6, reviewCount: 87, hasPhone: true, hasEmail: true, hasOpeningHours: true },
    profile: profileFor("garage"),
    variantSeed: seed,
  });
  return r.content;
}

const render = (c: SiteContent, f = FACTS) =>
  renderSite(c, f, profileFor(f.category), { previewBanner: { senderName: "Webbureau Test" }, canonicalUrl: "https://demo.test/garage-vecht", noindex: true });

// ---------------------------------------------------------------------------
describe("renderer", () => {
  it("toont feiten exact uit de database en escapet AI-tekst", async () => {
    const c = await goodContent();
    c.hero.subheadline = `<script>alert("x")</script> Welkom & meer`;
    const html = render(c);
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; Welkom &amp; meer");
    expect(html).toContain('href="tel:+31294412345"');
    expect(html).toContain("0294 412345");
    expect(html).toContain('href="mailto:info@garagevecht.nl"');
    expect(html).toContain("08:00–17:30");
    expect(html).toContain("4,6");
    expect(html).toContain("87 reviews");
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain("Voorbeeldwebsite");
    expect(html).toContain('<a href="#services">Diensten</a>');
    expect((html.match(/href="tel:/g) ?? []).length).toBeGreaterThan(0);
    expect(html).toMatch(/mobile-cta">\s*<a class="btn btn-ghost" href="https:\/\/maps/); // geen dubbele belknop
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+stylesheet|<iframe|<img/);
    const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]);
    expect(ld).toMatchObject({ "@type": "AutoRepair", name: "Garage Vecht", telephone: "+31294412345" });
  });

  it("laat secties zonder echte data weg (geen verzonnen openingstijden/reviews)", async () => {
    const html = render(await goodContent(), { ...FACTS, openingHours: [], rating: null, reviewCount: null, email: null });
    expect(html).not.toContain('id="hours"');
    expect(html).not.toContain('href="#hours"');
    expect(html).not.toContain('id="reviews"');
    expect(html).not.toContain("mailto:");
  });

  it("bekende openingstijden worden altijd getoond, ook als het branche-profiel ze niet standaard heeft", async () => {
    const schilder = profileFor("schilder");
    expect(schilder.sections).not.toContain("hours");
    const html = renderSite(await goodContent(), { ...FACTS, category: "schilder" }, schilder, { previewBanner: null, canonicalUrl: null, noindex: false });
    expect(html).toContain('id="hours"');
    const c = await goodContent();
    const { checks } = await runStaticQa({ html, content: c, facts: { ...FACTS, category: "schilder" }, previewUrl: "https://demo.test/x", production: true });
    expect(checks.filter((x) => !x.passed).map((x) => x.id)).toEqual([]);
  });

  it("verschillende branches → verschillende opbouw en stijl", async () => {
    const kapper = profileFor("kapper");
    const garage = profileFor("garage");
    expect(kapper.key).not.toBe(garage.key);
    expect(kapper.sections).not.toEqual(garage.sections);
    expect(profileFor("restaurant").ctaKind).toBe("reserveren");
    expect(profileFor("onbekend iets").key).toBe("default");
    const a = await goodContent("a");
    const variants = new Set<string>();
    for (const seed of ["a", "b", "c", "d", "e", "f"]) {
      const c = await goodContent(seed);
      variants.add(`${c.style.layout}/${c.style.palette}/${c.style.fontPair}`);
    }
    expect(variants.size).toBeGreaterThan(1);
    expect(SiteContentSchema.safeParse(a).success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe("kwaliteitscontrole", () => {
  it("goede website slaagt voor alle statische checks", async () => {
    const c = await goodContent();
    const { checks, websiteScore } = await runStaticQa({ html: render(c), content: c, facts: FACTS, previewUrl: "https://demo.test/garage-vecht", production: true });
    const failed = checks.filter((x) => !x.passed);
    expect(failed).toEqual([]);
    expect(websiteScore).toBeGreaterThanOrEqual(80);
  });

  it("detecteert verzonnen claims en placeholders (repareerbaar)", async () => {
    const c = await goodContent();
    c.about.paragraphs = ["Al 25 jaar uw BOVAG-erkende garage, de beste van Weesp met 100% garantie."];
    c.services.items[0].description = "Bel [telefoonnummer] voor een afspraak, lorem ipsum.";
    c.usps.items[0].text = "Meer dan 500 tevreden klanten sinds 1998.";
    const checks = checkContentClaims(c, FACTS);
    const claims = checks.find((x) => x.id === "no_invented_claims")!;
    expect(claims.passed).toBe(false);
    expect(claims.repairable).toBe(true);
    for (const word of ["jaren ervaring", "keurmerk", "superlatief", "garantie", "percentage", "aantal klanten", "jaartal"]) {
      expect(claims.detail).toContain(word);
    }
    expect(checks.find((x) => x.id === "no_placeholders")!.passed).toBe(false);
  });

  it("bedrijfsnaam met haken of cijfers is geen placeholder/claim", async () => {
    const facts = { ...FACTS, businessName: "[DEMO] Garage 2000" };
    const c = await goodContent();
    c.hero.subheadline = "Welkom bij [DEMO] Garage 2000, uw garage in Weesp.";
    const checks = checkContentClaims(c, facts);
    expect(checks.every((x) => x.passed)).toBe(true);
    c.about.paragraphs = ["Neem contact op met [naam] voor meer informatie over ons aanbod."];
    expect(checkContentClaims(c, facts).find((x) => x.id === "no_placeholders")!.passed).toBe(false);
  });

  it("detecteert telefoonnummer/e-mail in AI-tekst, kapotte ankers en verkeerde feiten", async () => {
    const c = await goodContent();
    c.closing.text = "Bel ons op 020 1234567 of mail naar info@anders.nl";
    const html = render(c).replace('href="#services"', 'href="#bestaat-niet"').replace(/0294 412345/g, "0294 999999");
    const { checks } = await runStaticQa({ html, content: c, facts: FACTS, previewUrl: "http://localhost/demo/x", production: false });
    const byId = Object.fromEntries(checks.map((x) => [x.id, x]));
    expect(byId.no_invented_claims.passed).toBe(false);
    expect(byId.no_invented_claims.detail).toMatch(/telefoonnummer in tekst/);
    expect(byId.no_invented_claims.detail).toMatch(/e-mailadres in tekst/);
    expect(byId.links.passed).toBe(false);
    expect(byId.links.detail).toContain("#bestaat-niet");
    expect(byId.phone.passed).toBe(false);
    expect(byId.https.severity).toBe("warning"); // lokaal geen HTTPS: waarschuwing, geen blokkade
  });

  it("browsercontrole: geen console errors, geen horizontaal scrollen op mobiel/desktop", async () => {
    const r = await playwrightBrowserQa(render(await goodContent()));
    expect(r.ran).toBe(true);
    expect(r.consoleErrors).toEqual([]);
    expect(r.failedRequests).toEqual([]);
    expect(r.mobileOverflow).toBe(false);
    expect(r.desktopOverflow).toBe(false);
    expect(r.hiddenContent).toEqual([]);
  }, 60_000);

  it("lange e-mailadressen en namen veroorzaken geen horizontaal scrollen op mobiel", async () => {
    const facts = { ...FACTS, businessName: "Kapsalon Vakmanschapsonderscheidingsuitreiking", email: "jan.voorbeeldmetheelveelletters@heel-lang-domein-voorbeeld-kapsalon.nl" };
    const r = await playwrightBrowserQa(render(await goodContent(), facts));
    expect(r.mobileOverflow).toBe(false);
  }, 60_000);

  it("browsercontrole keurt onzichtbare hoofdtekst af", async () => {
    const html = render(await goodContent()).replace("</style>", "h1{opacity:0}</style>");
    const r = await playwrightBrowserQa(html);
    expect(r.hiddenContent).toEqual(expect.arrayContaining(["mobiel: h1", "desktop: h1"]));
    const { browserChecks } = await import("@/lib/services/website-generator/browser-qa");
    expect(browserChecks(r).find((c) => c.id === "content_visible")?.passed).toBe(false);
  }, 60_000);
});

// ---------------------------------------------------------------------------
describe("Anthropic-generator (nagebootste API, geen kosten)", () => {
  const input = (): GenerationInput => ({
    facts: { businessName: "Kapsalon Vecht", category: "kapper", city: "Weesp", description: "Kapsalon voor dames en heren.", existingSiteTitle: null, existingSiteDescription: null, rating: 4.8, reviewCount: 142, hasPhone: true, hasEmail: false, hasOpeningHours: true },
    profile: profileFor("kapper"),
    variantSeed: "seed",
    feedback: ["Verwijder: jaartal in about.paragraphs[0]"],
  });

  function fakeFetch(status: number, body: unknown, seen: { url?: string; init?: RequestInit }[]) {
    return (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), init });
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "request-id": "req_test" } });
    }) as typeof fetch;
  }

  it("stuurt model, schema, fallback en alleen echte feiten; parset het resultaat", async () => {
    const content = await goodContent();
    const seen: { url?: string; init?: RequestInit }[] = [];
    const gen = new AnthropicContentGenerator({
      model: "claude-opus-5-5",
      apiKey: "sk-test",
      maxRetries: 0,
      fetch: fakeFetch(200, {
        id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5",
        content: [{ type: "text", text: JSON.stringify(content) }],
        stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1200, output_tokens: 800 },
      }, seen),
    });
    const r = await gen.generate(input());
    expect(r.content.hero.headline).toBe(content.hero.headline);
    expect(r.inputTokens).toBe(1200);
    expect(r.generator).toBe("anthropic");

    const body = JSON.parse(String(seen[0].init!.body));
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.fallbacks).toBe("default");
    expect(body.output_config.effort).toBe("medium");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.system).toBe(SYSTEM_PROMPT);
    expect(body.messages[0].content).toContain("Kapsalon Vecht");
    expect(body.messages[0].content).toContain("AFGEKEURD");
    expect(body).not.toHaveProperty("thinking");
    const headers = new Headers(seen[0].init!.headers as HeadersInit);
    expect(headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(`${headers.get("x-api-key") ?? ""} ${headers.get("authorization") ?? ""}`).toContain("sk-test");
    expect(seen[0].url).not.toContain("sk-test");
  });

  it("weigering → niet-herhaalbare fout; ongeldige key → niet-herhaalbare fout; 529 → herhaalbaar", async () => {
    const refusal = new AnthropicContentGenerator({
      model: "claude-opus-5-5", apiKey: "k", maxRetries: 0,
      fetch: fakeFetch(200, { id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: "refusal", stop_sequence: null, stop_details: { type: "refusal", category: null, explanation: null }, usage: { input_tokens: 1, output_tokens: 0 } }, []),
    });
    await expect(refusal.generate(input())).rejects.toMatchObject({ retryable: false });

    const auth = new AnthropicContentGenerator({ model: "claude-opus-5-5", apiKey: "k", maxRetries: 0, fetch: fakeFetch(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, []) });
    const err = await auth.generate(input()).catch((e) => e);
    expect(err).toBeInstanceOf(GenerationError);
    expect(err.retryable).toBe(false);
    expect(err.message).toMatch(/ANTHROPIC_API_KEY/);

    const overloaded = new AnthropicContentGenerator({ model: "claude-opus-5-5", apiKey: "k", maxRetries: 0, fetch: fakeFetch(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, []) });
    await expect(overloaded.generate(input())).rejects.toMatchObject({ retryable: true });
  });

  it("zonder API-key: duidelijke configuratiefout", () => {
    const old = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    expect(() => new AnthropicContentGenerator({ model: "claude-opus-5-5" })).toThrow(/ANTHROPIC_API_KEY/);
    if (old) process.env.ANTHROPIC_API_KEY = old;
  });
});

// ---------------------------------------------------------------------------
/** Test-generator: geeft per aanroep het volgende resultaat uit een lijst. */
class ScriptedGenerator implements ContentGenerator {
  readonly kind = "test" as const;
  calls: GenerationInput[] = [];
  constructor(private script: (SiteContent | Error)[]) {}
  async generate(input: GenerationInput): Promise<GenerationResult> {
    this.calls.push(input);
    const next = this.script[Math.min(this.calls.length - 1, this.script.length - 1)];
    if (next instanceof Error) throw next;
    return { content: structuredClone(next), model: "test-model", generator: "test", inputTokens: 10, outputTokens: 20 };
  }
}

const input = (o: Record<string, unknown>) => companyInputSchema.parse({ source: "test", ...o });

async function approvedCompany(name: string, extra: Record<string, unknown> = {}) {
  const { company } = await createCompany(
    input({
      business_name: name,
      category: "garage",
      city: "Weesp",
      address: "Teststraat 1",
      postal_code: "1381 AA",
      phone: `0294 ${String(100000 + Math.floor(Math.random() * 899999))}`,
      opening_hours: { maandag: "08:00–17:30" },
      rating: 4.5,
      review_count: 30,
      ...extra,
    }),
  );
  await approveCompany(company.id);
  return company;
}

describe("generatie, reparatie en publicatie (database)", () => {
  let bad: SiteContent;
  let good: SiteContent;

  beforeAll(async () => {
    await resetDatabase();
    good = await goodContent();
    bad = structuredClone(good);
    bad.about.paragraphs = ["Al 30 jaar de beste garage van de regio, BOVAG-erkend."];
  });
  afterAll(closePool);

  it("goedgekeurde lead → website gepubliceerd, preview publiek bereikbaar, status WEBSITE_READY", async () => {
    const c = await approvedCompany("Garage Publiek");
    const gen = new ScriptedGenerator([good]);
    const r = await generateWebsite(c.id, { generator: gen, browserQa: null });
    expect(r.published).toBe(true);
    expect(r.qa.passed).toBe(true);
    expect(r.website.status).toBe("published");
    expect(r.website.preview_url).toMatch(/\/demo\/garage-publiek-[0-9a-f]{6}$/);
    expect(gen.calls[0].facts.businessName).toBe("Garage Publiek");
    expect((await getCompany(c.id))!.status).toBe("WEBSITE_READY");

    const slug = r.website.slug;
    const res = await previewGET(new Request(`http://x/demo/${slug}`), { params: Promise.resolve({ slug }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toContain("script-src 'none'");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    const html = await res.text();
    expect(html).toContain("Garage Publiek");

    const missing = await previewGET(new Request("http://x/demo/bestaat-niet"), { params: Promise.resolve({ slug: "bestaat-niet" }) });
    expect(missing.status).toBe(404);

    const stats = await getDashboardStats();
    expect(stats.websites_generated).toBe(1);
  });

  it("export: zelfstandig HTML-bestand zonder voorbeeldbalk en zonder noindex", async () => {
    const [w] = await query<{ id: string }>(`select id from websites where status = 'published' limit 1`);
    const { html, filename } = await exportWebsiteHtml(w.id);
    expect(filename).toMatch(/\.html$/);
    expect(html).not.toContain("Voorbeeldwebsite");
    expect(html).not.toContain("noindex");
  });

  it("QA faalt eerst → automatisch gerepareerd met feedback → gepubliceerd", async () => {
    const c = await approvedCompany("Garage Reparatie");
    const gen = new ScriptedGenerator([bad, good]);
    const r = await generateWebsite(c.id, { generator: gen, browserQa: null });
    expect(r.published).toBe(true);
    expect(r.website.repair_attempts).toBe(1);
    expect(gen.calls).toHaveLength(2);
    expect(gen.calls[1].feedback?.join(" ")).toMatch(/keurmerk|jaren ervaring|superlatief/);
  });

  it("blijft falen → max. 3 reparaties → NEEDS_REVIEW, niets gepubliceerd", async () => {
    const c = await approvedCompany("Garage Blijft Fout");
    const gen = new ScriptedGenerator([bad]);
    const r = await generateWebsite(c.id, { generator: gen, browserQa: null });
    expect(r.published).toBe(false);
    expect(gen.calls).toHaveLength(1 + MAX_REPAIR_ATTEMPTS);
    expect(r.website.status).toBe("needs_review");
    expect(r.website.repair_attempts).toBe(3);
    expect(r.website.preview_url).toBeNull();
    const company = (await getCompany(c.id))!;
    expect(company.status).toBe("NEEDS_REVIEW");
    expect(company.status_reason).toMatch(/na 3 reparatiepogingen/);
    const res = await previewGET(new Request("http://x"), { params: Promise.resolve({ slug: r.website.slug }) });
    expect(res.status).toBe(404);
    const events = await query(`select * from generation_events where company_id = $1`, [c.id]);
    expect(events).toHaveLength(4);
  });

  it("weigering van het model → meteen NEEDS_REVIEW (geen zinloze herhaling)", async () => {
    const c = await approvedCompany("Garage Weigering");
    const gen = new ScriptedGenerator([new GenerationError("Het model weigerde", false)]);
    const r = await generateWebsite(c.id, { generator: gen, browserQa: null });
    expect(r.published).toBe(false);
    expect(gen.calls).toHaveLength(1);
    expect((await getCompany(c.id))!.status_reason).toMatch(/weigerde/);
  });

  it("tijdelijke API-fout → nieuwe poging → gepubliceerd", async () => {
    const c = await approvedCompany("Garage Tijdelijk");
    const gen = new ScriptedGenerator([new GenerationError("overloaded", true), good]);
    const r = await generateWebsite(c.id, { generator: gen, browserQa: null });
    expect(r.published).toBe(true);
    expect(gen.calls).toHaveLength(2);
  });

  it("mislukte nieuwe versie haalt de gepubliceerde preview NIET offline", async () => {
    const c = await approvedCompany("Garage Blijft Online");
    const first = await generateWebsite(c.id, { generator: new ScriptedGenerator([good]), browserQa: null });
    await query(`update companies set status = 'WEBSITE_READY' where id = $1`, [c.id]);
    const second = await generateWebsite(c.id, { generator: new ScriptedGenerator([bad]), browserQa: null });
    expect(second.published).toBe(false);
    const w = (await getActiveWebsite(c.id))!;
    expect(w.status).toBe("published");
    expect(w.slug).toBe(first.website.slug);
    expect(w.preview_url).toBe(first.website.preview_url);
    expect(w.error).toMatch(/Nieuwe versie afgekeurd/);
    const res = await previewGET(new Request("http://x"), { params: Promise.resolve({ slug: w.slug }) });
    expect(res.status).toBe(200);
  });

  it("opnieuw genereren houdt dezelfde preview-link en telt revisies", async () => {
    const c = await approvedCompany("Garage Revisie");
    const a = await generateWebsite(c.id, { generator: new ScriptedGenerator([good]), browserQa: null });
    const b = await generateWebsite(c.id, { generator: new ScriptedGenerator([good]), browserQa: null });
    expect(b.website.slug).toBe(a.website.slug);
    expect(b.website.revision_count).toBe(1);
    const count = await query(`select count(*)::int as n from websites where company_id = $1`, [c.id]);
    expect(count[0].n).toBe(1);
  });

  it("voorwaarden: niet goedgekeurd, opt-out, professionele site, lopende generatie, daglimiet", async () => {
    const { company: notApproved } = await createCompany(input({ business_name: "Garage Niet Goedgekeurd", city: "Weesp" }));
    await expect(generateWebsite(notApproved.id, { generator: new ScriptedGenerator([good]), browserQa: null })).rejects.toThrow(/Approve/);

    const opt = await approvedCompany("Garage Afgemeld", { email: "info@garage-afgemeld.nl", email_source: "https://garage-afgemeld.nl" });
    await addOptOut({ email: "info@garage-afgemeld.nl", source: "manual" });
    await expect(generateWebsite(opt.id, { generator: new ScriptedGenerator([good]), browserQa: null })).rejects.toThrow(/afmeldlijst/);

    const pro = await approvedCompany("Garage Pro Site");
    await updateCompany(pro.id, { website_status: "professional" });
    await expect(generateWebsite(pro.id, { generator: new ScriptedGenerator([good]), browserQa: null })).rejects.toThrow(/professionele/);

    const busy = await approvedCompany("Garage Bezig");
    await query(`update companies set status = 'WEBSITE_GENERATING' where id = $1`, [busy.id]);
    await expect(generateWebsite(busy.id, { generator: new ScriptedGenerator([good]), browserQa: null })).rejects.toThrow(/al een website/);

    const s = await getSettings();
    const used = (await query<{ n: number }>(`select count(*)::int as n from generation_events`))[0].n;
    await updateSettings({ ...s, places_cost_per_1000_usd: 35, max_generations_per_day: used });
    const limited = await approvedCompany("Garage Limiet");
    await expect(generateWebsite(limited.id, { generator: new ScriptedGenerator([good]), browserQa: null })).rejects.toThrow(/Daglimiet/);
    await updateSettings({ ...s, places_cost_per_1000_usd: 35, max_generations_per_day: 20 });
  });

  it("met browser-QA (Playwright): gepubliceerd en geen console errors", async () => {
    const c = await approvedCompany("Garage Browser");
    const r = await generateWebsite(c.id, { generator: new ScriptedGenerator([good]), browserQa: playwrightBrowserQa });
    expect(r.published).toBe(true);
    expect(r.qa.browser?.ran).toBe(true);
    expect(r.qa.checks.find((x) => x.id === "console_errors")?.passed).toBe(true);
    expect(r.qa.checks.find((x) => x.id === "mobile_layout")?.passed).toBe(true);
    expect(buildFacts((await getCompany(c.id))!).phoneE164).toMatch(/^\+31294/);
  }, 60_000);
});
