-- Fase 5 — tracking (klikken, aflevering, bounces, klachten), verkooppipeline en analytics.

alter table outreach
  add column if not exists click_count    integer not null default 0,
  add column if not exists open_count     integer not null default 0,
  add column if not exists delivered_at   timestamptz,
  add column if not exists bounced_at     timestamptz,
  add column if not exists bounce_type    text,
  add column if not exists complained_at  timestamptz,
  add column if not exists reply_note     text;

-- Alle ontvangen/gemeten gebeurtenissen per mail (audit trail + idempotentie van webhooks).
create table if not exists email_events (
  id                 bigserial primary key,
  outreach_id        uuid references outreach (id) on delete cascade,
  type               text not null
    check (type in ('delivered','opened','clicked','bounced','complained','delivery_delayed','replied','sent','unsubscribed')),
  source             text not null default 'app' check (source in ('app','resend','manual')),
  -- Unieke ID van de provider (svix-id): dezelfde webhook twee keer verwerkt → één event.
  provider_event_id  text unique,
  suspected_bot      boolean not null default false,
  user_agent         text,
  data               jsonb,
  created_at         timestamptz not null default now()
);

create index if not exists email_events_outreach_idx on email_events (outreach_id, created_at);
create index if not exists email_events_type_idx on email_events (type, created_at);
create index if not exists outreach_provider_msg_idx on outreach (provider_message_id);

-- Verkoop: eenmalig (website) of terugkerend (onderhoud/hosting).
alter table sales
  add column if not exists billing_interval text not null default 'once'
    check (billing_interval in ('once','month','year'));

alter table settings
  add column if not exists track_clicks boolean not null default true,
  -- Open-tracking (pixel) staat standaard UIT: daarvoor is onder de ePrivacy-regels in principe toestemming nodig.
  add column if not exists track_opens  boolean not null default false;

alter table email_events enable row level security;
