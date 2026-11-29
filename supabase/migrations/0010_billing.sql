-- =====================================================================
-- 0010 — Automatische incasso via Mollie + maandrapport
--
-- Puur additief: alleen nieuwe, nullable kolommen (of met default).
-- Bestaande rijen en bestaande queries blijven exact werken.
--
-- Bedragen op subscriptions zijn EXCL. btw; de Mollie-integratie
-- (api/_mollie.js) rekent er 21% btw bij op het moment van incasseren.
-- =====================================================================

alter table subscriptions add column if not exists price_monthly numeric(10,2);
alter table subscriptions add column if not exists setup_fee numeric(10,2);
alter table subscriptions add column if not exists billing_email text;
alter table subscriptions add column if not exists mollie_customer_id text;
alter table subscriptions add column if not exists mollie_subscription_id text;
alter table subscriptions add column if not exists payment_link text;
alter table subscriptions add column if not exists report_opt_out boolean not null default false;

-- Idempotentie: Mollie kan dezelfde webhook meerdere keren sturen.
-- Eén factuurrij per Mollie-betaling, afgedwongen door de database.
alter table invoices add column if not exists mollie_payment_id text;
create unique index if not exists invoices_mollie_payment_id_key
  on invoices (mollie_payment_id) where mollie_payment_id is not null;

-- Bijhouden welke maandrapporten al verstuurd zijn (voorkomt dubbele
-- mails als de cron opnieuw draait). period = eerste dag van de maand.
create table if not exists monthly_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  period date not null,
  calls_total integer not null default 0,
  calls_missed integer not null default 0,
  appointments_total integer not null default 0,
  sent_to text[],
  sent_at timestamptz not null default now(),
  unique (organization_id, period)
);

alter table monthly_reports enable row level security;

create policy "monthly_reports_select_own_org_or_admin"
  on monthly_reports for select
  using (is_velrix_admin() or organization_id in (select user_organization_ids()));
