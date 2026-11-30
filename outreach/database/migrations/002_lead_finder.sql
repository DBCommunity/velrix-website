-- Fase 2 — lead finder, website-checker, lead scoring en contact-classificatie.

-- ---------------------------------------------------------------------------
-- companies: extra kolommen
-- ---------------------------------------------------------------------------
alter table companies rename column score_breakdown to lead_score_reasons;

alter table companies
  add column if not exists website_check_status text not null default 'not_checked'
    check (website_check_status in ('not_checked','ok','unreachable','error','social','skipped')),
  add column if not exists website_check_reason text,
  add column if not exists website_domain text,
  add column if not exists phone_normalized text,
  add column if not exists contact_classification text not null default 'WEBSITE_ONLY'
    check (contact_classification in ('SAFE_TO_REVIEW','NEEDS_REVIEW','DO_NOT_CONTACT','WEBSITE_ONLY')),
  add column if not exists contact_classification_reasons jsonb not null default '[]'::jsonb,
  add column if not exists legal_form text not null default 'unknown'
    check (legal_form in ('unknown','eenmanszaak','vof','cv','maatschap','bv','nv','stichting','vereniging','cooperatie')),
  add column if not exists business_status text,
  add column if not exists distance_km numeric(6,2),
  add column if not exists discovery_run_id uuid,
  add column if not exists last_checked_at timestamptz;

-- Bestaande rijen een eerste classificatie geven (wordt bij elke wijziging herberekend).
update companies set contact_classification = case
    when do_not_contact then 'DO_NOT_CONTACT'
    when email is null then 'WEBSITE_ONLY'
    else 'NEEDS_REVIEW' end;

update companies
   set website_domain = nullif(regexp_replace(lower(split_part(regexp_replace(existing_website, '^https?://', ''), '/', 1)), '^www\.', ''), '')
 where existing_website is not null;

update companies
   set phone_normalized = nullif(regexp_replace(phone, '[^0-9+]', '', 'g'), '')
 where phone is not null;

create index if not exists companies_website_domain_idx  on companies (website_domain);
create index if not exists companies_phone_norm_idx      on companies (phone_normalized);
create index if not exists companies_classification_idx  on companies (contact_classification);
create index if not exists companies_discovery_run_idx   on companies (discovery_run_id);
-- google_place_id is sinds 001 al uniek (unique constraint = index).

-- ---------------------------------------------------------------------------
-- settings: zoek-defaults en kostenbescherming
-- ---------------------------------------------------------------------------
alter table settings
  add column if not exists max_leads_per_search        integer not null default 100 check (max_leads_per_search between 1 and 500),
  add column if not exists max_website_checks_per_run  integer not null default 100 check (max_website_checks_per_run between 0 and 500),
  add column if not exists places_cost_per_1000_usd    numeric(8,2) not null default 35.00 check (places_cost_per_1000_usd >= 0),
  add column if not exists geocoded_location           text;

alter table settings alter column location set default 'Weesp, Nederland';
alter table settings alter column categories set default array[
  'kapper','barber','garage','autobedrijf','rijschool','sportschool','fysiotherapie',
  'schoonheidssalon','nagelstudio','restaurant','café','loodgieter','elektricien',
  'schilder','hovenier','schoonmaakbedrijf','makelaar','lokale winkel'
];

-- Alleen overschrijven als de Fase 1-standaardwaarden nog ongewijzigd zijn.
update settings set location = 'Weesp, Nederland', latitude = null, longitude = null
 where location = 'Utrecht';
update settings set categories = array[
  'kapper','barber','garage','autobedrijf','rijschool','sportschool','fysiotherapie',
  'schoonheidssalon','nagelstudio','restaurant','café','loodgieter','elektricien',
  'schilder','hovenier','schoonmaakbedrijf','makelaar','lokale winkel'
] where categories = array[
  'kapper','barbier','garage','autobedrijf','rijschool','sportschool',
  'fysiotherapie','schoonheidssalon','nagelsalon','restaurant','café',
  'loodgieter','elektricien','schilder','hovenier','makelaar',
  'schoonmaakbedrijf','winkel'
];

-- ---------------------------------------------------------------------------
-- discovery_runs — één zoekactie vanuit het dashboard (met voortgang)
-- ---------------------------------------------------------------------------
create table if not exists discovery_runs (
  id                     uuid primary key default gen_random_uuid(),
  status                 text not null default 'searching'
    check (status in ('searching','processing','completed','failed','cancelled')),
  demo                   boolean not null default false,
  location               text not null,
  latitude               double precision,
  longitude              double precision,
  radius_km              integer not null,
  categories             text[] not null,
  max_results            integer not null,
  max_website_checks     integer not null,
  places_requests        integer not null default 0,
  estimated_cost_usd     numeric(8,2) not null default 0,
  found                  integer not null default 0,
  new_count              integer not null default 0,
  duplicates             integer not null default 0,
  no_website             integer not null default 0,
  poor_website           integer not null default 0,
  good_website           integer not null default 0,
  needs_review           integer not null default 0,
  website_checks         integer not null default 0,
  errors                 integer not null default 0,
  skipped_closed         integer not null default 0,
  outside_radius         integer not null default 0,
  error                  text,
  started_at             timestamptz not null default now(),
  completed_at           timestamptz,
  updated_at             timestamptz not null default now()
);

drop trigger if exists discovery_runs_updated_at on discovery_runs;
create trigger discovery_runs_updated_at before update on discovery_runs
  for each row execute function lwo_set_updated_at();

-- Gevonden plaatsen die nog verwerkt (gecontroleerd/gescoord/opgeslagen) moeten worden.
create table if not exists discovery_candidates (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references discovery_runs (id) on delete cascade,
  place_id    text not null,
  payload     jsonb not null,
  status      text not null default 'pending'
    check (status in ('pending','processing','imported','duplicate','error')),
  company_id  uuid references companies (id) on delete set null,
  error       text,
  attempts    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (run_id, place_id)
);

create index if not exists discovery_candidates_pending_idx on discovery_candidates (run_id, status);

drop trigger if exists discovery_candidates_updated_at on discovery_candidates;
create trigger discovery_candidates_updated_at before update on discovery_candidates
  for each row execute function lwo_set_updated_at();

alter table companies
  drop constraint if exists companies_discovery_run_fk,
  add constraint companies_discovery_run_fk foreign key (discovery_run_id)
    references discovery_runs (id) on delete set null;

alter table discovery_runs       enable row level security;
alter table discovery_candidates enable row level security;
