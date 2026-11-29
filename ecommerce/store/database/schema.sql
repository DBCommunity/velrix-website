-- Purrwell store + business memory. Run in Supabase SQL editor.
-- All tables have RLS enabled with NO public policies: only the server (service role) can read/write.

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  order_number text unique not null,
  stripe_session_id text unique not null,
  created_at timestamptz not null default now(),
  email text not null,
  customer_name text,
  shipping_address jsonb,
  items jsonb not null,                 -- [{sku, name, qty, unit_cents}]
  revenue_cents int not null,
  shipping_cents int not null default 0,
  tax_cents int not null default 0,
  product_cost_cents int not null,      -- estimated landed cost
  payment_fee_cents int not null default 0,
  ad_cost_cents int,                    -- attributed later
  status text not null default 'paid',  -- paid | needs_review | forwarded | shipped | delivered | refunded | cancelled
  supplier text,
  supplier_order_id text,
  supplier_note text,
  carrier text,
  tracking_number text,
  utm jsonb
);
create index if not exists orders_email_idx on orders (lower(email));

create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email text not null, name text, order_number text, message text not null,
  status text not null default 'open', escalate boolean not null default false
);

create table if not exists refunds (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid references orders(id), amount_cents int not null, reason text, approved_by text
);

-- Budget & governance
create table if not exists budget_ledger (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  category text not null check (category in ('marketing','samples','software','reserve')),
  description text not null, amount_eur numeric(10,2) not null, approved_by text not null
);
create table if not exists approvals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null, summary text not null, amount_eur numeric(10,2),
  status text not null default 'pending', decided_at timestamptz
);
create table if not exists settings (key text primary key, value jsonb not null);
insert into settings (key, value) values
  ('spend_limit_eur', '25'), ('refund_limit_usd', '40'), ('ad_daily_limit_eur', '0')
on conflict (key) do nothing;

-- Business memory
create table if not exists research_products (
  id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  name text not null, scores jsonb not null, total int not null, notes text, sources text[], status text default 'researched'
);
create table if not exists experiments (
  id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  hypothesis text not null, test text, metric text, result text, decision text check (decision in ('scale','modify','kill') or decision is null)
);
create table if not exists decisions (
  id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  decision text not null, reason text, decided_by text not null
);
create table if not exists content_ideas (
  id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  format text, hook text, script text, status text default 'idea', views int, ctr numeric, notes text
);
create table if not exists daily_reports (
  report_date date primary key, body jsonb not null, created_at timestamptz default now()
);

do $$ declare t text; begin
  foreach t in array array['orders','support_tickets','refunds','budget_ledger','approvals','settings',
    'research_products','experiments','decisions','content_ideas','daily_reports'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
