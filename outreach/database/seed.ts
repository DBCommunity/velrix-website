/**
 * Optionele DEMO-data om het dashboard te bekijken zonder echte leads.
 * Alle records zijn duidelijk gemarkeerd ("[DEMO]", source = 'demo-seed') en
 * gebruiken uitsluitend het gereserveerde domein example.com, dat nooit
 * e-mail ontvangt. Werkt ALLEEN met DEMO_MODE=true.
 * Verwijderen: npm run db:seed -- --clear
 */
import "dotenv/config";
import { config } from "dotenv";
import { Client } from "pg";
import { dedupeKey, slugify } from "../lib/slug";

config({ path: ".env.local", override: false });

const DEMO = [
  { name: "[DEMO] Kapsalon Voorbeeld", category: "kapper", city: "Utrecht", website_status: "none", lead_score: 72, status: "NEW", rating: 4.7, reviews: 86 },
  { name: "[DEMO] Garage Voorbeeld", category: "garage", city: "Houten", website_status: "outdated", lead_score: 64, status: "QUALIFIED", rating: 4.4, reviews: 41, website: "http://garage.example.com" },
  { name: "[DEMO] Barbershop Voorbeeld", category: "barbier", city: "Nieuwegein", website_status: "social_only", lead_score: 58, status: "NEEDS_REVIEW", rating: 4.9, reviews: 132 },
  { name: "[DEMO] Hoveniersbedrijf Voorbeeld", category: "hovenier", city: "Zeist", website_status: "broken", lead_score: 51, status: "NEW", rating: 4.2, reviews: 12, website: "http://hovenier.example.com" },
  { name: "[DEMO] Restaurant Voorbeeld", category: "restaurant", city: "Utrecht", website_status: "professional", lead_score: 5, status: "SKIPPED", rating: 4.5, reviews: 640, website: "https://restaurant.example.com" },
] as const;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL ontbreekt");
  const client = new Client({
    connectionString: url,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();
  try {
    const { rowCount } = await client.query(`delete from companies where source in ('demo-seed','demo')`);
    console.log(`Oude demo-records verwijderd: ${rowCount}`);
    if (process.argv.includes("--clear")) return;
    if (process.env.DEMO_MODE !== "true") {
      console.error("Demo-data wordt alleen toegevoegd met DEMO_MODE=true (zie README).");
      process.exitCode = 1;
      return;
    }

    for (const d of DEMO) {
      const slug = slugify(`${d.name} ${d.city}`);
      const email = `info@${slugify(d.category)}.example.com`;
      const res = await client.query<{ id: string }>(
        `insert into companies (slug, business_name, category, city, email, email_source, existing_website,
            website_status, lead_score, status, rating, review_count, source, dedupe_key,
            selection_reason, status_reason)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'demo-seed',$13,$14,$15) returning id`,

        [
          slug, d.name, d.category, d.city, email, "https://example.com",
          "website" in d ? d.website : null, d.website_status, d.lead_score, d.status,
          d.rating, d.reviews, dedupeKey(d.name, null, d.city),
          d.website_status === "professional" ? null : "Demo-record om het dashboard te testen.",
          d.status === "SKIPPED" ? "Skipped - existing website" : d.status === "NEEDS_REVIEW" ? "Alleen Instagram gevonden; contactgegevens handmatig controleren." : null,
        ],
      );
      await client.query(
        `insert into activity_log (company_id, type, message) values ($1, 'created', 'Demo-record aangemaakt (seed).')`,
        [res.rows[0].id],
      );
    }
    await client.query(
      `update companies set contact_classification = 'NEEDS_REVIEW',
              contact_classification_reasons = '["Demo-record — rechtsvorm onbekend."]'::jsonb
        where source = 'demo-seed'`,
    );
    console.log(`✓ ${DEMO.length} demo-bedrijven toegevoegd (allemaal op example.com — ontvangen nooit mail).`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
