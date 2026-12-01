-- Fase 3 — AI-websitegenerator, automatische QA en publieke preview.

alter table websites
  add column if not exists html            text,
  add column if not exists generator       text,
  add column if not exists model           text,
  add column if not exists input_tokens    integer not null default 0,
  add column if not exists output_tokens   integer not null default 0,
  add column if not exists generation_ms   integer,
  add column if not exists qa_passed       boolean;

-- Maximaal één actieve (niet-gearchiveerde) website per bedrijf.
create unique index if not exists websites_one_active_per_company
  on websites (company_id) where status <> 'archived';

-- Publieke previews worden op slug opgezocht.
create index if not exists websites_status_idx on websites (status);

alter table settings
  add column if not exists ai_model                    text not null default 'claude-opus-5-5',
  add column if not exists max_generations_per_day     integer not null default 20
    check (max_generations_per_day between 0 and 500);

-- Teller voor de daglimiet (elke AI-aanroep telt, ook reparatiepogingen).
create table if not exists generation_events (
  id          bigserial primary key,
  company_id  uuid references companies (id) on delete set null,
  website_id  uuid references websites (id) on delete set null,
  generator   text not null,
  model       text,
  ok          boolean not null,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  error       text,
  created_at  timestamptz not null default now()
);

create index if not exists generation_events_created_idx on generation_events (created_at);

alter table generation_events enable row level security;
