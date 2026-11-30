import { describe, expect, it } from "vitest";
import { checkPassword, createSessionToken, safeEqual, verifySessionToken } from "@/lib/auth";
import { formatEuro } from "@/lib/format";
import { dedupeKey, domainOf, slugify } from "@/lib/slug";
import { canManuallyTransition } from "@/lib/statuses";
import { companyInputSchema, optOutSchema, settingsSchema } from "@/lib/validation";

describe("slug & dedupe", () => {
  it("maakt nette slugs", () => {
    expect(slugify("Kapsalon Één & Co!")).toBe("kapsalon-een-en-co");
    expect(slugify("  ---  ")).toBe("");
  });
  it("herkent hetzelfde bedrijf ondanks schrijfwijze", () => {
    expect(dedupeKey("Garage Jansen B.V.", "3511 AB", null)).toBe(dedupeKey("garage jansen bv", "3511ab", "Utrecht"));
    expect(dedupeKey("Garage Jansen", null, "Utrecht")).not.toBe(dedupeKey("Garage Jansen", null, "Zeist"));
  });
  it("haalt domein uit e-mail en URL", () => {
    expect(domainOf("Info@Bedrijf.nl")).toBe("bedrijf.nl");
    expect(domainOf("https://www.bedrijf.nl/contact")).toBe("bedrijf.nl");
  });
});

describe("statusregels", () => {
  it("blokkeert system-only statussen", () => {
    expect(canManuallyTransition("EMAIL_READY", "EMAIL_SENT", { doNotContact: false }).ok).toBe(false);
    expect(canManuallyTransition("NEW", "WEBSITE_GENERATING", { doNotContact: false }).ok).toBe(false);
  });
  it("staat gewone handmatige wijzigingen toe", () => {
    expect(canManuallyTransition("REPLIED", "SOLD", { doNotContact: false }).ok).toBe(true);
    expect(canManuallyTransition("NEW", "NEEDS_REVIEW", { doNotContact: false }).ok).toBe(true);
  });
  it("blokkeert outreach-statussen na opt-out", () => {
    expect(canManuallyTransition("NEW", "QUALIFIED", { doNotContact: true }).ok).toBe(false);
    expect(canManuallyTransition("NEW", "REJECTED", { doNotContact: true }).ok).toBe(true);
  });
});

describe("validatie", () => {
  it("eist een publieke bron bij een e-mailadres", () => {
    const r = companyInputSchema.safeParse({ business_name: "Test BV", email: "info@test.nl" });
    expect(r.success).toBe(false);
    const ok = companyInputSchema.safeParse({
      business_name: "Test BV",
      email: "INFO@test.nl",
      email_source: "test.nl/contact",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.email).toBe("info@test.nl");
      expect(ok.data.email_source).toBe("https://test.nl/contact");
    }
  });
  it("zet lege strings om naar null", () => {
    const r = companyInputSchema.parse({ business_name: "Test", city: "", rating: "" });
    expect(r.city).toBeNull();
    expect(r.rating).toBeNull();
  });
  it("valideert settings", () => {
    const base = {
      location: "Utrecht", latitude: "", longitude: "", search_radius_km: "30", categories: ["kapper"],
      price_cents: 20000, maintenance_offer_enabled: false, maintenance_price_cents: null,
      maintenance_interval: "month", email_sender_name: "", email_sender_address: "", email_reply_to: "",
      sender_company_name: "", sender_phone: "", sender_kvk_number: "", sender_address: "",
      daily_limit: "10", preview_base_url: "",
      max_leads_per_search: 100, max_website_checks_per_run: 100, places_cost_per_1000_usd: "35",
    };
    expect(settingsSchema.parse(base).search_radius_km).toBe(30);
    expect(settingsSchema.safeParse({ ...base, daily_limit: -1 }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...base, email_sender_address: "geen-email" }).success).toBe(false);
  });
  it("opt-out vereist e-mail of domein", () => {
    expect(optOutSchema.safeParse({}).success).toBe(false);
    expect(optOutSchema.parse({ domain: "WWW.Bedrijf.NL" }).domain).toBe("bedrijf.nl");
  });
});

describe("auth", () => {
  it("ondertekent en verifieert sessies", async () => {
    const token = await createSessionToken();
    expect(await verifySessionToken(token)).toBe(true);
    expect(await verifySessionToken(token.replace(/.$/, (c) => (c === "a" ? "b" : "a")))).toBe(false);
    expect(await verifySessionToken("123.abc")).toBe(false);
    expect(await verifySessionToken(undefined)).toBe(false);
  });
  it("verlopen sessies zijn ongeldig", async () => {
    const token = await createSessionToken(Date.now() - 8 * 24 * 3600 * 1000);
    expect(await verifySessionToken(token)).toBe(false);
  });
  it("controleert wachtwoord", () => {
    expect(checkPassword("test-password")).toBe(true);
    expect(checkPassword("fout")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("format", () => {
  it("formatteert euro's", () => {
    expect(formatEuro(20000).replace(/\s/g, " ")).toBe("€ 200");
    expect(formatEuro(2_000_000).replace(/\s/g, " ")).toBe("€ 20.000");
  });
});
