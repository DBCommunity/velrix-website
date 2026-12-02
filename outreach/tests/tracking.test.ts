import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as clickGET } from "@/app/r/[token]/route";
import { POST as webhookPOST } from "@/app/api/webhooks/resend/route";
import { getAnalytics } from "@/database/repositories/analytics";
import { approveCompany, changeStatus, createCompany, getCompany } from "@/database/repositories/companies";
import { isOptedOut } from "@/database/repositories/optOuts";
import { getOutreach, type OutreachRow } from "@/database/repositories/outreach";
import { getSettings, updateSettings } from "@/database/repositories/settings";
import type { Settings } from "@/database/types";
import { closePool, query } from "@/lib/db";
import { createDraft, sendOutreach } from "@/lib/services/email/outreach.service";
import type { EmailMessage, EmailProvider } from "@/lib/services/email/providers";
import { rescoreCompany } from "@/lib/services/lead-finder/lead-finder.service";
import {
  isLikelyBot,
  markReplied,
  markSold,
  recordClick,
  recordOpen,
  verifySvixSignature,
} from "@/lib/services/tracking/tracking.service";
import { DemoContentGenerator, type ContentGenerator } from "@/lib/services/website-generator/content-generator";
import { generateWebsite } from "@/lib/services/website-generator/website-generator.service";
import { companyInputSchema } from "@/lib/validation";
import { resetDatabase } from "./helpers";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const SECRET = `whsec_${Buffer.from("geheim-test-secret-voor-webhooks").toString("base64")}`;

class CaptureProvider implements EmailProvider {
  readonly name = "test" as const;
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage) {
    this.sent.push(msg);
    return { id: `re_${crypto.randomBytes(6).toString("hex")}` };
  }
}

const demoGen: ContentGenerator = {
  kind: "test",
  generate: async (input) => ({ ...(await new DemoContentGenerator().generate(input)), generator: "test" as const }),
};

let settings: Settings;
let n = 0;

async function sentLead(category = "kapper"): Promise<{ companyId: string; o: OutreachRow; msg: EmailMessage; preview: string }> {
  n++;
  const { company } = await createCompany(
    companyInputSchema.parse({
      source: "google_places",
      business_name: `Zaak ${n} B.V.`,
      category,
      city: "Weesp",
      phone: `0294 ${300000 + n}`,
      email: `info@zaak-${n}.nl`,
      email_source: `https://zaak-${n}.nl`,
      website_status: "none",
    }),
  );
  await rescoreCompany(company.id);
  await approveCompany(company.id);
  const gen = await generateWebsite(company.id, { generator: demoGen, browserQa: null });
  const draft = await createDraft(company.id);
  const p = new CaptureProvider();
  await sendOutreach(draft.id, {}, p);
  // Doen alsof de mail een uur geleden is verstuurd (buiten het scanner-venster).
  await query(`update outreach set sent_at = now() - interval '1 hour' where id = $1`, [draft.id]);
  return { companyId: company.id, o: (await getOutreach(draft.id))!, msg: p.sent[0], preview: gen.website.preview_url! };
}

function sign(body: string, id = `msg_${crypto.randomBytes(4).toString("hex")}`, ts = Math.floor(Date.now() / 1000)) {
  const key = Buffer.from(SECRET.replace(/^whsec_/, ""), "base64");
  const sig = crypto.createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
  return { "svix-id": id, "svix-timestamp": String(ts), "svix-signature": `v1,${sig}` };
}

async function webhook(event: unknown, id?: string) {
  const body = JSON.stringify(event);
  return webhookPOST(new Request("http://app.test/api/webhooks/resend", { method: "POST", headers: { "content-type": "application/json", ...sign(body, id) }, body }));
}

beforeAll(async () => {
  await resetDatabase();
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  const s = await getSettings();
  settings = await updateSettings({
    ...s,
    places_cost_per_1000_usd: 35,
    email_sender_name: "Daniël",
    email_sender_address: "daniel@mijnwebbureau.nl",
    email_reply_to: "",
    sender_company_name: "Mijn Webbureau",
    sender_phone: "06 12345678",
    sender_kvk_number: "12345678",
    sender_address: "Hoofdstraat 1, Weesp",
    daily_limit: 100,
  });
});
afterAll(closePool);

// ---------------------------------------------------------------------------
describe("botfilter", () => {
  it("herkent scanners, HEAD-verzoeken en kliks direct na verzending", () => {
    const old = new Date(Date.now() - 3600_000).toISOString();
    expect(isLikelyBot({ userAgent: UA, method: "GET", sentAt: old })).toBe(false);
    expect(isLikelyBot({ userAgent: UA, method: "HEAD", sentAt: old })).toBe(true);
    expect(isLikelyBot({ userAgent: null, method: "GET", sentAt: old })).toBe(true);
    for (const ua of ["Mozilla/5.0 (compatible; Barracuda Sentinel)", "Microsoft Office SafeLinks", "python-requests/2.31", "Slackbot-LinkExpanding 1.0"]) {
      expect(isLikelyBot({ userAgent: ua, method: "GET", sentAt: old })).toBe(true);
    }
    expect(isLikelyBot({ userAgent: UA, method: "GET", sentAt: new Date(Date.now() - 5000).toISOString() })).toBe(true);
  });
});

describe("kliktracking", () => {
  it("mail: zichtbare link blijft de preview, href gaat via /r/<token>; platte tekst zonder tracking; geen pixel", async () => {
    const { o, msg, preview } = await sentLead();
    expect(msg.html).toContain(`<a href="http://localhost:3000/r/${o.tracking_token}">${preview}</a>`);
    expect(msg.text).toContain(preview);
    expect(msg.text).not.toContain("/r/");
    expect(msg.html).not.toContain("<img");
  });

  it("echte klik → geklikt, teller, status CLICKED; scannerklik telt niet; redirect naar preview", async () => {
    const { companyId, o, preview } = await sentLead();
    expect(await recordClick(o.tracking_token, { userAgent: "Microsoft Office SafeLinks", method: "GET" })).toBe(preview);
    expect((await getOutreach(o.id))!.clicked).toBe(false);

    const res = await clickGET(new Request(`http://app.test/r/${o.tracking_token}`, { headers: { "user-agent": UA } }), { params: Promise.resolve({ token: o.tracking_token }) });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(preview);
    await recordClick(o.tracking_token, { userAgent: UA, method: "GET" });
    const after = (await getOutreach(o.id))!;
    expect(after.clicked).toBe(true);
    expect(after.click_count).toBe(2);
    expect((await getCompany(companyId))!.status).toBe("CLICKED");
    const events = await query<{ suspected_bot: boolean }>(`select suspected_bot from email_events where outreach_id = $1 and type = 'clicked' order by id`, [o.id]);
    expect(events.map((e) => e.suspected_bot)).toEqual([true, false, false]);
  });

  it("klik zet een lead nooit terug in de pipeline", async () => {
    const { companyId, o } = await sentLead();
    await changeStatus(companyId, "INTERESTED");
    await recordClick(o.tracking_token, { userAgent: UA, method: "GET" });
    expect((await getCompany(companyId))!.status).toBe("INTERESTED");
  });

  it("onbekende token → geen crash, doorsturen naar de app", async () => {
    expect(await recordClick("0".repeat(32), { userAgent: UA, method: "GET" })).toBeNull();
    const res = await clickGET(new Request("http://app.test/r/xyz"), { params: Promise.resolve({ token: "xyz" }) });
    expect(res.status).toBe(302);
  });

  it("kliktracking uit → gewone link in de mail", async () => {
    await updateSettings({ ...settings, places_cost_per_1000_usd: 35, track_clicks: false });
    const { msg, preview } = await sentLead();
    expect(msg.html).toContain(`<a href="${preview}">`);
    await updateSettings({ ...settings, places_cost_per_1000_usd: 35, track_clicks: true });
  });
});

describe("open-tracking (standaard uit)", () => {
  it("staat standaard uit; aan → pixel in de mail en opens worden gemeten", async () => {
    expect((await getSettings()).track_opens).toBe(false);
    await updateSettings({ ...settings, places_cost_per_1000_usd: 35, track_opens: true });
    const { companyId, o, msg } = await sentLead();
    expect(msg.html).toContain(`/o/${o.tracking_token}.gif`);
    await recordOpen(o.tracking_token, { userAgent: "Mozilla/5.0 GoogleImageProxy", method: "GET" });
    expect((await getOutreach(o.id))!.opened).toBe(false);
    await recordOpen(o.tracking_token, { userAgent: UA, method: "GET" });
    expect((await getOutreach(o.id))!.opened).toBe(true);
    expect((await getCompany(companyId))!.status).toBe("OPENED");
    await updateSettings({ ...settings, places_cost_per_1000_usd: 35, track_opens: false });
  });
});

// ---------------------------------------------------------------------------
describe("Resend-webhooks", () => {
  it("Svix-handtekening: geldig, gemanipuleerd, te oud", () => {
    const body = '{"type":"email.delivered"}';
    const h = sign(body, "msg_1");
    expect(verifySvixSignature({ secret: SECRET, id: "msg_1", timestamp: h["svix-timestamp"], signature: h["svix-signature"], body })).toBe(true);
    expect(verifySvixSignature({ secret: SECRET, id: "msg_1", timestamp: h["svix-timestamp"], signature: h["svix-signature"], body: body + " " })).toBe(false);
    expect(verifySvixSignature({ secret: SECRET, id: "msg_2", timestamp: h["svix-timestamp"], signature: h["svix-signature"], body })).toBe(false);
    const old = sign(body, "msg_1", Math.floor(Date.now() / 1000) - 600);
    expect(verifySvixSignature({ secret: SECRET, id: "msg_1", timestamp: old["svix-timestamp"], signature: old["svix-signature"], body })).toBe(false);
    expect(verifySvixSignature({ secret: SECRET, id: "msg_1", timestamp: h["svix-timestamp"], signature: `v1,abc ${h["svix-signature"]}`, body })).toBe(true);
  });

  it("route weigert verzoeken zonder geldige handtekening of zonder secret", async () => {
    const bad = await webhookPOST(new Request("http://x", { method: "POST", body: "{}", headers: { "svix-id": "a", "svix-timestamp": "1", "svix-signature": "v1,x" } }));
    expect(bad.status).toBe(401);
    delete process.env.RESEND_WEBHOOK_SECRET;
    expect((await webhook({ type: "email.delivered", data: {} })).status).toBe(503);
    process.env.RESEND_WEBHOOK_SECRET = SECRET;
  });

  it("delivered → afgeleverd; dezelfde webhook twee keer → één keer verwerkt", async () => {
    const { o } = await sentLead();
    const ev = { type: "email.delivered", created_at: new Date().toISOString(), data: { email_id: o.provider_message_id } };
    expect((await webhook(ev, "evt_same")).status).toBe(200);
    const second = await (await webhook(ev, "evt_same")).json();
    expect(second.reason).toBe("al verwerkt");
    expect((await getOutreach(o.id))!.delivered_at).not.toBeNull();
    expect((await query(`select * from email_events where outreach_id = $1 and type = 'delivered'`, [o.id])).length).toBe(1);
  });

  it("harde bounce → gebounced, op afmeldlijst, lead naar handmatige controle", async () => {
    const { companyId, o } = await sentLead();
    await webhook({ type: "email.bounced", data: { email_id: o.provider_message_id, bounce: { type: "Permanent", message: "Mailbox does not exist" } } });
    expect((await getOutreach(o.id))!.status).toBe("bounced");
    expect(await isOptedOut(o.email)).toBe(true);
    expect((await getCompany(companyId))!.status).toBe("NEEDS_REVIEW");
  });

  it("spamklacht → afmeldlijst en afgewezen", async () => {
    const { companyId, o } = await sentLead();
    await webhook({ type: "email.complained", data: { email_id: o.provider_message_id } });
    expect(await isOptedOut(o.email)).toBe(true);
    const c = (await getCompany(companyId))!;
    expect(c.status).toBe("REJECTED");
    expect(c.do_not_contact).toBe(true);
  });

  it("onbekende mail of eventtype → 200 maar niets gewijzigd", async () => {
    const r = await (await webhook({ type: "email.delivered", data: { email_id: "re_onbekend" } })).json();
    expect(r.handled).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("pipeline: reacties en verkoop", () => {
  it("reactie met interesse → INTERESTED en telt als gereageerd", async () => {
    const { companyId, o } = await sentLead();
    await markReplied(o.id, { outcome: "interested", note: "Wil bellen" });
    expect((await getCompany(companyId))!.status).toBe("INTERESTED");
    const after = (await getOutreach(o.id))!;
    expect(after.replied).toBe(true);
    expect(after.reply_note).toBe("Wil bellen");
  });

  it("geen interesse + niet meer mailen → afgewezen en afgemeld", async () => {
    const { companyId, o } = await sentLead();
    await markReplied(o.id, { outcome: "not_interested", note: "Heeft al een bouwer", optOut: true });
    expect((await getCompany(companyId))!.status).toBe("REJECTED");
    expect(await isOptedOut(o.email)).toBe(true);
  });

  it("verkoop met afwijkende prijs en onderhoud → omzet en MRR; terugzetten annuleert alles", async () => {
    const before = await getAnalytics();
    const { companyId } = await sentLead("garage");
    await markSold(companyId, { amountCents: 25000, maintenance: { amountCents: 1500, interval: "month" }, notes: "Akkoord via telefoon" });
    const a = await getAnalytics();
    expect(a.revenue.oneOffCents - before.revenue.oneOffCents).toBe(25000);
    expect(a.revenue.mrrCents - before.revenue.mrrCents).toBe(1500);
    expect(a.revenue.websiteSales - before.revenue.websiteSales).toBe(1);
    await expect(markSold(companyId, {})).rejects.toThrow(/al op verkocht/);
    const sold = await getOutreach((await query<{ id: string }>(`select id from outreach where company_id = $1`, [companyId]))[0].id);
    expect(sold!.replied).toBe(true); // verkoop telt als reactie
    await changeStatus(companyId, "INTERESTED");
    const c = await getAnalytics();
    expect(c.revenue.oneOffCents).toBe(before.revenue.oneOffCents);
    expect(c.revenue.mrrCents).toBe(before.revenue.mrrCents);
  });

  it("verkoop zonder mail telt in omzet, niet in funnel/conversie; dashboard-omzet is alleen eenmalig", async () => {
    const before = await getAnalytics();
    const { company } = await createCompany(companyInputSchema.parse({ source: "manual", business_name: "Directe Verkoop BV", city: "Weesp" }));
    await markSold(company.id, {});
    const a = await getAnalytics();
    expect(a.revenue.oneOffCents - before.revenue.oneOffCents).toBe(20000);
    expect(a.revenue.salesOutsideEmail - before.revenue.salesOutsideEmail).toBe(1);
    expect(a.funnel.find((f) => f.key === "sold")!.count).toBe(before.funnel.find((f) => f.key === "sold")!.count);
    await changeStatus(company.id, "REJECTED");
  });

  it("standaard verkoop gebruikt de prijs uit instellingen (€200)", async () => {
    const before = await getAnalytics();
    const { companyId } = await sentLead();
    await markSold(companyId, {});
    expect((await getAnalytics()).revenue.oneOffCents - before.revenue.oneOffCents).toBe(20000);
  });
});

describe("analytics", () => {
  it("funnel, ratio's, branches en weken kloppen met de data", async () => {
    const a = await getAnalytics();
    const stage = (k: string) => a.funnel.find((f) => f.key === k)!.count;
    const sent = (await query<{ n: number }>(`select count(*)::int as n from outreach where sent_at is not null`))[0].n;
    expect(stage("sent")).toBe(sent);
    expect(stage("clicked")).toBeGreaterThanOrEqual(1);
    expect(stage("sold")).toBe(1);
    expect(a.rates.conversion).toBeCloseTo(1 / sent, 5);
    expect(a.emailHealth.bounced).toBe(1);
    expect(a.emailHealth.complained).toBe(1);
    expect(a.emailHealth.botClicksFiltered).toBeGreaterThanOrEqual(1);
    expect(a.weekly).toHaveLength(12);
    expect(a.weekly[0].sent).toBe(sent);
    const kapper = a.byCategory.find((r) => r.category === "kapper")!;
    expect(kapper.sent).toBeGreaterThan(0);
    expect(kapper.sold).toBe(1);
    expect(kapper.revenue_cents).toBe(20000);
    expect(a.trackOpens).toBe(false);
  });
});
