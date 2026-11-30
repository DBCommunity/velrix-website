-- Local Website Outreach — basis-schema (Fase 1)
-- Draait op elke PostgreSQL 14+ database, inclusief Supabase.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Hulpfunctie: updated_at automatisch bijwerken
-- ---------------------------------------------------------------------------
create or replace function lwo_set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- settings — precies één rij (id = true)
-- ---------------------------------------------------------------------------
create table if not exists settings (
  id                        boolean primary key default true check (id),
  location                  text not null default 'Utrecht',
  latitude                  double precision,
  longitude                 double precision,
  search_radius_km          integer not null default 30 check (search_radius_km between 1 and 200),
  categories                text[] not null default array[
    'kapper','barbier','garage','autobedrijf','rijschool','sportschool',
    'fysiotherapie','schoonheidssalon','nagelsalon','restaurant','café',
    'loodgieter','elektricien','schilder','hovenier','makelaar',
    'schoonmaakbedrijf','winkel'
  ],
  price_cents               integer not null default 20000 check (price_cents >= 0),
  currency                  text not null default 'EUR',
  maintenance_offer_enabled boolean not null default false,
  maintenance_price_cents   integer check (maintenance_price_cents is null or maintenance_price_cents >= 0),
  maintenance_interval      text not null default 'month' check (maintenance_interval in ('month','year')),
  email_sender_name         text not null default '',
  email_sender_address      text not null default '',
  email_reply_to            text not null default '',
  sender_company_name       text not null default '',
  sender_phone              text not null default '',
  sender_kvk_number         text not null default '',
  sender_address            text not null default '',
  daily_limit               integer not null default 10 check (daily_limit between 0 and 500),
  preview_base_url          text not null default '',
  auto_send_enabled         boolean not null default false,
  updated_at                timestamptz not null default now()
);

insert into settings (id) values (true) on conflict (id) do nothing;

drop trigger if exists settings_updated_at on settings;
create trigger settings_updated_at before update on settings
  for each row execute function lwo_set_updated_at();

-- ---------------------------------------------------------------------------
-- companies — gevonden bedrijven / leads
-- ---------------------------------------------------------------------------
create table if not exists companies (
  id                    uuid primary key default gen_random_uuid(),
  slug                  text not null unique,
  business_name         text not null,
  category              text,
  description           text,
  address               text,
  postal_code           text,
  city                  text,
  country               text not null default 'NL',
  latitude              double precision,
  longitude             double precision,
  phone                 text,
  email                 text,
  -- Waar het e-mailadres publiek gevonden is (URL). Verplicht bewijs dat het
  -- om een zakelijk, publiek gepubliceerd adres gaat.
  email_source          text,
  existing_website      text,
  website_status        text not null default 'unknown'
    check (website_status in ('unknown','none','broken','outdated','social_only','professional')),
  website_quality_score integer check (website_quality_score between 0 and 100),
  website_check         jsonb,
  lead_score            integer check (lead_score between 0 and 100),
  score_breakdown       jsonb,
  selection_reason      text,
  google_place_id       text unique,
  google_maps_url       text,
  kvk_number            text,
  opening_hours         jsonb,
  rating                numeric(2,1) check (rating between 0 and 5),
  review_count          integer check (review_count >= 0),
  social_links          jsonb not null default '{}'::jsonb,
  extra                 jsonb not null default '{}'::jsonb,
  source                text not null default 'manual',
  source_ref            text,
  status                text not null default 'NEW'
    check (status in (
      'NEW','RESEARCHING','QUALIFIED','WEBSITE_GENERATING','WEBSITE_READY',
      'EMAIL_READY','EMAIL_SENT','OPENED','CLICKED','REPLIED','INTERESTED',
      'SOLD','REJECTED','SKIPPED','NEEDS_REVIEW'
    )),
  status_reason         text,
  do_not_contact        boolean not null default false,
  approved_at           timestamptz,
  -- Genormaliseerde naam + postcode/plaats om dubbele leads te voorkomen.
  dedupe_key            text not null unique,
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists companies_status_idx      on companies (status);
create index if not exists companies_lead_score_idx  on companies (lead_score desc nulls last);
create index if not exists companies_category_idx    on companies (category);
create index if not exists companies_email_lower_idx on companies (lower(email));

drop trigger if exists companies_updated_at on companies;
create trigger companies_updated_at before update on companies
  for each row execute function lwo_set_updated_at();

-- ---------------------------------------------------------------------------
-- websites — gegenereerde demo-websites per bedrijf
-- ---------------------------------------------------------------------------
create table if not exists websites (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references companies (id) on delete cascade,
  slug             text not null unique,
  preview_url      text,
  production_url   text,
  status           text not null default 'draft'
    check (status in ('draft','generating','testing','ready','published','failed','needs_review','archived')),
  template         text,
  content          jsonb,
  qa_report        jsonb,
  revision_count   integer not null default 0 check (revision_count >= 0),
  repair_attempts  integer not null default 0 check (repair_attempts >= 0),
  error            text,
  generated_at     timestamptz,
  published_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists websites_company_idx on websites (company_id);

drop trigger if exists websites_updated_at on websites;
create trigger websites_updated_at before update on websites
  for each row execute function lwo_set_updated_at();

-- ---------------------------------------------------------------------------
-- outreach — verkoopmails
-- ---------------------------------------------------------------------------
create table if not exists outreach (
  id                   uuid primary key default gen_random_uuid(),
  company_id           uuid not null references companies (id) on delete cascade,
  website_id           uuid references websites (id) on delete set null,
  kind                 text not null default 'initial' check (kind in ('initial','follow_up')),
  email                text not null,
  subject              text not null,
  body                 text not null,
  status               text not null default 'draft'
    check (status in ('draft','approved','sending','sent','failed','bounced','cancelled')),
  sent_at              timestamptz,
  opened               boolean not null default false,
  opened_at            timestamptz,
  clicked              boolean not null default false,
  clicked_at           timestamptz,
  replied              boolean not null default false,
  replied_at           timestamptz,
  provider             text,
  provider_message_id  text,
  tracking_token       text not null unique default encode(gen_random_bytes(16), 'hex'),
  unsubscribe_token    text not null unique default encode(gen_random_bytes(16), 'hex'),
  error                text,
  -- true zodra jij een bedrijf expliciet opnieuw activeert; dan telt deze
  -- mail niet meer mee voor de "maximaal één eerste mail"-regel.
  superseded           boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists outreach_company_idx on outreach (company_id);
create index if not exists outreach_sent_at_idx on outreach (sent_at);

-- Harde garantie in de database: per bedrijf maximaal één actieve eerste
-- outreach-mail (concept, goedgekeurd, bezig of verzonden).
create unique index if not exists outreach_one_initial_per_company
  on outreach (company_id)
  where kind = 'initial' and superseded = false and status in ('draft','approved','sending','sent');

drop trigger if exists outreach_updated_at on outreach;
create trigger outreach_updated_at before update on outreach
  for each row execute function lwo_set_updated_at();

-- ---------------------------------------------------------------------------
-- opt_outs — afmeldlijst (e-mailadres en/of heel domein)
-- ---------------------------------------------------------------------------
create table if not exists opt_outs (
  id          uuid primary key default gen_random_uuid(),
  email       text,
  domain      text,
  company_id  uuid references companies (id) on delete set null,
  reason      text,
  source      text not null default 'manual' check (source in ('manual','unsubscribe_link','reply','complaint','bounce')),
  created_at  timestamptz not null default now(),
  check (email is not null or domain is not null)
);

create unique index if not exists opt_outs_email_uq  on opt_outs (lower(email))  where email is not null;
create unique index if not exists opt_outs_domain_uq on opt_outs (lower(domain)) where domain is not null and email is null;

-- ---------------------------------------------------------------------------
-- sales — verkochte websites (en later optioneel onderhoud/hosting)
-- ---------------------------------------------------------------------------
create table if not exists sales (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references companies (id) on delete cascade,
  website_id    uuid references websites (id) on delete set null,
  kind          text not null default 'website' check (kind in ('website','maintenance','hosting')),
  amount_cents  integer not null check (amount_cents >= 0),
  currency      text not null default 'EUR',
  sold_at       timestamptz not null default now(),
  cancelled_at  timestamptz,
  notes         text
);

create index if not exists sales_company_idx on sales (company_id);
-- Eén actieve website-verkoop per bedrijf.
create unique index if not exists sales_one_active_website
  on sales (company_id) where kind = 'website' and cancelled_at is null;

-- ---------------------------------------------------------------------------
-- activity_log — wat er met een bedrijf gebeurd is (audit trail)
-- ---------------------------------------------------------------------------
create table if not exists activity_log (
  id          bigserial primary key,
  company_id  uuid references companies (id) on delete cascade,
  type        text not null,
  message     text not null,
  data        jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists activity_log_company_idx on activity_log (company_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Supabase: alle toegang loopt via de server (DATABASE_URL). Zet RLS aan
-- zonder policies, zodat de publieke anon-key niets kan lezen of schrijven.
-- ---------------------------------------------------------------------------
alter table settings     enable row level security;
alter table companies    enable row level security;
alter table websites     enable row level security;
alter table outreach     enable row level security;
alter table opt_outs     enable row level security;
alter table sales        enable row level security;
alter table activity_log enable row level security;
