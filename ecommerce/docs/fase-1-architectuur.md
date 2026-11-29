# FASE 1 — Business architecture & implementatieplan

Status: **voorstel, wacht op goedkeuring eigenaar** · Datum: 2026-11-28

Businessmodel: **dropshipping** (geen eigen voorraad), volledig gerund door Claude; eigenaar alleen voor geld/juridisch/accounts.

Doel van deze fase: de technische en operationele infrastructuur ontwerpen waarmee
Claude een DTC-merk (primair VS, secundair CA, USD) zo zelfstandig mogelijk kan bouwen
en runnen — zonder Shopify, zonder grote uitgaven, zonder productkeuze.

---

## 1. Voorgestelde architectuur

```
                       ┌──────────────────────────────────────────────┐
  Klant (mobiel) ───▶  │  STOREFRONT  Next.js (App Router, TypeScript) │
                       │  Home · Product · About · FAQ · Contact        │
                       │  Shipping · Returns · Privacy · Terms          │
                       │  Checkout (→ Stripe) · Order status            │
                       │  Chat-widget (klantenservice-assistent)        │
                       └───────┬───────────────┬───────────────┬───────┘
                               │ API routes    │ events        │ webhook
                ┌──────────────▼───┐   ┌───────▼──────┐  ┌─────▼────────────┐
                │ SUPABASE         │   │ POSTHOG      │  │ STRIPE           │
                │ Postgres + Auth  │   │ analytics,   │  │ Checkout (hosted)│
                │ - catalogus      │   │ funnels,     │  │ Tax (monitoring) │
                │ - orders         │   │ A/B-tests    │  │ Refunds          │
                │ - klanten (min.) │   └──────────────┘  └──────────────────┘
                │ - BUSINESS MEMORY│
                │   research, exp.,│   ┌──────────────┐  ┌──────────────────┐
                │   beslissingen,  │◀──│ RESEND       │  │ LEVERANCIER/3PL  │
                │   budgetledger   │   │ e-mail flows │  │ (fase 3–4 keuze) │
                └───────▲──────────┘   └──────────────┘  └──────────────────┘
                        │
        ┌───────────────┴──────────────────────────────────────────┐
        │ OPERATOR-LAAG (Claude)                                    │
        │ - Claude Code cloud-sessies op de GitHub-repo (bouwen,    │
        │   onderhouden, deployen via PR → Vercel)                  │
        │ - Geplande taken: dagrapport 07:xx, wekelijkse research,  │
        │   wekelijkse contentideeën, e-mailflow-checks             │
        │ - /admin dashboard: orders, P&L, KPI's, budget, approvals │
        │ - Claude API (Haiku 5.5) voor de klantenservice-bot       │
        └───────────────────────────────────────────────────────────┘
```

### Kernkeuzes en waarom

| Onderdeel | Keuze | Waarom | Alternatief |
|---|---|---|---|
| Frontend | **Next.js + TypeScript + Tailwind** | Server-rendering → betere SEO en snellere productpagina's dan de huidige Vite-SPA; API-routes in hetzelfde project | Vite + React (huidige stack) — eenvoudiger, maar zwakker voor SEO |
| Hosting | **Vercel** (Hobby tijdens bouw, **Pro vanaf livegang**) | Git-push = deploy, preview-URL per branch, cron jobs. Let op: Hobby is niet toegestaan voor commercieel gebruik | Cloudflare Workers/Pages (gratis, wél commercieel toegestaan, iets meer configuratie) |
| Database + memory | **Supabase (Postgres)** | Al bekend uit Velrix; RLS-beveiliging; één plek voor orders én bedrijfsgeheugen, zodat Claude met SQL alles kan terugzoeken | Neon + eigen auth |
| Betalingen | **Stripe Checkout (hosted)** | Kaartgegevens komen nooit op onze server (laagste PCI-scope); Apple/Google Pay; refunds via API; Stripe Tax voor US sales-tax-drempels | PayPal als extra betaalmethode later |
| E-mail | **Resend** + eigen flow-engine (cron) | Goedkoop, API-first, Claude kan flows zelf bouwen/testen; geen Shopify-afhankelijkheid | Klaviyo (sterker in marketing, duurder bij groei) |
| Analytics & A/B | **PostHog** (+ Meta/TikTok pixel + server-side conversions zodra ads starten) | Funnels, sessie-replays, feature flags/experimenten in één tool, ruime gratis laag | GA4 (gratis, minder geschikt voor experimenten) |
| Klantenservice | Eigen chat-widget + support-mailbox, antwoorden via **Claude API (Haiku 5.5)** met vaste kennisbank en refund-regels; escalatie naar eigenaar | Volledige controle over regels/escalatie | Gorgias/Zendesk (duur) |
| Fulfilment | **Dropshipping** — geen eigen voorraad. Dropship-leverancier met **VS-magazijn** en API (bijv. CJdropshipping/Zendrop-achtig, keuze in fase 4). Order komt binnen → Claude zet hem automatisch door → leverancier verzendt → tracking terug naar klant | Geen voorraadrisico, klein startbudget; VS-klant verwacht ±3–7 dagen levering | Direct vanuit China (goedkoper, trager, invoerrechten-risico) |
| Code | Nieuwe aparte GitHub-repo voor het merk | Gescheiden van Velrix; schone geschiedenis, eigen secrets | Submap in deze repo (tijdelijk, zoals nu deze docs) |

### Hoe Claude het bedrijf dagelijks bestuurt

1. **Code & website** — Claude werkt in cloud-sessies op de repo, maakt branches/PR's;
   Vercel bouwt automatisch een preview. Productiedeploy = merge naar `main`
   (eerste maanden door jou goedgekeurd; later eventueel automatisch voor kleine, omkeerbare wijzigingen).
2. **Data** — alle operationele data en het "AI memory" staan in Supabase. Claude
   leest/schrijft via de Supabase REST-API met een sleutel die als *environment secret*
   is opgeslagen (nooit in code).
3. **Ritme** — geplande taken (scheduled tasks) starten automatisch sessies:
   - dagelijks ±07:40 NL-tijd: DAILY BUSINESS REPORT → `daily_reports` + e-mail/Notion naar jou;
   - wekelijks: productresearch-update, contentideeën, e-mailflow-analyse;
   - Vercel cron: verlaten-winkelwagen- en post-purchase-mails, tracking-sync.
4. **Interactie** — jij typt "Wat is de status?" → Claude haalt KPI's, open goedkeuringen
   en problemen uit de database en antwoordt.
5. **Goedkeuringen** — tabel `approvals` met statussen (`pending/approved/rejected`).
   Alles boven een limiet wordt daar klaargezet; jij keurt goed in /admin of in de chat.

### Databaseschema (eerste versie, fase 2–3 uitwerken)

- **Operatie:** `products`, `variants`, `orders`, `order_items`, `customers` (alleen naam,
  e-mail, verzendadres — geen kaartdata), `shipments`, `refunds`, `support_tickets`.
- **Financieel:** `budget_ledger` (elke uitgave, categorie, bedrag EUR/USD, wie keurde goed),
  `ad_spend_daily`, `costs_fixed`.
- **Memory:** `research_products` (+ 10 scores en totaalscore), `competitors`, `price_points`,
  `experiments` (hypothese/test/resultaat/besluit), `content_ideas`, `content_results`,
  `campaigns`, `cs_insights`, `product_feedback`, `decisions`, `mistakes`, `playbooks`.
- **Sturing:** `approvals`, `daily_reports`, `settings` (limieten: refund-limiet, dagbudget ads, enz.).

---

## 2. Benodigde tools

| Tool | Doel | Wie maakt account aan | Fase |
|---|---|---|---|
| GitHub (nieuwe repo) | Code, PR's, historie | Jij (of Claude als je toestemming geeft) | 1 |
| Vercel | Hosting/deploy/cron | Jij (koppeling aan GitHub) | 6 |
| Supabase | Database, auth, memory | Jij → geeft Claude service-key via secret | 1–2 |
| Domeinregistrar (Cloudflare) | Domein + DNS + e-mailrouting | Jij (betaling) | 5 |
| Stripe | Betalingen, Tax, refunds | **Jij** (KYC, bankrekening — juridisch/financieel) | 6 |
| Resend | Transactionele + marketing-mail | Jij → API-key als secret | 6–7 |
| PostHog | Analytics, A/B | Jij of Claude | 7 |
| Anthropic Console (API) | Klantenservice-bot | Jij (betaalmethode + uitgavenlimiet) | 9 |
| Support-mailbox (Zoho Mail / Google Workspace) | support@merk.com | Jij | 9 |
| Notion (al gekoppeld) | Optioneel: dagrapport/overzicht voor jou | — | 7 |
| Later: Meta Business, TikTok for Business/Shop, Google Merchant | Ads & kanalen | **Jij** (identiteit/betaling) | 10 |

---

## 3. Maandelijkse kosten (schatting, te verifiëren bij afsluiten)

| Post | Bouwfase (fase 1–9) | Na livegang |
|---|---|---|
| Vercel | €0 (Hobby) | ~$20 (Pro) |
| Supabase | €0 (Free; let op: pauzeert na 1 week inactiviteit — dagelijkse cron voorkomt dat) | €0 → $25 (Pro) bij groei |
| Resend | €0 (3.000 mails/mnd) | €0 → $20 bij >3k mails |
| PostHog | €0 (1M events) | €0 |
| Support-mailbox | €0 | ~€1–7 |
| Claude API klantenservice (Haiku 5.5, $0,10/$0,50 per M tokens) | €0 | ~€1–5 bij ~300 gesprekken/mnd |
| **Totaal vast** | **≈ €0** | **≈ €25–35/mnd** |

Variabele kosten per order (niet in het softwarebudget, wel in de winstberekening):
- Stripe: indicatief ~1,5% + €0,25 (EER-kaarten) / ~3,25% + €0,25 (VS-kaarten) + ~2% valutaconversie
  bij uitbetaling in EUR (te vermijden met een USD-rekening, bijv. Wise). **Exacte tarieven verifiëren.**
- Stripe Tax: alleen kosten zodra we sales tax gaan innen (~0,5% per transactie); drempelmonitoring kan eerder.

## 4. Eenmalige kosten

| Post | Bedrag | Wanneer |
|---|---|---|
| Domein .com (1 jaar) | ~€10–15 | Fase 5 (na merknaamkeuze) |
| Logo, huisstijl, teksten, website | €0 (Claude) | Fase 5–6 |
| Samples (2–4 producten) | €50–200 | Fase 4 — **vereist jouw goedkeuring** |
| Productfoto's/UGC | €0–150 (zelf schieten of creator-ruil) | Fase 8 |
| Optioneel later: USPTO-handelsmerk | ~$350 per klasse | Pas bij bewezen tractie |

## 5. Risico's

| Risico | Impact | Mitigatie |
|---|---|---|
| **VS-invoerrechten / einde de-minimis** (sinds aug. 2025 zijn kleine zendingen niet meer vrijgesteld) | Hogere kosten en vertraging bij pakketten direct uit China | Leverancier met VS-voorraad, of DDP-verzending; duty meenemen in marge-calculatie. Actuele status verifiëren in fase 2 |
| US sales tax (economic nexus per staat) | Registratieplicht na drempel (vaak $100k omzet per staat) | Stripe Tax-monitoring vanaf dag 1; laten bevestigen door adviseur |
| NL-belasting (btw-aangifte, winst) en juridische entiteit | Fout in aangifte | Jouw beslissing + boekhouder; Claude levert exports |
| FTC-regels (verzendbeloftes/Mail Order Rule, nep-reviews, influencer-disclosure), CAN-SPAM, CCPA/staatsprivacywetten | Boetes, claims | Alleen echte reviews, duidelijke disclosures, opt-in e-mail, privacy-/cookiebanner, realistische levertijden |
| ADA/WCAG-toegankelijkheidsclaims (veel voorkomend bij VS-webshops) | Juridische claims | WCAG 2.1 AA als bouwstandaard, automatische a11y-tests |
| Productaansprakelijkheid / Prop 65 / CPSIA | Claims | Geen kinderproducten, geen elektronica met accu's in eerste fase, leveranciersdocumentatie vragen |
| Leveranciersbetrouwbaarheid | Vertraging, slechte kwaliteit, refunds | Samples testen, 2 leveranciers vergelijken, kleine eerste batch |
| Stripe-account bevroren (hoge refunds/chargebacks, nieuwe merchant) | Cashflow stopt | Duidelijk beleid, snelle CS, tracking delen, reserve aanhouden |
| Budget (€1.000) is klein | Te weinig data uit ads | Organische content eerst, ads pas met gevalideerde pagina; strikt ledger |
| Claude-beperkingen | Geen eigen identiteit/betaalmiddel; social platforms (TikTok/IG) zijn beperkt automatisch te doorzoeken; ad-API's vereisen app-review | Jij beheert accounts en betaalkaart; research via publieke bronnen; ads semi-handmatig tot API-toegang er is |
| Beveiliging (secrets, klantdata, prompt-injectie via webpagina's/klantmails) | Datalek, misbruik | Secrets alleen in environment storage, minimale PII, CS-bot zonder rechten om geld te bewegen boven limiet |

## 6. Wat Claude zelfstandig kan uitvoeren

- Volledige codebase, website, admin-dashboard, e-mailtemplates en flows bouwen en onderhouden.
- Databaseschema, migraties, memory-structuur, dagrapporten, KPI-berekeningen, P&L per order.
- Markt- en productresearch via webbronnen; scoring (0–100) en documentatie van ≥20 producten.
- Merknamen bedenken + domein/social/handelsmerk-vooronderzoek; logo (SVG), palet, typografie, copy.
- Contentengine: hooks, scripts, captions, UGC-briefs, wekelijkse ideeën; analyse van resultaten.
- Klantenservice-assistent bouwen en (binnen regels) antwoorden; refunds tot de ingestelde limiet.
- A/B-tests opzetten en evalueren; conversie-optimalisatie.
- Alle uitgaven registreren in de budgetledger en goedkeuringsverzoeken klaarzetten.

## 7. Waarvoor jouw goedkeuring nodig blijft

- Elke uitgave (voorstel: limiet **€25 per uitgave zonder vraag, binnen budgetcategorie**; daarboven vragen).
- Accounts met identiteit/KYC/betaling: Stripe, bank/USD-rekening, ad-accounts, domeinaankoop, API-billing.
- Juridische entiteit, voorwaarden accepteren, fiscale keuzes, handelsmerkregistratie.
- Leverancier definitief contracteren; voorraad bestellen; samples bestellen.
- Definitieve productkeuze en merknaam.
- Start van elke advertentiecampagne en het daglimiet.
- Refunds boven de limiet (voorstel: **$40** of >1 refund per klant).
- Merge naar productie in de eerste maanden.

## 8. Eerste 7 concrete stappen (na goedkeuring)

1. **Repo & fundament** — nieuwe repo (of submap) met mapstructuur (`/app /components /lib /database
   /analytics /automation /content /products /emails /docs`), `CLAUDE.md`, beslissingslog en budgetledger. *Kosten: €0.*
2. **Business memory** — Supabase-project + SQL-schema (memory, ledger, approvals, settings) met RLS;
   jij maakt het project aan en zet de service-key als secret. *Kosten: €0.*
3. **Budget & regels vastleggen** — budgetverdeling en limieten (uitgave-, refund-, ads-limiet)
   in `settings` + ledger; jouw goedkeuring op de limieten. *Kosten: €0.*
4. **FASE 2 marktonderzoek** — VS-consumententrends, prijspsychologie, verzendverwachtingen,
   actuele regels (sales tax, de-minimis/tarieven, FTC, privacy), concurrentiekaart; vastgelegd in memory. *€0.*
5. **FASE 3 productresearch** — ≥20 kandidaten met 10 scores en totaalscore, onderbouwd met bronnen;
   shortlist van max. 3 met volledige unit-economics (inkoop, verzending, duty, fees, break-even CPA). *€0.*
6. **Storefront-skelet** — Next.js-project met designsysteem, alle verplichte pagina's als placeholder,
   mobiel-eerst, a11y- en performance-checks, preview-deploy op Vercel Hobby (niet publiek gelanceerd). *€0.*
7. **Operator-ritme** — admin-dashboard v0 (KPI's, ledger, approvals) en geplande dagelijkse
   statussessie die het DAILY BUSINESS REPORT schrijft (vooralsnog met projectvoortgang i.p.v. omzet). *€0.*

Na stap 5 vraag ik je goedkeuring voor samples (fase 4) en na merkkeuze voor het domein (fase 5).

## Budgetvoorstel

Jouw verdeling is grotendeels goed. Voorstel tot kleine aanpassing:

| Categorie | Jouw max | Voorstel | Reden |
|---|---|---|---|
| Marketingtests | €600 | €550 | Eerste test kan kleiner; organische content eerst |
| Samples/productontwikkeling | €200 | €200 | — |
| Software/infrastructuur | €100 | €150 | Vercel Pro + mailbox + domein ≈ €30/mnd vanaf livegang; €100 dekt slechts ~3 maanden |
| Reserve | €100 | €100 | Refunds/chargebacks bij eerste orders |

Alternatief zonder herverdeling: hosting op Cloudflare (€0) in plaats van Vercel Pro.
