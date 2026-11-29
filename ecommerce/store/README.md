# Purrwell store (werknaam)

Eigen webshop (Next.js 16) voor het dropshipping-merk. Geen Shopify.

## Flow van een order
1. Klant → `/cart` → `POST /api/checkout` → Stripe Checkout (prijzen komen uit `lib/products.ts`, nooit van de client).
2. Stripe → `POST /api/webhooks/stripe` (`checkout.session.completed`) → order in Supabase (`orders`), incl. geschatte kosten en winst.
3. Order → leverancier via `lib/supplier`:
   - `SUPPLIER_MODE=manual` (standaard): order wacht als `needs_review`.
   - `SUPPLIER_MODE=cj` + `CJ_API_KEY`: automatisch doorgestuurd naar CJdropshipping (alleen vanuit VS-magazijn, tot `SUPPLIER_AUTO_LIMIT_CENTS`).
4. Klant kan status volgen op `/order-status` (ordernummer + e-mail).

## Lokaal draaien
```bash
cp .env.example .env.local   # vul test-keys in
npm install && npm run dev
```
Zonder keys werkt de hele site; checkout/orderlookup geven dan netjes "not live yet".

## Livegang-checklist
- [ ] Supabase-project → `database/schema.sql` uitvoeren → `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- [ ] Stripe (test) → `STRIPE_SECRET_KEY`, webhook naar `/api/webhooks/stripe` → `STRIPE_WEBHOOK_SECRET`
- [ ] Leverancier: CJ-account, product + filters koppelen (`supplierVariantId` in `lib/products.ts`), `CJ_API_KEY`
- [ ] CJ-adapter testen met één testorder (endpoints verifiëren met CJ-docs)
- [ ] Echte productfoto's/video's (na samples) i.p.v. illustratie
- [ ] Merknaam/domein definitief → `lib/brand.ts`
- [ ] Juridische pagina's (privacy/terms/returns) laten nakijken; verkopende entiteit invullen
- [ ] Vercel Pro (commercieel gebruik), domein koppelen
- [ ] Analytics (PostHog) en e-mailflows (Resend) — volgende stap
