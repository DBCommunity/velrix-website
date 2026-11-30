import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  approveCompany,
  changeStatus,
  clearDoNotContact,
  createCompany,
  getCompanyDetail,
  listCompanies,
  updateCompany,
} from "@/database/repositories/companies";
import { addOptOut, isOptedOut, listOptOuts } from "@/database/repositories/optOuts";
import { getSettings, updateSettings } from "@/database/repositories/settings";
import { getDashboardStats } from "@/database/repositories/stats";
import { closePool, query } from "@/lib/db";
import { companyInputSchema } from "@/lib/validation";
import { resetDatabase } from "./helpers";

const input = (o: Record<string, unknown>) => companyInputSchema.parse({ source: "test", ...o });

beforeAll(resetDatabase);
afterAll(closePool);

describe("companies", () => {
  it("maakt een bedrijf aan met slug en activiteitlog", async () => {
    const { company, duplicate } = await createCompany(
      input({ business_name: "Kapsalon Test", city: "Utrecht", category: "Kapper" }),
    );
    expect(duplicate).toBe(false);
    expect(company.slug).toBe("kapsalon-test-utrecht");
    expect(company.category).toBe("kapper");
    expect(company.status).toBe("NEW");
    expect(company.website_status).toBe("none");
    const log = await query(`select * from activity_log where company_id = $1`, [company.id]);
    expect(log).toHaveLength(1);
  });

  it("voorkomt dubbele leads", async () => {
    const again = await createCompany(input({ business_name: "kapsalon test", city: "utrecht" }));
    expect(again.duplicate).toBe(true);
    const count = await query(`select count(*)::int as n from companies`);
    expect(count[0].n).toBe(1);
  });

  it("maakt unieke slugs bij gelijke naam in andere plaats-schrijfwijze", async () => {
    const a = await createCompany(input({ business_name: "Garage Noord", postal_code: "1111AA" }));
    const b = await createCompany(input({ business_name: "Garage Noord", postal_code: "2222BB" }));
    expect(a.company.slug).toBe("garage-noord");
    expect(b.company.slug).toBe("garage-noord-2");
  });

  it("sorteert op lead score en verbergt overgeslagen bedrijven", async () => {
    const { rows } = await listCompanies();
    await query(`update companies set lead_score = 90 where slug = 'garage-noord-2'`);
    await query(`update companies set status = 'SKIPPED' where slug = 'garage-noord'`);
    const sorted = await listCompanies();
    expect(sorted.rows[0].slug).toBe("garage-noord-2");
    expect(sorted.rows.find((r) => r.slug === "garage-noord")).toBeUndefined();
    expect(rows.length).toBe(3);
    const search = await listCompanies({ search: "kapsalon" });
    expect(search.total).toBe(1);
  });

  it("weigert e-mail zonder bron bij update", async () => {
    const { rows } = await listCompanies({ search: "kapsalon" });
    await expect(updateCompany(rows[0].id, { email: "info@kapsalon.nl" })).rejects.toThrow(/bron/);
    const updated = await updateCompany(rows[0].id, {
      email: "info@kapsalon.nl",
      email_source: "https://kapsalon.nl/contact",
      opening_hours: { maandag: "09:00–17:00" },
    });
    expect(updated.email).toBe("info@kapsalon.nl");
    expect(updated.opening_hours).toEqual({ maandag: "09:00–17:00" });
  });
});

describe("statussen, verkoop en omzet", () => {
  it("weigert system-only statussen", async () => {
    const { rows } = await listCompanies({ search: "kapsalon" });
    await expect(changeStatus(rows[0].id, "EMAIL_SENT")).rejects.toThrow(/automatisch/);
  });

  it("SOLD registreert een verkoop tegen de ingestelde prijs; terugzetten annuleert", async () => {
    const { rows } = await listCompanies({ search: "kapsalon" });
    const id = rows[0].id;
    await changeStatus(id, "REPLIED");
    await changeStatus(id, "SOLD");
    let stats = await getDashboardStats();
    expect(stats.sales).toBe(1);
    expect(stats.revenue_cents).toBe(20000);

    await changeStatus(id, "INTERESTED");
    stats = await getDashboardStats();
    expect(stats.sales).toBe(0);
    expect(stats.revenue_cents).toBe(0);

    await changeStatus(id, "SOLD", "Akkoord per telefoon");
    const detail = await getCompanyDetail(id);
    expect(detail!.sales.filter((s) => !s.cancelled_at)).toHaveLength(1);
    expect(detail!.company.status_reason).toBe("Akkoord per telefoon");
  });

  it("approve zet NEW op QUALIFIED", async () => {
    const c = (await createCompany(input({ business_name: "Schilder Approve", city: "Zeist" }))).company;
    const approved = await approveCompany(c.id);
    expect(approved.status).toBe("QUALIFIED");
    expect(approved.approved_at).not.toBeNull();
  });

  it("approve weigert bedrijven met een professionele website", async () => {
    const c = (
      await createCompany(input({ business_name: "Pro Site BV", city: "Zeist", website_status: "professional", existing_website: "https://pro.nl" }))
    ).company;
    await expect(approveCompany(c.id)).rejects.toThrow(/professionele/);
  });
});

describe("opt-outs", () => {
  it("blokkeert e-mailadres, markeert bedrijf en weigert approve", async () => {
    const c = (
      await createCompany(
        input({ business_name: "Elektra Optout", city: "Houten", email: "info@elektra.nl", email_source: "https://elektra.nl" }),
      )
    ).company;
    await addOptOut({ email: "INFO@elektra.nl", source: "manual" });
    expect(await isOptedOut("info@elektra.nl")).toBe(true);
    const detail = await getCompanyDetail(c.id);
    expect(detail!.company.do_not_contact).toBe(true);
    await expect(approveCompany(c.id)).rejects.toThrow(/afmeldlijst/);
    await expect(changeStatus(c.id, "QUALIFIED")).rejects.toThrow(/opt-out/);
    await expect(clearDoNotContact(c.id)).rejects.toThrow(/afmeldlijst/);
  });

  it("domein-opt-out geldt voor alle adressen op dat domein en voor nieuwe leads", async () => {
    await addOptOut({ domain: "loodgieter.nl", source: "manual" });
    expect(await isOptedOut("jan@loodgieter.nl")).toBe(true);
    expect(await isOptedOut("jan@anders.nl")).toBe(false);
    const c = (
      await createCompany(
        input({ business_name: "Loodgieter Nieuw", city: "Bunnik", email: "jan@loodgieter.nl", email_source: "https://loodgieter.nl" }),
      )
    ).company;
    expect(c.do_not_contact).toBe(true);
  });

  it("dubbele opt-out geeft geen fout", async () => {
    await addOptOut({ email: "info@elektra.nl", source: "manual" });
    const list = await listOptOuts();
    expect(list.filter((o) => o.email === "info@elektra.nl")).toHaveLength(1);
  });
});

describe("outreach-garanties in de database", () => {
  it("staat maximaal één actieve eerste mail per bedrijf toe", async () => {
    const c = (await createCompany(input({ business_name: "Uniek Mail", city: "Utrecht" }))).company;
    await query(`insert into outreach (company_id, email, subject, body, status, sent_at) values ($1,'a@b.nl','s','b','sent', now())`, [c.id]);
    await expect(
      query(`insert into outreach (company_id, email, subject, body) values ($1,'a@b.nl','s2','b2')`, [c.id]),
    ).rejects.toThrow(/outreach_one_initial_per_company/);
    // Na expliciet opnieuw activeren (superseded) mag het wel.
    await query(`update outreach set superseded = true where company_id = $1`, [c.id]);
    await query(`insert into outreach (company_id, email, subject, body) values ($1,'a@b.nl','s2','b2')`, [c.id]);
    const stats = await getDashboardStats();
    expect(stats.emails_sent).toBe(1);
  });
});

describe("settings", () => {
  it("heeft standaardwaarden en is aanpasbaar", async () => {
    const s = await getSettings();
    expect(s.price_cents).toBe(20000);
    expect(s.daily_limit).toBe(10);
    expect(s.search_radius_km).toBe(30);
    const updated = await updateSettings({
      ...s,
      latitude: 52.09,
      longitude: 5.12,
      price_cents: 25000,
      daily_limit: 15,
      preview_base_url: "https://demo.voorbeeld.nl/",
      maintenance_interval: "month",
      places_cost_per_1000_usd: Number(s.places_cost_per_1000_usd),
    });
    expect(updated.price_cents).toBe(25000);
    expect(updated.preview_base_url).toBe("https://demo.voorbeeld.nl");
  });
});
