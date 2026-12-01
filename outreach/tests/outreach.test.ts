import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as unsubscribePOST } from "@/app/api/unsubscribe/[token]/route";
import { approveCompany, createCompany, getCompany, updateCompany } from "@/database/repositories/companies";
import { addOptOut, isOptedOut } from "@/database/repositories/optOuts";
import { getOutreach } from "@/database/repositories/outreach";
import { getSettings, updateSettings } from "@/database/repositories/settings";
import { getDashboardStats } from "@/database/repositories/stats";
import type { Settings } from "@/database/types";
import { closePool, query } from "@/lib/db";
import { composeDraft, renderEmail, situationSentence } from "@/lib/services/email/compose";
import {
  cancelDraft,
  createDraft,
  getReadiness,
  reactivateCompany,
  sendOutreach,
  unsubscribeByToken,
  updateDraft,
} from "@/lib/services/email/outreach.service";
import { EmailSendError, ResendProvider, type EmailMessage, type EmailProvider } from "@/lib/services/email/providers";
import { rescoreCompany } from "@/lib/services/lead-finder/lead-finder.service";
import { DemoContentGenerator, type ContentGenerator } from "@/lib/services/website-generator/content-generator";
import { profileFor } from "@/lib/services/website-generator/profiles";
import { generateWebsite } from "@/lib/services/website-generator/website-generator.service";
import { CLAIM_PATTERNS } from "@/lib/services/website-generator/qa";
import { companyInputSchema } from "@/lib/validation";
import { resetDatabase } from "./helpers";

class TestProvider implements EmailProvider {
  readonly name = "test" as const;
  sent: EmailMessage[] = [];
  failWith: EmailSendError | null = null;
  delayMs = 0;
  async send(msg: EmailMessage) {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.failWith) throw this.failWith;
    this.sent.push(msg);
    return { id: `msg_${this.sent.length}` };
  }
}

const demoGen: ContentGenerator = {
  kind: "test",
  async generate(input) {
    const r = await new DemoContentGenerator().generate(input);
    return { ...r, generator: "test" };
  },
};

let n = 0;
async function leadWithWebsite(o: Record<string, unknown> = {}) {
  n++;
  const slug = `kapsalon-${n}`;
  const { company } = await createCompany(
    companyInputSchema.parse({
      source: "google_places",
      business_name: `Kapsalon Test ${n} B.V.`,
      category: "kapper",
      city: "Weesp",
      address: `Teststraat ${n}`,
      postal_code: "1381 AA",
      phone: `0294 ${String(200000 + n)}`,
      email: `info@${slug}.nl`,
      email_source: `https://${slug}.nl/contact`,
      existing_website: `https://${slug}.nl`,
      website_status: "outdated",
      opening_hours: { maandag: "09:00–17:30" },
      rating: 4.7,
      review_count: 64,
      legal_form: "bv",
      ...o,
    }),
  );
  await query(
    `update companies set website_check = $2 where id = $1`,
    [company.id, JSON.stringify({ checks: [{ id: "viewport", passed: false }, { id: "cta", passed: false }, { id: "https", passed: true }] })],
  );
  await rescoreCompany(company.id);
  await approveCompany(company.id);
  const r = await generateWebsite(company.id, { generator: demoGen, browserQa: null });
  expect(r.published).toBe(true);
  return (await getCompany(company.id))!;
}

let settings: Settings;

beforeAll(async () => {
  await resetDatabase();
  const s = await getSettings();
  settings = await updateSettings({
    ...s,
    places_cost_per_1000_usd: 35,
    email_sender_name: "Daniël",
    email_sender_address: "daniel@mijnwebbureau.nl",
    email_reply_to: "daniel@mijnwebbureau.nl",
    sender_company_name: "Mijn Webbureau",
    sender_phone: "06 12345678",
    sender_kvk_number: "12345678",
    sender_address: "Hoofdstraat 1, 1381 AA Weesp",
    daily_limit: 10,
  });
});
afterAll(closePool);

// ---------------------------------------------------------------------------
describe("e-mail opstellen", () => {
  it("persoonlijke mail met situatie, voorbeeldlink, prijs, onderdelen en ondertekening", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    const w = (await query<{ preview_url: string }>(`select preview_url from websites where company_id = $1`, [c.id]))[0];
    expect(o.subject).toBe(`Ik heb alvast een nieuwe website voor ${c.business_name} gemaakt`);
    expect(o.body).toContain(`Beste ${c.business_name},`);
    expect(o.body).toContain("Google Maps");
    expect(o.body).toMatch(/niet goed werkt op een mobiele telefoon en geen duidelijke knop heeft om contact op te nemen/);
    expect(o.body).toContain(w.preview_url);
    expect(o.body).toContain("De volledige website kan voor €200 worden overgenomen.");
    expect(o.body).toContain("eenmalig");
    expect(o.body).toMatch(/hosting/i); // geen verborgen kosten: hosting wordt eerlijk genoemd
    expect(o.body).toContain("4,7 sterren");
    expect(o.body).toContain("Geen");
    expect(o.body).toMatch(/Daniël\nMijn Webbureau\ndaniel@mijnwebbureau\.nl\n06 12345678$/);
    expect(o.body).not.toMatch(/Beste ondernemer|\[|\{\{/);
    // Geen verzonnen claims in de mailtekst (zelfde regels als voor websites; prijs, link en telefoon uitgezonderd)
    const prose = o.body.replace(w.preview_url, "").replace(/€200|06 12345678|daniel@mijnwebbureau\.nl/g, "").replace(c.business_name, "");
    for (const p of CLAIM_PATTERNS.filter((x) => !["price", "phone_in_text", "email_in_text"].includes(x.id))) {
      expect(p.re.test(prose), `${p.label}: ${prose}`).toBe(false);
    }
    expect((await getCompany(c.id))!.status).toBe("EMAIL_READY");
  });

  it("situatiezinnen volgen de echte website-check", () => {
    const base = { website_status: "none", social_links: {}, existing_website: null, website_check: null } as never;
    expect(situationSentence(base)).toBe("zag dat jullie nog geen eigen website hebben");
    expect(situationSentence({ ...(base as object), website_status: "social_only", existing_website: "https://instagram.com/x" } as never)).toContain("Instagram");
    expect(situationSentence({ ...(base as object), website_status: "broken" } as never)).toContain("niet goed bereikbaar");
  });

  it("onderhoud/hosting als aparte optie met eigen prijs", async () => {
    const c = await leadWithWebsite();
    const d = composeDraft({ company: c, content: null, settings: { ...settings, maintenance_offer_enabled: true, maintenance_price_cents: 1500, maintenance_interval: "month" }, previewUrl: "https://x/demo/a" });
    expect(d.body).toContain("€15 per maand; dat is niet verplicht");
  });

  it("opnieuw opstellen werkt hetzelfde concept bij; bewerken valideert", async () => {
    const c = await leadWithWebsite();
    const a = await createDraft(c.id);
    const b = await createDraft(c.id);
    expect(b.id).toBe(a.id);
    await expect(updateDraft(a.id, { subject: "Hoi", body: "Zonder link ".repeat(10) })).rejects.toThrow(/voorbeeldlink/);
    await expect(updateDraft(a.id, { subject: "Hoi", body: `${a.body}\n[naam]` })).rejects.toThrow(/placeholder/);
    const edited = await updateDraft(a.id, { subject: "Een website voor jullie", body: a.body.replace("Groet,", "Hartelijke groet,") });
    expect(edited.subject).toBe("Een website voor jullie");
  });

  it("geen concept zonder gepubliceerde website of zonder e-mailadres", async () => {
    const { company } = await createCompany(companyInputSchema.parse({ source: "test", business_name: "Zonder Site BV", city: "Weesp" }));
    await expect(createDraft(company.id)).rejects.toThrow(/website/);
    const noMail = await leadWithWebsite({ email: null, email_source: null });
    await expect(createDraft(noMail.id)).rejects.toThrow(/e-mailadres/);
  });

  it("HTML-versie: escaping en klikbare links", () => {
    const { html, text } = renderEmail("Hoi <b>x</b> & co\n\nhttps://demo.test/a", "--\nAfmelden: https://app.test/u/abc");
    expect(html).toContain("Hoi &lt;b&gt;x&lt;/b&gt; &amp; co");
    expect(html).toContain('<a href="https://demo.test/a">');
    expect(html).toContain('<a href="https://app.test/u/abc">');
    expect(text.endsWith("Afmelden: https://app.test/u/abc")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe("Approve & Send", () => {
  it("verstuurt met footer (identiteit + KvK + afmeldlink), afmeld-headers en idempotency key", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    const p = new TestProvider();
    const sent = await sendOutreach(o.id, {}, p);
    expect(sent.status).toBe("sent");
    expect(sent.sent_at).not.toBeNull();
    expect(p.sent).toHaveLength(1);
    const m = p.sent[0];
    expect(m.from).toBe("Daniël <daniel@mijnwebbureau.nl>");
    expect(m.to).toBe(c.email);
    expect(m.text).toContain("Mijn Webbureau · Hoofdstraat 1, 1381 AA Weesp · KvK 12345678");
    expect(m.text).toContain(`/u/${o.unsubscribe_token}`);
    expect(m.headers["List-Unsubscribe"]).toContain(`/u/${o.unsubscribe_token}`);
    expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.idempotencyKey).toBe(`outreach-${o.id}`);
    expect((await getCompany(c.id))!.status).toBe("EMAIL_SENT");
    expect((await getDashboardStats()).emails_sent).toBeGreaterThanOrEqual(1);
  });

  it("nooit twee keer: opnieuw versturen en gelijktijdige klikken leveren één mail op", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    const p = new TestProvider();
    p.delayMs = 50;
    const results = await Promise.allSettled([sendOutreach(o.id, {}, p), sendOutreach(o.id, {}, p), sendOutreach(o.id, {}, p)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(p.sent).toHaveLength(1);
    await expect(sendOutreach(o.id, {}, p)).rejects.toThrow(/al verstuurd/);
    await expect(createDraft(c.id)).rejects.toThrow(/al een eerste mail/);
    // Ook de database weigert een tweede actieve eerste mail
    await expect(
      query(`insert into outreach (company_id, email, subject, body) values ($1,'x@y.nl','s','b')`, [c.id]),
    ).rejects.toThrow(/outreach_one_initial_per_company/);
  });

  it("opt-out ná het opstellen blokkeert verzending", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    await addOptOut({ email: c.email!, source: "reply" });
    const p = new TestProvider();
    await expect(sendOutreach(o.id, {}, p)).rejects.toThrow(/Niet afgemeld/);
    expect(p.sent).toHaveLength(0);
    expect((await getOutreach(o.id))!.status).toBe("draft");
  });

  it("NEEDS_REVIEW alleen na expliciete bevestiging met notitie (vastgelegd)", async () => {
    const c = await leadWithWebsite({ legal_form: "unknown", business_name: "Kapsalon Onbekende Vorm" });
    expect(c.contact_classification).toBe("NEEDS_REVIEW");
    const o = await createDraft(c.id);
    const p = new TestProvider();
    await expect(sendOutreach(o.id, {}, p)).rejects.toMatchObject({ code: "needs_confirmation" });
    await expect(sendOutreach(o.id, { confirmReview: true, reviewNote: "ok" }, p)).rejects.toMatchObject({ code: "needs_confirmation" });
    const sent = await sendOutreach(o.id, { confirmReview: true, reviewNote: "KvK gecontroleerd: B.V., info@ is algemeen" }, p);
    expect(sent.status).toBe("sent");
    expect(sent.review_note).toMatch(/KvK gecontroleerd/);
    expect(sent.review_confirmed_at).not.toBeNull();
  });

  it("DO_NOT_CONTACT en gewijzigd e-mailadres worden geblokkeerd", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    await updateCompany(c.id, { email: "contact@ander-adres.nl", email_source: "https://ander-adres.nl" });
    await rescoreCompany(c.id);
    await expect(sendOutreach(o.id, {}, new TestProvider())).rejects.toThrow(/huidige e-mailadres/);
  });

  it("afzendergegevens verplicht (naam, adres, bedrijf, KvK, vestigingsadres)", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    await updateSettings({ ...settings, places_cost_per_1000_usd: 35, sender_kvk_number: "" });
    await expect(sendOutreach(o.id, {}, new TestProvider())).rejects.toThrow(/KvK-nummer/);
    await updateSettings({ ...settings, places_cost_per_1000_usd: 35 });
  });

  it("dagelijkse limiet", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    const today = (await query<{ n: number }>(`select count(*)::int as n from outreach where sent_at is not null`))[0].n;
    await updateSettings({ ...settings, places_cost_per_1000_usd: 35, daily_limit: today });
    await expect(sendOutreach(o.id, {}, new TestProvider())).rejects.toThrow(/verzendlimiet/);
    await updateSettings({ ...settings, places_cost_per_1000_usd: 35, daily_limit: 10 });
    const { checks } = await getReadiness(c.id);
    expect(checks.find((x) => x.id === "daily_limit")?.passed).toBe(true);
  });

  it("tijdelijke fout → terug in de wachtrij; definitieve fout → mislukt + handmatige controle", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    const p = new TestProvider();
    p.failWith = new EmailSendError("Resend 429: rate limit", true, 429);
    await expect(sendOutreach(o.id, {}, p)).rejects.toMatchObject({ code: "send_retryable" });
    expect((await getOutreach(o.id))!.status).toBe("approved");
    p.failWith = null;
    expect((await sendOutreach(o.id, {}, p)).status).toBe("sent");

    const c2 = await leadWithWebsite();
    const o2 = await createDraft(c2.id);
    p.failWith = new EmailSendError("Resend 422: invalid to", false, 422);
    await expect(sendOutreach(o2.id, {}, p)).rejects.toMatchObject({ code: "send_failed" });
    expect((await getOutreach(o2.id))!.status).toBe("failed");
    expect((await getCompany(c2.id))!.status).toBe("NEEDS_REVIEW");
  });

  it("demo-data en testdomeinen worden buiten DEMO_MODE nooit gemaild", async () => {
    const c = await leadWithWebsite({ email: "info@kapper.example.com", email_source: "https://kapper.example.com" });
    const { checks } = await getReadiness(c.id);
    expect(checks.find((x) => x.id === "real_data")?.passed).toBe(false);
  });

  it("concept annuleren zet de lead terug op Website klaar", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    await cancelDraft(o.id);
    expect((await getCompany(c.id))!.status).toBe("WEBSITE_READY");
    expect((await createDraft(c.id)).id).not.toBe(o.id);
  });
});

// ---------------------------------------------------------------------------
describe("heractiveren en afmelden", () => {
  it("opnieuw activeren staat precies één nieuwe eerste mail toe", async () => {
    const c = await leadWithWebsite();
    const p = new TestProvider();
    await sendOutreach((await createDraft(c.id)).id, {}, p);
    await expect(reactivateCompany(c.id, "x")).rejects.toThrow(/reden/);
    await reactivateCompany(c.id, "Klant vroeg om nieuwe versie");
    const second = await createDraft(c.id);
    expect(second.status).toBe("draft");
    await sendOutreach(second.id, {}, p);
    expect(p.sent).toHaveLength(2);
  });

  it("afmeldlink: opt-out, DO_NOT_CONTACT, idempotent, en heractiveren kan daarna niet meer", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    await sendOutreach(o.id, {}, new TestProvider());
    const r = await unsubscribeByToken(o.unsubscribe_token);
    expect(r?.email).toBe(c.email);
    expect(await isOptedOut(c.email)).toBe(true);
    const after = (await getCompany(c.id))!;
    expect(after.do_not_contact).toBe(true);
    expect(after.contact_classification).toBe("DO_NOT_CONTACT");
    expect(await unsubscribeByToken(o.unsubscribe_token)).not.toBeNull(); // idempotent
    expect((await query(`select * from opt_outs where lower(email) = $1`, [c.email])).length).toBe(1);
    await expect(reactivateCompany(c.id, "toch nog een keer")).rejects.toThrow(/afmeldlijst/);
    expect(await unsubscribeByToken("0".repeat(32))).toBeNull();
  });

  it("publieke route: one-click (RFC 8058) en formulier", async () => {
    const c = await leadWithWebsite();
    const o = await createDraft(c.id);
    const params = { params: Promise.resolve({ token: o.unsubscribe_token }) };
    const oneClick = await unsubscribePOST(
      new Request(`http://app.test/api/unsubscribe/${o.unsubscribe_token}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }),
      params,
    );
    expect(oneClick.status).toBe(200);
    const form = await unsubscribePOST(
      new Request(`http://app.test/api/unsubscribe/${o.unsubscribe_token}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "" }),
      { params: Promise.resolve({ token: o.unsubscribe_token }) },
    );
    expect(form.status).toBe(303);
    expect(form.headers.get("location")).toContain("done=1");
    const bad = await unsubscribePOST(new Request("http://app.test/x", { method: "POST" }), { params: Promise.resolve({ token: "nope" }) });
    expect(bad.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
describe("Resend-provider (nagebootste API)", () => {
  const msg: EmailMessage = {
    from: "Daniël <daniel@mijnwebbureau.nl>", to: "info@x.nl", replyTo: "daniel@mijnwebbureau.nl", subject: "S", text: "T", html: "<p>T</p>",
    headers: { "List-Unsubscribe": "<https://a/u/t>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    idempotencyKey: "outreach-1", tags: { kind: "initial", company: "kapper-x" },
  };
  const fake = (status: number, body: unknown, seen: RequestInit[] = []) =>
    (async (_u: string | URL | Request, init?: RequestInit) => {
      seen.push(init!);
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

  it("stuurt key, idempotency key, afmeld-headers en reply-to", async () => {
    const seen: RequestInit[] = [];
    const p = new ResendProvider({ apiKey: "re_test", fetch: fake(200, { id: "abc" }, seen) });
    expect(await p.send(msg)).toEqual({ id: "abc" });
    const h = seen[0].headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer re_test");
    expect(h["Idempotency-Key"]).toBe("outreach-1");
    const body = JSON.parse(String(seen[0].body));
    expect(body.to).toEqual(["info@x.nl"]);
    expect(body.reply_to).toBe("daniel@mijnwebbureau.nl");
    expect(body.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(body.tags).toContainEqual({ name: "company", value: "kapper-x" });
  });

  it("foutafhandeling: 429/5xx herhaalbaar, 403/422 definitief", async () => {
    await expect(new ResendProvider({ apiKey: "k", fetch: fake(429, { message: "Too many" }) }).send(msg)).rejects.toMatchObject({ retryable: true });
    await expect(new ResendProvider({ apiKey: "k", fetch: fake(500, { message: "x" }) }).send(msg)).rejects.toMatchObject({ retryable: true });
    const e403 = await new ResendProvider({ apiKey: "k", fetch: fake(403, { message: "domain not verified" }) }).send(msg).catch((e) => e);
    expect(e403.retryable).toBe(false);
    expect(e403.message).toMatch(/geverifieerd/);
    await expect(new ResendProvider({ apiKey: "k", fetch: fake(422, { message: "invalid" }) }).send(msg)).rejects.toMatchObject({ retryable: false });
  });

  it("zonder RESEND_API_KEY: duidelijke configuratiefout", () => {
    const old = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    expect(() => new ResendProvider()).toThrow(/RESEND_API_KEY/);
    if (old) process.env.RESEND_API_KEY = old;
  });

  it("branche-profiel bepaalt de CTA in de mail", () => {
    expect(profileFor("restaurant").ctaKind).toBe("reserveren");
  });
});
