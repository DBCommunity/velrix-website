-- Fase 4 — verkoopmail opstellen, goedkeuren en versturen.

alter table outreach
  add column if not exists html                 text,
  add column if not exists from_address         text,
  add column if not exists attempts             integer not null default 0,
  add column if not exists sending_started_at   timestamptz,
  -- Jij bevestigde handmatig een NEEDS_REVIEW-lead (met notitie); vastgelegd voor de audit trail.
  add column if not exists review_confirmed_at  timestamptz,
  add column if not exists review_note          text,
  add column if not exists unsubscribed_at      timestamptz;

-- Ook een gebouncede eerste mail telt als "benaderd": opnieuw mailen alleen na expliciete heractivering.
drop index if exists outreach_one_initial_per_company;
create unique index outreach_one_initial_per_company
  on outreach (company_id)
  where kind = 'initial' and superseded = false and status in ('draft','approved','sending','sent','bounced');

create index if not exists outreach_status_idx on outreach (status);
