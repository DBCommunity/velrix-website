# Local Website Outreach

Systeem om lokale bedrijven zonder (goede) website te vinden, er een demo-website voor te maken en ze één keer
persoonlijk te mailen, met een dashboard dat alles bijhoudt.

> **Status: Fase 5 klaar.** Dashboard, lead finder en scoring, AI-websitegenerator met QA en preview,
> verkoopmail met "Approve & Send", en tracking, verkooppipeline en analytics werken. Fase 6 (polish, security,
> testing, documentatie) volgt.

| Fase | Inhoud | Status |
|---|---|---|
| 1 | Projectopzet, database, dashboard, company model, opt-outs, settings, login | ✅ |
| 2 | Lead finder, website-checker, lead scoring, compliance-classificatie | ✅ |
| 3 | AI-websitegenerator, QA, preview-deployment | ✅ |
| 4 | E-mailgenerator, Resend, "Approve & Send" | ✅ |
| 5 | Tracking, analytics, sales pipeline | ✅ |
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
│   └── services/
│       ├── lead-finder/       # google-places.service, lead-normalizer, lead-deduplicator,
│       │                      # lead-scorer, cost, demo-data, lead-finder.service (orkestratie)
│       ├── website-checker/   # safe-fetch (SSRF/timeout), website-checker.service, website-score, email-extractor
│       ├── website-generator/ # profiles, content-schema, content-generator (Claude/demo), render,
│       │                      # qa, browser-qa, website-generator.service (orkestratie)
│       ├── email/             # compose (verkoopmail), providers (Resend/demo), outreach.service
│       ├── tracking/          # kliks, opens (optioneel), Resend-webhooks, reacties, verkoop
│       ├── compliance/        # contact-classifier (SAFE_TO_REVIEW / NEEDS_REVIEW / DO_NOT_CONTACT / WEBSITE_ONLY)
│       └── util/              # retry (exponential backoff), batch (concurrency)
├── database/
│   ├── migrations/        # 001_init … 005_tracking_pipeline.sql
│   ├── repositories/      # Alle databasequeries (companies, settings, optOuts, stats, activity, discovery)
│   ├── migrate.ts         # npm run db:migrate
│   └── seed.ts            # npm run db:seed (optionele demo-data op example.com)
├── website-generator/     # verwijzing naar lib/services/website-generator
├── templates/             # verwijzing naar profiles.ts / render.ts
├── email/                 # verwijzing naar lib/services/email
├── analytics/             # verwijzing naar repositories/analytics.ts
├── services/              # Orkestratie generator/e-mail (vanaf Fase 3)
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

`db:seed` werkt alleen met `DEMO_MODE=true`. Alle demo-data (seed en demo-zoekacties) weer verwijderen:
`npm run db:seed -- --clear`.

## 2. Environment variables

| Variabele | Nodig vanaf | Uitleg |
|---|---|---|
| `DATABASE_URL` | Fase 1 | Postgres-connectiestring |
| `DATABASE_SSL` | Fase 1 | `true` voor Supabase/gehoste databases |
| `ADMIN_PASSWORD` | Fase 1 | Wachtwoord voor het dashboard (min. 8, liefst 12+ tekens) |
| `SESSION_SECRET` | Fase 1 | Min. 32 tekens. Genereer met `openssl rand -hex 32` |
| `APP_BASE_URL` | Fase 1 | Publieke URL van het dashboard |
| `GOOGLE_PLACES_API_KEY` | Fase 2 | Bedrijven zoeken (alleen server-side) |
| `DEMO_MODE` | Fase 2 | `true` = nep-dataset voor lokaal ontwikkelen |
| `ANTHROPIC_API_KEY` | Fase 3 | Websiteteksten laten schrijven door Claude |
| `PREVIEW_BASE_URL` | Fase 3 | Optioneel eigen preview-domein, bijv. `https://demo.jouwdomein.nl` |
| `QA_BROWSER` | Fase 3 | `false` = browsercontrole overslaan |
| `RESEND_API_KEY` | Fase 4 | E-mail versturen via Resend |
| `RESEND_WEBHOOK_SECRET` | Fase 5 | Handtekening van Resend-webhooks controleren |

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
  automatisch mailen (de classificatie `NEEDS_REVIEW` uit Fase 2)

## 8. Lead search starten

Dashboard → **Lead finder** (`/dashboard/leads/discover`). Zie **Fase 2 setup** hieronder.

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

---

# FASE 2 SETUP: lead finder, website-checker en lead scoring

Fase 2 doet alleen **FIND → CHECK → SCORE → STORE → DISPLAY**. Er worden geen websites gegenereerd en geen e-mails
verstuurd.

## Hoe het werkt

1. **Zoeken:** voor elke categorie één Text Search in Google Places, rond de ingestelde locatie.
   - Bedrijven verder weg dan de radius worden achteraf weggefilterd.
   - Permanent gesloten bedrijven worden overgeslagen.
2. **Normaliseren:**
   - naam, adres, postcode, plaats en categorie
   - telefoon, omgezet naar E.164 (bijv. `+31201234567`)
   - website, zonder `utm_*`-parameters
   - Place ID, Maps-URL, rating, aantal reviews en openingstijden
3. **Ontdubbelen,** in deze volgorde:
   1. Google Place ID (uniek in de database)
   2. telefoonnummer
   3. website-domein (niet voor gedeelde domeinen zoals facebook.com of wixsite.com)
   4. naam + postcode/plaats

   Bestaande leads worden overgeslagen vóórdat hun website bezocht wordt. Dat kost dus niets.
4. **Website-check:** per bedrijf één bezoek aan de homepage. Alleen als daar geen e-mailadres staat, wordt ook de
   contactpagina bezocht.
   - Er is een timeout van 10 seconden, een maximale paginagrootte en een limiet van 5 redirects.
   - Interne en privé-IP-adressen worden geblokkeerd (SSRF-bescherming).
5. **Scoren en classificeren**, waarna alles in `companies` wordt opgeslagen.

De verwerking loopt in batches van **10 bedrijven tegelijk**.
- Het dashboard roept steeds de volgende batch aan, zodat je de voortgang live ziet.
- Dit werkt ook op serverless hosting, en een onderbroken zoekactie kun je hervatten.
- Een mislukt bedrijf krijgt nog één poging en wordt daarna als fout gelogd. De rest van de batch loopt gewoon door.
- Fouten van de Google API (429/5xx) worden opnieuw geprobeerd met exponential backoff. Een `Retry-After` wordt
  gerespecteerd.

## Websitescore (0-100)

Vaste punten per check, samen precies 100:

| Check | Punten | | Check | Punten |
|---|---|---|---|---|
| HTTPS | 10 | | Openingstijden | 5 |
| Mobiele viewport | 12 | | Diensten/prijzen | 5 |
| Responsive CSS/framework | 6 | | Meerdere pagina's | 7 |
| Title | 5 | | Laadsnelheid | 8 |
| Meta description | 5 | | Moderne techniek | 8 |
| H1 | 3 | | SEO-basis (lang, canonical/OG) | 4 |
| Contactmogelijkheden | 10 | | Geen technische fouten | 4 |
| Duidelijke CTA | 8 | | | |

**Aftrekposten:**
- copyright-jaar 4 of meer jaar oud: −10
- gratis subdomein (wixsite e.d.): −5
- placeholder- of geparkeerde pagina: maximaal 10 punten

**Situaties:**
- geen website → 0
- alleen social media → 5
- onbereikbaar of HTTP-fout → 0 (*broken*)

**Banden:** 90-100 uitstekend · 75-89 goed · 50-74 matig · 25-49 slecht/verouderd · 0-24 geen of vrijwel geen website.

Vanaf **70** geldt een site als professioneel. Zo'n bedrijf krijgt status `SKIPPED` met reden
`Skipped - existing website` en wordt niet benaderd. Bij elke lead zie je per check wat er gevonden is.

## Lead score (0-100)

| Regel | Punten |
|---|---|
| Geen website | +40 |
| Alleen social media / website werkt niet | +35 |
| Website < 25 / 25-49 / 50-69 | +30 / +22 / +10 |
| Publiek zakelijk e-mailadres (anders: +5) | +15 |
| ≥ 100 / ≥ 25 / ≥ 5 reviews | +12 / +8 / +4 |
| Beoordeling ≥ 4.0 | +5 |
| Duidelijke commerciële dienstverlening (categorie) | +10 |
| Lokaal (binnen de radius) | +5 |
| Telefoonnummer beschikbaar | +10 |
| Adres + openingstijden bekend | +5 |
| Goede bestaande website | −50 |
| (Tijdelijk) gesloten | −30 |
| Geen contactinformatie | −15 |
| Al eerder benaderd | −40 |
| Opt-out | score = 0 |

Bij elke lead worden alle redenen met hun punten opgeslagen (`lead_score_reasons`) en getoond.

## Contact-classificatie (compliance)

| Classificatie | Wanneer |
|---|---|
| `DO_NOT_CONTACT` | Adres of domein staat op de afmeldlijst |
| `WEBSITE_ONLY` | Geen publiek zakelijk e-mailadres gevonden |
| `NEEDS_REVIEW` | Persoonlijk adres (`jan@`, `naam.achternaam@`), consumentenprovider (gmail, ziggo…), **eenmanszaak**, **rechtsvorm onbekend**, of al eerder benaderd |
| `SAFE_TO_REVIEW` | Algemeen adres (`info@`, `contact@`, `sales@`, `office@`…) van een bedrijf waarvan de rechtsvorm vaststaat (B.V., N.V., vof, stichting…) |

`SAFE_TO_REVIEW` betekent níet dat er automatisch gemaild wordt. Verzenden vraagt in Fase 4 altijd jouw goedkeuring.

De rechtsvorm wordt alleen herkend als die letterlijk in de bedrijfsnaam of op de website staat (bijv. "B.V.").
Controleer het KvK-register en zet de rechtsvorm dan zelf bij de lead. De classificatie wordt meteen herberekend.

E-mailadressen komen uitsluitend van de eigen website van het bedrijf. De pagina-URL wordt als bron opgeslagen.
Google Places geeft zelf geen e-mailadressen. Bedrijven **zonder website** hebben dus bijna altijd `WEBSITE_ONLY`.
Een publiek zakelijk adres van zo'n bedrijf (bijv. uit hun Google-profiel of KvK-uittreksel) kun je zelf toevoegen,
mét bron.

## 1. Google Cloud-project

1. Ga naar <https://console.cloud.google.com/> en maak een nieuw project aan, bijv. `local-outreach`.
2. Koppel een **billing account** (verplicht voor Places, ook binnen de gratis tegoeden).
3. Zet meteen een **budget alert**: *Billing → Budgets & alerts*, bijv. €10 per maand met meldingen op 50/90/100%.

## 2. Places API activeren

*APIs & Services → Library* → zoek **"Places API (New)"** (`places.googleapis.com`) → **Enable**.

Dat is de **enige** API die nodig is.
- De oude "Places API" (legacy), de Geocoding API, de Maps JavaScript API en de Maps Embed API zijn niet nodig.
- De locatie (bijv. "Weesp, Nederland") wordt ook via Places Text Search opgezocht. Dat gebeurt één keer; daarna
  worden de coördinaten bewaard in settings.

## 3. API-key maken en beveiligen

*APIs & Services → Credentials → Create credentials → API key*, daarna **Edit API key**:

- **API restrictions → Restrict key → alleen "Places API (New)"** aanvinken. Dit is de belangrijkste instelling.
- **Application restrictions:**
  - Draait de app op een server met een vast IP-adres: kies *IP addresses* en vul dat IP in.
  - Op Vercel (wisselende IP's) kan dat niet. Laat het dan op *None* staan en vertrouw op de API-restrictie, de
    quota en het budget. De key komt nooit in de browser.
  - Kies **niet** *HTTP referrers*: dat werkt niet voor server-side aanroepen.
- **Quota als harde rem:** *APIs & Services → Places API (New) → Quotas* en verlaag "Text Search requests per day",
  bijv. naar 500. Ook bij een bug kun je dan nooit meer verbruiken.
- Geef de key een herkenbare naam, bijv. `outreach-server`, en roteer hem als je denkt dat hij gelekt is.

De key wordt alleen server-side gebruikt (`lib/services/lead-finder/google-places.service.ts`). Hij gaat mee in de
header `X-Goog-Api-Key`, nooit in een URL. Hij heeft géén `NEXT_PUBLIC_`-prefix en komt dus nooit in de
frontend-bundel.

## 4. `.env.local` configureren

```bash
GOOGLE_PLACES_API_KEY=AIza...   # je key
DEMO_MODE=false
```

Op Vercel: *Settings → Environment Variables*, alleen voor Production (en eventueel Preview).

## 5. Database-migratie

```bash
npm run db:migrate
```

Dit voert `002_lead_finder.sql` uit:
- **companies** krijgt er kolommen bij: `website_check_status`, `website_check_reason`, `lead_score_reasons`,
  `contact_classification` (+ redenen), `legal_form`, `business_status`, `distance_km`, `website_domain`,
  `phone_normalized`, `discovery_run_id` en `last_checked_at`, met indexen op e-mail, domein, telefoon, lead score,
  status en classificatie. `google_place_id` was al uniek.
- **settings** krijgt `max_leads_per_search`, `max_website_checks_per_run` en `places_cost_per_1000_usd`. De
  standaardlocatie wordt **Weesp, Nederland**.
- Er komen twee nieuwe tabellen bij: `discovery_runs` (zoekacties met tellingen) en `discovery_candidates`
  (wachtrij per zoekactie).

Bestaande data blijft behouden.

## 6. Demo mode

```bash
DEMO_MODE=true npm run dev
```

- De lead finder gebruikt een nep-dataset van ~20 bedrijven rond Weesp. Daar zitten alle varianten in: geen site,
  slechte site, kapotte site, timeout, geparkeerd, alleen social, goede site, gesloten, buiten de radius en een
  duplicaat.
- De demo-websites komen uit het geheugen; er wordt niets op internet opgevraagd.
- Alles heet `[DEMO] …`, heeft `source = 'demo'`, en gebruikt `example.com`-adressen en fictieve 020 000-nummers.
- Met `DEMO_MODE=false` weigert de code hard om demo-data te importeren, op drie plekken: de demo-client, de import
  en de seed.
- Opruimen: `npm run db:seed -- --clear`.

## 7. Een echte zoekopdracht

1. Zet `DEMO_MODE=false` en `GOOGLE_PLACES_API_KEY`, en start de app.
2. Controleer onder **Instellingen** de locatie, radius, categorieën en kostenlimieten.
3. **Lead finder** → kies een locatie, radius, categorie (begin met één!) en max resultaten → bekijk de
   kostenschatting → **Zoek bedrijven**.
4. Je ziet live: gevonden, nieuw, duplicates, geen website, slechte website, goede website, needs review en fouten.
   Daarna verschijnt "Search completed".
5. De resultaten zijn gesorteerd op lead score, met snelfilters: geen website, slechte website, score > 80 en > 60,
   Needs review, Safe to review, Do not contact en geen e-mail.
6. Open een lead voor de volledige analyse. Met **Website (opnieuw) controleren** doe je een nieuwe check.

API (alleen met login):

| Route | Doel |
|---|---|
| `POST /api/leads/discover` | Zoekactie starten `{ location, radius_km, category?, max_results }` |
| `POST /api/leads/discover/:runId/step` | Volgende batch (10) verwerken |
| `POST /api/leads/discover/:runId/cancel` | Stoppen |
| `GET /api/leads/discover/status?runId=` | Voortgang + fouten |
| `GET /api/leads/discover/estimate` | Kostenschatting |
| `POST /api/leads/:id/check-website` | Eén website (opnieuw) controleren + herscoren |
| `POST /api/leads/check-websites` | Batch `{ ids?, limit? }`, standaard alle nog niet gecontroleerde |

## 8. Kostenbeheersing

**In de app:**
- `MAX_LEADS_PER_SEARCH` (standaard 100, max. 500): een hogere aanvraag wordt geweigerd.
- `MAX_WEBSITE_CHECKS_PER_RUN` (standaard 100): de rest wordt gemarkeerd als "niet gecontroleerd" en kan later via
  de batch-route gecontroleerd worden.
- Er kan maar één zoekactie tegelijk lopen.
- Bestaande leads worden overgeslagen vóór de website-check.
- Website-checks kosten geen API-geld; alleen de Places-requests kosten geld.

**Wat een zoekactie kost:** Google rekent per request, met max. 20 resultaten per request en max. 60 per zoekterm.
- Alle categorieën (18) × 100 resultaten = **18 requests** (+1 voor de locatie bij de eerste keer).
- Eén categorie × 60 resultaten = **3 requests**.
- Het dashboard toont vóór het zoeken het verwachte aantal requests en de geschatte kosten.

**Prijs:** de opgevraagde velden (website, telefoon, rating, openingstijden) vallen onder Google's SKU
**Text Search Enterprise**. Die kost ca. **$35 per 1.000 requests**, met ca. **1.000 gratis requests per maand** voor
die SKU. Controleer de actuele prijs op <https://developers.google.com/maps/billing-and-pricing/pricing> en pas
*Instellingen → Prijs per 1.000 Places-requests* aan.

Met de standaardinstellingen kost een volledige zoekactie dus ongeveer **$0,65**, en valt hij binnen het gratis
tegoed zolang je onder ~50 zoekacties per maand blijft.

---

# FASE 3 SETUP: AI-websitegenerator, QA en preview

## Hoe het werkt

1. Jij klikt bij een lead op **Approve & maak website** (of later **Opnieuw genereren**).
2. **Voorwaarden:** de lead is goedgekeurd, staat niet op de afmeldlijst, heeft geen professionele website, heeft
   geen status SOLD/REJECTED/SKIPPED en is geen demo-lead buiten demo-modus. De daglimiet is nog niet bereikt.
3. **Claude schrijft alleen de teksten**, als gevalideerde JSON (`content-schema.ts`):
   - meta-titel en -description, hero, over ons, diensten, "waarom wij" en afsluiting
   - een stijlkeuze uit de toegestane opties

   Claude krijgt alleen echte gegevens: naam, branche, plaats, beschrijving, titel/description van de oude site en
   Google-beoordeling. Model `claude-opus-5-5` (instelbaar), effort `medium`. Bij een weigering door de
   veiligheidsfilters probeert de API automatisch een ander model (`fallbacks: "default"`).
4. **Feiten komen nooit van de AI.** Naam, telefoon, e-mail, adres, openingstijden, beoordeling en Maps-link worden
   rechtstreeks uit de database gerenderd. Secties zonder echte data (geen openingstijden of reviews) vallen weg.
   Er worden geen reviews verzonnen: alleen het echte Google-cijfer met een link naar Google.
5. **Elke branche krijgt een eigen site**, op basis van het branche-profiel (`profiles.ts`), dus niet één template:
   - eigen secties en volgorde (een restaurant: sfeer, openingstijden en reserveren; een garage: diensten en
     afspraak; een rijschool: proefles; vaklieden: offerte)
   - een eigen CTA en eigen kleurpaletten, lettertypes en layouts
   - per bedrijf een vaste maar andere variant
6. **Techniek van de gegenereerde site:**
   - één HTML-bestand met inline CSS, zonder externe scripts, fonts, iframes of foto's (geen gekopieerd beeld)
   - responsive met een vaste belknop op mobiel
   - SEO-basis met LocalBusiness-structured data
   - korte animaties die uit gaan bij `prefers-reduced-motion`
7. **Automatische kwaliteitscontrole** (`qa.ts` + `browser-qa.ts`):

   | Check | Bij falen |
   |---|---|
   | Geen verzonnen claims: jaartallen, "sinds", jaren ervaring, prijzen, %, keurmerken (BOVAG e.d.), garanties, superlatieven, aantallen klanten, citaten, contactgegevens in de tekst | AI repareert |
   | Geen placeholders (lorem ipsum, `[naam]`, TODO…) | AI repareert |
   | Bedrijfsnaam, telefoon (`tel:`), e-mail, adres, openingstijden en beoordeling exact gelijk aan de database | Handmatig |
   | Geen kapotte links of ankers; alleen toegestane externe domeinen | Handmatig |
   | Duidelijke CTA's, SEO-basis, mobiele viewport, compacte pagina, geen externe bronnen | Handmatig/AI |
   | Websitescore ≥ 75 volgens de website-checker uit Fase 2 | Handmatig |
   | Browser (Playwright): geen console errors of mislukte requests, geen horizontaal scrollen op 390 px en 1366 px, hoofdtekst zichtbaar boven de vouw, laadtijd | Handmatig |
   | HTTPS (verplicht in productie, lokaal een waarschuwing) | Handmatig |

8. **Bij falen:**
   - Tekstproblemen worden **automatisch gerepareerd**: Claude krijgt de exacte bevindingen terug, maximaal 3 keer.
   - Lukt het daarna nog niet, of is het geen tekstprobleem: de website-status wordt `needs_review` en de lead
     `NEEDS_REVIEW` met de reden. **Er wordt dan niets gepubliceerd** (en dus later niets gemaild).
   - Een eerder gepubliceerde versie blijft online als een nieuwe versie faalt. De link kan immers al gemaild zijn.
9. **Bij succes:**
   - website-status `published`
   - publieke preview op `<APP_BASE_URL>/demo/<bedrijf>-<code>`, of `<PREVIEW_BASE_URL>/<bedrijf>-<code>`
   - lead-status `WEBSITE_READY`

   De willekeurige code voorkomt dat iemand previews van andere bedrijven kan raden. Bij opnieuw genereren blijft
   de link hetzelfde.

**De preview:**
- bereikbaar zonder login, met `noindex` (komt niet in Google)
- strikte Content-Security-Policy, en geen JavaScript nodig
- een balk bovenaan: "Voorbeeldwebsite … vrijblijvend gemaakt door <jouw bedrijfsnaam>"

**Afzonderlijk publiceren:** met **Download HTML** krijg je de site als één bestand, zonder voorbeeldbalk en zonder
noindex. Dat kun je na verkoop overal hosten (Vercel, Netlify, elke webhosting) of op het eigen domein van de klant
zetten.

## 1. Claude API-key

1. Ga naar <https://console.anthropic.com/> → *API Keys* → **Create Key**, bijv. met de naam `outreach-server`.
2. Zet een **spend limit** onder *Plans & Billing → Limits*, bijv. $10 per maand.
3. Zet `ANTHROPIC_API_KEY=sk-ant-...` in `.env.local`, en op Vercel als environment variable. De key wordt alleen
   server-side gebruikt.

## 2. Migratie

```bash
npm run db:migrate   # 003_website_generator.sql
```

Dit voegt aan `websites` toe: `html`, `generator`, `model`, tokens, `generation_ms` en `qa_passed`, plus een
garantie dat er per bedrijf maar één actieve website is. Aan `settings` worden `ai_model` en
`max_generations_per_day` toegevoegd. Daarnaast komt er een nieuwe tabel `generation_events`, voor de daglimiet en
het verbruik.

## 3. Preview-domein (optioneel)

Standaard staan previews op `https://<dashboard-domein>/demo/<slug>`. Wil je een eigen domein, bijv.
`demo.jouwdomein.nl`:

1. Vercel → Project → *Settings → Domains* → voeg `demo.jouwdomein.nl` toe (hetzelfde project) en zet de CNAME.
2. Zet `PREVIEW_BASE_URL=https://demo.jouwdomein.nl`.

Op dat domein is alleen `/<slug>` bereikbaar, dus geen dashboard of API. HTTPS regelt Vercel automatisch.

## 4. Demo-modus

`DEMO_MODE=true` gebruikt een tekstgenerator zonder AI. Die is gratis en deterministisch, en is bedoeld om de flow
te testen. Echte teksten komen alleen van Claude.

## 5. Kosten en limieten

- **Daglimiet:** standaard maximaal **20 AI-generaties per dag**, in te stellen onder *Instellingen →
  Websitegenerator*. Elke poging telt mee, ook reparaties.
- **Verbruik:** het tokenverbruik per website staat bij de lead.
- **Schatting:** één generatie met Claude Opus 5.5 ($4 / $20 per miljoen input/output-tokens) gebruikt naar
  verwachting enkele duizenden tokens. Dat is ongeveer **$0,05-0,15 per website**, en meer als er reparaties nodig
  zijn. Dit is een schatting; het werkelijke verbruik zie je per website in het dashboard.
- **Browsercontrole:** Playwright draait waar een browser beschikbaar is (lokaal, een eigen server). Op Vercel is
  die er niet; daar wordt de browsercontrole overgeslagen en als waarschuwing gemeld. Alle overige checks blijven
  verplicht.

---

# FASE 4 SETUP: verkoopmail en Approve & Send

## Hoe het werkt

1. Bij een lead met een **gepubliceerde website** klik je op **E-mail opstellen**.
2. Het systeem schrijft een persoonlijke mail, **zonder AI**. Daardoor is er geen kans op verzonnen claims en zijn
   er geen kosten. Alles komt uit echte gegevens:
   - **Onderwerp:** "Ik heb alvast een nieuwe website voor [BEDRIJFSNAAM] gemaakt".
   - **Hoe je het bedrijf vond:** "op Google Maps" alleen als het echt via Google Places gevonden is.
   - **De situatie**, uit de website-check van Fase 2:
     - geen website
     - alleen Instagram/Facebook
     - website onbereikbaar
     - of de concrete gemeten problemen, zoals "werkt niet goed op mobiel" en "geen duidelijke knop om contact op te
       nemen".
   - **De voorbeeldlink**, plus 2-3 onderdelen die echt in hún site zitten: de juiste CTA voor de branche, hun
     Google-beoordeling en hun openingstijden.
   - **"De volledige website kan voor €200 worden overgenomen."** Dat is de prijs uit Instellingen, met "eenmalig"
     erbij. Hosting wordt eerlijk benoemd: óf als aparte, optionele dienst met prijs (Instellingen), óf met de
     opmerking dat hosting nodig is.
   - "Geen verplichting natuurlijk …", en jouw ondertekening (naam, bedrijf, e-mail, telefoon).
   - Een paar varianten in de formulering, zodat niet elke mail identiek is.
3. Je kunt **onderwerp en tekst bewerken**. Bij opslaan wordt gecontroleerd dat de voorbeeldlink er nog in staat en
   dat er geen placeholders in zitten.
4. **Elke mail krijgt automatisch een footer die je niet kunt verwijderen:** bedrijfsnaam, vestigingsadres,
   KvK-nummer en een persoonlijke **afmeldlink**. Daarnaast krijgt hij de headers `List-Unsubscribe` en
   `List-Unsubscribe-Post`, zodat Gmail en Outlook een afmeldknop tonen.
5. Klik je op **Approve & Send**, dan wordt alles op de server opnieuw gecontroleerd:

   | Controle | Blokkeert |
   |---|---|
   | Website gepubliceerd en door de QA | ✓ |
   | Publiek zakelijk e-mailadres mét bron | ✓ |
   | Niet op de afmeldlijst (adres of domein), ook als dat ná het opstellen gebeurde | ✓ |
   | Classificatie `SAFE_TO_REVIEW`; `NEEDS_REVIEW` alleen met vinkje + notitie van wat je gecontroleerd hebt (wordt vastgelegd) | ✓ |
   | Nog niet eerder benaderd | ✓ |
   | Concept gericht aan het huidige e-mailadres | ✓ |
   | Afzendergegevens compleet: naam, adres, bedrijfsnaam, KvK, vestigingsadres | ✓ |
   | Dagelijkse limiet (standaard 10, onder Instellingen) | ✓ |
   | Geen demo-data of testdomein (buiten DEMO_MODE) | ✓ |

6. **Versturen** gaat via Resend, met een idempotency key per mail.
   - Dubbel klikken, twee tabbladen of een time-out leveren nooit twee mails op (getest met gelijktijdige klikken).
     Daarnaast staat de database maximaal één actieve eerste mail per bedrijf toe.
   - **Tijdelijke fout** (rate limit, storing): de mail blijft in de wachtrij en je kunt het later opnieuw proberen.
   - **Definitieve fout** (ongeldig adres, domein niet geverifieerd): de mail wordt gemarkeerd als mislukt en de
     lead krijgt `NEEDS_REVIEW`.
7. **Na verzending:** de lead krijgt status `EMAIL_SENT`. In de wachtrij (**E-mail** in het menu) zie je alle
   concepten en verzonden mails, en "Vandaag verstuurd: x / limiet".
8. **Opnieuw mailen** kan alleen met **Opnieuw activeren**. Daarvoor is een reden verplicht en die wordt
   vastgelegd. Voor bedrijven op de afmeldlijst kan het nooit.
9. **Afmelden:** de link in de mail opent `/u/<token>`, een publieke pagina met een bevestigingsknop. Zo kunnen
   linkscanners van mailservers niemand per ongeluk afmelden. Mailprogramma's met de afmeldknop melden direct af.
   Het adres komt op de afmeldlijst, de lead wordt `DO_NOT_CONTACT` (score 0) en heractiveren kan niet meer.

`DEMO_MODE=true` verstuurt **nooit** echt; het systeem logt alleen. Het dashboard toont dan "DEMO (niet echt
verstuurd)".

## 1. Resend-account en eigen domein

1. Maak een account op <https://resend.com>.
2. *Domains → Add Domain*: gebruik bij voorkeur een **subdomein**, bijv. `mail.jouwdomein.nl`, zodat de reputatie
   van je hoofddomein beschermd blijft. Kies als regio **EU (Ireland)**.
3. Zet bij je DNS-provider precies de records die Resend toont:
   - **SPF**: TXT-record (en MX) op het verzend-subdomein, `v=spf1 include:amazonses.com ~all`
   - **DKIM**: TXT-record `resend._domainkey…` met de publieke sleutel
   - **DMARC** (zelf toevoegen): TXT op `_dmarc.jouwdomein.nl`. Begin met
     `v=DMARC1; p=none; rua=mailto:dmarc@jouwdomein.nl`. Ga na een paar weken zonder problemen naar
     `p=quarantine`.
4. Wacht tot Resend het domein als **Verified** toont.
5. *API Keys → Create*, met permissie **Sending access** en alleen voor dit domein. Zet de key als `RESEND_API_KEY`
   in `.env.local` en op Vercel.

## 2. Instellingen invullen

Vul onder **Instellingen → Afzender & e-mail** in:
- naam afzender
- afzenderadres op het geverifieerde domein, bijv. `daniel@mail.jouwdomein.nl`
- reply-to, het adres waar antwoorden binnenkomen
- bedrijfsnaam, telefoon, **KvK-nummer** en **vestigingsadres**

Zonder deze gegevens wordt er niets verstuurd. In Nederland zijn identificatie en KvK-nummer verplicht op zakelijke
communicatie.

## 3. Migratie

```bash
npm run db:migrate   # 004_email_outreach.sql
```

Dit voegt aan `outreach` toe: `html`, `from_address`, `attempts`, `sending_started_at`, `review_confirmed_at`,
`review_note` en `unsubscribed_at`. Ook een gebouncede mail telt nu mee voor de regel "maximaal één eerste mail".

## 4. Rustig opbouwen (deliverability)

- Begin met de standaardlimiet van **10 per dag**, en verhoog pas na een paar weken zonder klachten of bounces.
- Antwoord snel op reacties en verwerk afmeldingen direct. Afmeldingen via de link gaan automatisch.
- Controleer per mail of de situatie klopt. Je ziet de exacte tekst vóór verzending.

## Juridisch (samenvatting, geen juridisch advies)

Ongevraagde commerciële e-mail aan **rechtspersonen** via een algemeen zakelijk adres is in Nederland onder
voorwaarden toegestaan: herkenbare afzender, identificatie en een werkende afmeldmogelijkheid. Voor **eenmanszaken
en natuurlijke personen** is in principe vooraf toestemming nodig (art. 11.7 Telecommunicatiewet). Daarom komt een
lead alleen zonder extra stap door de controle bij een algemeen adres van een vastgestelde rechtspersoon. In alle
andere gevallen (`NEEDS_REVIEW`) moet jij expliciet bevestigen wat je gecontroleerd hebt.

---

# FASE 5 SETUP: tracking, pipeline en analytics

## Wat er gemeten wordt

| Gebeurtenis | Hoe | Effect |
|---|---|---|
| **Klik op de voorbeeldlink** | Eigen doorverwijzing `/r/<token>`. In de HTML-mail blijft de zichtbare link de preview-URL; alleen de `href` loopt via de redirect. De platte-tekstversie bevat geen tracking. | `clicked` en de klikteller; de lead gaat automatisch naar **CLICKED** |
| **Linkscanners** (Outlook Safe Links, Proofpoint, Mimecast, Barracuda, …) | Herkend aan de user-agent, aan HEAD-verzoeken en aan kliks binnen 20 seconden na verzending | Wel gelogd (`suspected_bot`), telt **niet** als klik |
| **Afgeleverd** | Resend-webhook `email.delivered` | `delivered_at` |
| **Bounce** | Resend-webhook `email.bounced` | Mail `bounced`. Bij een harde bounce gaat het adres op de afmeldlijst. De lead krijgt **NEEDS_REVIEW** |
| **Spamklacht** | Resend-webhook `email.complained` | Op de afmeldlijst; lead **REJECTED** |
| **Open** | Optionele trackingpixel `/o/<token>.gif`, **standaard uit** | `opened`; lead **OPENED** |
| **Reactie, interesse, geen interesse** | Knoppen in de Pipeline of op de lead-pagina | **REPLIED**, **INTERESTED** of **REJECTED** (optioneel ook op de afmeldlijst) |
| **Verkoop** | "Verkocht…": prijs (standaard €200) en optioneel onderhoud/hosting per maand of jaar | **SOLD**; eenmalige omzet en terugkerende omzet (MRR) |

**Regels voor de automatische stappen:**
- Ze gaan alleen vooruit: een klik zet een lead met status INTERESTED nooit terug naar CLICKED.
- Elke webhook wordt maar één keer verwerkt, op basis van de `svix-id`.
- Zet je een verkoop terug naar een andere status, dan worden de bijbehorende verkopen geannuleerd en klopt de omzet
  weer.

**Waarom open-tracking standaard uit staat:** volgens de Autoriteit Persoonsgegevens vallen trackingpixels in
e-mail onder de cookieregels (art. 11.7a Telecommunicatiewet), en daarvoor is in principe toestemming nodig.
Bovendien laadt Apple Mail pixels automatisch, wat veel valse opens geeft. Kliks meten via een doorverwijzing is
betrouwbaarder. Je kunt beide aan- of uitzetten onder *Instellingen → Afzender & e-mail*.

## Resend-webhook instellen

1. Ga in Resend naar *Webhooks → Add Endpoint*. Vul als URL `https://<jouw-dashboard-domein>/api/webhooks/resend`
   in.
2. Vink de events aan: `email.delivered`, `email.bounced`, `email.complained`, en eventueel `email.opened` en
   `email.clicked`.
3. Kopieer het **Signing Secret** (`whsec_…`) naar `RESEND_WEBHOOK_SECRET`, in `.env.local` en op Vercel.

Zonder geldige handtekening weigert de route elk verzoek. Is het secret niet ingesteld, dan antwoordt de route met
503, zodat Resend het later opnieuw probeert.

## Migratie

```bash
npm run db:migrate   # 005_tracking_pipeline.sql
```

Dit voegt aan `outreach` toe: tellers en `delivered_at`, `bounced_at`, `complained_at` en `reply_note`. Daarnaast
komen er een nieuwe tabel `email_events` (de volledige audit trail), een `billing_interval` op `sales`, en
`track_clicks` (aan) en `track_opens` (uit) in settings.

## Dashboard

- **Pipeline** (`/dashboard/pipeline`): de kolommen zijn Website klaar → Gemaild → Website bekeken → Gereageerd →
  Interesse → Verkocht → Afgewezen. Per kaart zie je wanneer er gemaild is, hoe vaak de website bekeken is, de
  omzet en een eventuele afmelding. De knoppen staan direct op de kaart.
- **Analytics** (`/dashboard/analytics`):
  - kerncijfers: eenmalige omzet, MRR, conversie, response rate, click rate en open rate
  - de funnel van gevonden bedrijf tot verkoop, met conversie per stap
  - een omzetprognose: aantal verkopen × prijs, voor 10, 25, 50 en 100 verkopen
  - e-mailgezondheid: aflevering, bounces, klachten, afmeldingen en gefilterde scannerkliks
  - kosten (Google Places en Claude) tegenover de omzet
  - tabellen per branche en per week
- **Lead-pagina:** het blok *Opvolging* toont aflevering, kliks, opens (als die aan staan), reacties en bounces, met
  dezelfde knoppen.

**Definities:**
- Conversie = verkopen ná een mail ÷ verstuurde mails.
- Verkopen zonder mail (bijvoorbeeld via een telefoontje) tellen wél mee in de omzet, maar niet in de funnel; ze
  worden apart vermeld.
- Omzet op het dashboard = alleen eenmalige verkopen; terugkerende omzet staat er apart als "+ € x/mnd".
