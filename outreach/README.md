# Local Website Outreach

Systeem om lokale bedrijven zonder (goede) website te vinden, er een demo-website voor te maken en ze één keer
persoonlijk te mailen, met een dashboard dat alles bijhoudt.

> **Status: Fase 1 klaar.** Projectopzet, database, dashboard, het bedrijfsmodel, de afmeldlijst en de instellingen
> werken. Lead finder (Fase 2), websitegenerator (Fase 3) en e-mail (Fase 4) volgen.

| Fase | Inhoud | Status |
|---|---|---|
| 1 | Projectopzet, database, dashboard, company model, opt-outs, settings, login | ✅ |
| 2 | Lead finder, website-checker, lead scoring | ⏳ |
| 3 | AI-websitegenerator, QA, preview-deployment | ⏳ |
| 4 | E-mailgenerator, Resend, "Approve & Send" | ⏳ |
| 5 | Tracking, analytics, sales pipeline | ⏳ |
| 6 | Polish, security, tests, documentatie | ⏳ |

## Stack

- **Next.js 15** (App Router) + React 19 + TypeScript + Tailwind CSS
- **PostgreSQL** via `DATABASE_URL`: werkt met Supabase én met een lokale Postgres
- **Vercel** voor hosting
- **Vitest** voor tests (unit + integratie tegen een aparte testdatabase)

## Projectstructuur

```
outreach/
├── app/                   # Pagina's (dashboard, login) en API-routes (app/api/*)
├── components/            # UI-componenten (tabel, formulieren, statusbadges)
├── lib/                   # db, auth, validatie (zod), statussen, logging, foutafhandeling
├── database/
│   ├── migrations/        # SQL-migraties (001_init.sql = volledig schema)
│   ├── repositories/      # Alle databasequeries (companies, settings, optOuts, stats, activity)
│   ├── migrate.ts         # npm run db:migrate
│   └── seed.ts            # npm run db:seed (optionele demo-data op example.com)
├── lead-finder/           # Fase 2
├── website-generator/     # Fase 3
├── templates/             # Fase 3
├── email/                 # Fase 4
├── analytics/             # Fase 5
├── services/              # Orkestratie/workflow (vanaf Fase 2)
├── tests/                 # Vitest
└── middleware.ts          # Beschermt dashboard + API met login
```

## 1. Installatie

Vereist: Node.js 20+ en een PostgreSQL-database (Supabase of lokaal).

```bash
cd outreach
npm install
cp .env.example .env.local     # en vul de waarden in (zie hieronder)
npm run db:migrate             # maakt alle tabellen aan
npm run db:seed                # optioneel: 5 demo-bedrijven om het dashboard te bekijken
npm run dev                    # http://localhost:3000
```

Demo-data weer verwijderen: `npm run db:seed -- --clear`.

## 2. Environment variables

| Variabele | Nodig vanaf | Uitleg |
|---|---|---|
| `DATABASE_URL` | Fase 1 | Postgres-connectiestring |
| `DATABASE_SSL` | Fase 1 | `true` voor Supabase/gehoste databases |
| `ADMIN_PASSWORD` | Fase 1 | Wachtwoord voor het dashboard (min. 8, liefst 12+ tekens) |
| `SESSION_SECRET` | Fase 1 | Min. 32 tekens. Genereer met `openssl rand -hex 32` |
| `APP_BASE_URL` | Fase 1 | Publieke URL van het dashboard |
| `GOOGLE_PLACES_API_KEY` | Fase 2 | Bedrijven zoeken |
| `ANTHROPIC_API_KEY` | Fase 3 | Websites genereren |
| `VERCEL_TOKEN`, `VERCEL_TEAM_ID` | Fase 3 | Previews publiceren |
| `RESEND_API_KEY` | Fase 4 | E-mail versturen |

Secrets staan nooit in de code. `.env.local` staat in `.gitignore`.

## 3. Database-setup (Supabase)

1. Maak een **nieuw** Supabase-project aan, los van het bestaande VELRIX-portaal, zodat tabelnamen nooit botsen.
2. Ga naar *Project Settings → Database → Connection string → URI*.
   - Lokaal/migraties: de "Session"- of directe connectie (poort 5432).
   - Op Vercel: de **Transaction pooler** (poort 6543).
3. Zet die URL in `DATABASE_URL` en zet `DATABASE_SSL=true`.
4. Draai `npm run db:migrate`.

Alle tabellen hebben Row Level Security aan, zonder policies. De publieke anon-key kan dus niets lezen. Alleen de
server (via `DATABASE_URL`) heeft toegang.

### Tabellen

- **companies**: bedrijf/lead, inclusief `website_status` (A-E), `website_quality_score`, `lead_score`,
  `selection_reason`, `status`, `do_not_contact`, `email_source` (bewijs dat het adres publiek is) en `dedupe_key`
  (voorkomt dubbele leads)
- **websites**: gegenereerde demo-sites (`preview_url`, `production_url`, `status`, `template`, `revision_count`,
  `repair_attempts`, `qa_report`)
- **outreach**: mails (`subject`, `body`, `status`, `sent_at`, `opened`, `clicked`, `replied`, tracking- en
  afmeldtokens)
- **settings**: precies één rij met locatie, radius, prijs, afzender, daglimiet en optioneel onderhoud/hosting
- **opt_outs**: afmeldlijst per e-mailadres of per heel domein
- **sales**: verkopen. De omzet wordt hieruit berekend, tegen de prijs op het moment van verkoop.
- **activity_log**: tijdlijn per bedrijf (statuswijzigingen, goedkeuringen, opt-outs)

### Ingebouwde garanties

- **Maximaal één eerste mail per bedrijf.** Een unieke index in de database blokkeert een tweede actieve
  `initial`-mail. Pas na expliciet opnieuw activeren (`superseded = true`) kan er een nieuwe komen.
- **Opt-out wint altijd.** Een adres of domein op de afmeldlijst zet `do_not_contact` aan. Dat geldt ook voor
  bedrijven die later worden toegevoegd. Approve en outreach-statussen worden dan geweigerd.
- **Geen e-mailadres zonder publieke bron.** `email_source` is verplicht zodra er een e-mail is ingevuld.
- **Geen dubbele leads.** Bedrijven worden herkend op genormaliseerde naam + postcode/plaats of op Google Place ID.
- **Statussen die het systeem zet** (`WEBSITE_GENERATING`, `EMAIL_SENT`, `OPENED`, `CLICKED`) kun je niet met de hand
  zetten. Het dashboard kan dus nooit "verstuurd" tonen voor een mail die niet verstuurd is.
- **Omzet:** status **SOLD** registreert een verkoop tegen de ingestelde prijs (standaard €200). Zet je de status
  terug, dan wordt die verkoop geannuleerd.

## 4. API keys

Voor Fase 1 heb je alleen een database en de twee login-variabelen nodig. De keys voor latere fases worden per fase
toegelicht.

## 5. Hosting (Vercel)

1. Importeer de repo in Vercel.
2. **Root Directory: `outreach`**. De rest van de repo (de VELRIX-site) blijft een apart project.
3. Framework: Next.js (wordt automatisch herkend).
4. Zet alle environment variables uit de tabel hierboven.
5. Deploy en controleer daarna `https://<jouw-domein>/api/health`. Die moet `{"ok":true,"database":"up"}` geven.

## 6. Domein koppelen

Vercel → Project → *Settings → Domains*: voeg bijvoorbeeld `dashboard.jouwdomein.nl` toe en zet de CNAME bij je
DNS-provider. Voor de demo-websites komt in Fase 3 een apart (sub)domein, bijvoorbeeld `demo.jouwdomein.nl`. Vul dat
in bij *Instellingen → Basis-URL demo-websites*.

## 7. E-mailconfiguratie (Fase 4, alvast voorbereiden)

Gebruik je eigen domein, liefst een subdomein zoals `mail.jouwdomein.nl`, zodat je hoofddomein beschermd blijft.
Bij Resend voeg je het domein toe en zet je de DNS-records die Resend toont:

- **SPF**: TXT-record, bijv. `v=spf1 include:amazonses.com ~all` op het subdomein (Resend toont de exacte waarde)
- **DKIM**: de TXT/CNAME-records van Resend
- **DMARC**: TXT op `_dmarc.jouwdomein.nl`, begin met `v=DMARC1; p=none; rua=mailto:dmarc@jouwdomein.nl` en ga
  later naar `p=quarantine`

Vul daarna in het dashboard onder *Instellingen* je afzendernaam, afzenderadres, bedrijfsnaam, KvK-nummer en
vestigingsadres in. Die komen onder elke mail.

### Nederlandse/EU-regels (samenvatting, geen juridisch advies)

Ongevraagde commerciële e-mail aan **rechtspersonen** (bv, vof enz.) via een algemeen zakelijk adres
(`info@`) is in Nederland onder voorwaarden toegestaan. Bij **eenmanszaken** ligt dat anders: die worden onder
artikel 11.7 Telecommunicatiewet vaak als natuurlijke persoon gezien, en daarvoor is in principe vooraf toestemming
nodig. Daarom geldt in dit systeem:

- alleen publiek gepubliceerde, zakelijke adressen, met vastgelegde bron
- elke mail bevat je identiteit, je contactgegevens en een werkende afmeldlink (Fase 4)
- maximaal één eerste mail per bedrijf, en een daglimiet
- twijfel (bijv. eenmanszaak of persoonlijk adres zoals `jan@`) → status **NEEDS_REVIEW** in plaats van
  automatisch mailen (Fase 2 markeert dit)

## 8. Lead search starten (Fase 2)

Nu al mogelijk: leads handmatig toevoegen via **Lead toevoegen**. De automatische zoekfunctie komt in Fase 2.

## 9. Website generation starten (Fase 3)

Nu al mogelijk: een lead goedkeuren met **Approve**. De status wordt dan `QUALIFIED` en `approved_at` wordt gezet.
De generator in Fase 3 pakt goedgekeurde leads op.

## 10. Outreach starten (Fase 4)

Volgt in Fase 4: e-mail bekijken/bewerken → **Approve & Send**.

## Testen

```bash
# Eenmalig: maak een aparte testdatabase aan (tests weigeren te draaien op een database zonder "test" in de naam)
createdb outreach_test
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/outreach_test npm test

npm run typecheck
npm run build
```

De tests dekken onder andere: dedupe, slugs, validatie, statusregels, opt-outs (adres en domein), de
één-mail-garantie, de berekening van verkoop en omzet, settings en sessie-ondertekening.
