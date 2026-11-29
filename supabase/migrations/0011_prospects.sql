-- =====================================================================
-- 0011 — Prospects: garages die een brief/QR-code krijgen
--
-- Elke prospect heeft een eigen, niet te raden slug voor de persoonlijke
-- landingspagina /voor/<slug>. Publiek leesbaar is UITSLUITEND naam en
-- plaats, via de server (api/admin/index?resource=prospect-page) — de
-- tabel zelf is admin-only.
-- =====================================================================

create table if not exists prospects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  city text,
  address text,
  postal_code text,
  contact_name text,
  phone text,
  email text,
  notes text,
  status text not null default 'nieuw'
    check (status in ('nieuw', 'brief verstuurd', 'bezocht', 'demo gepland', 'klant', 'geen interesse')),
  visits integer not null default 0,
  first_visit_at timestamptz,
  last_visit_at timestamptz,
  letter_sent_at date,
  created_at timestamptz not null default now()
);

alter table prospects enable row level security;

create policy "prospects_admin_only"
  on prospects for all
  using (is_velrix_admin())
  with check (is_velrix_admin());

-- Bezoek tellen zonder race condition (twee scans tegelijk).
create or replace function record_prospect_visit(p_slug text)
returns void
language sql
security definer
set search_path = public
as $$
  update prospects
     set visits = visits + 1,
         first_visit_at = coalesce(first_visit_at, now()),
         last_visit_at = now()
   where slug = p_slug;
$$;

revoke all on function record_prospect_visit(text) from public, anon, authenticated;
grant execute on function record_prospect_visit(text) to service_role;
