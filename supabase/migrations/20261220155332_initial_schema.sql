-- Wealth Management: initial schema (Supabase / Postgres).
--
-- First migration. Applied locally by `npx supabase db reset` and to
-- production by `npx supabase db push`. Until it has been applied to
-- production it may still be edited in place; after that, every change is a
-- new migration file.
-- No seed data here: local made-up data is in supabase/seed.sql; anything with
-- a `payload` is created from the app, because the payload is encrypted in the
-- browser.
--
-- Conventions:
-- - Every table with personal data has user_id and RLS (user_id = auth.uid()).
-- - Sensitive numbers (quantities, prices, amounts) and free text live in one
--   encrypted `payload` column: AES-GCM in the browser, stored as
--   'v1:<iv base64>:<ciphertext base64>'. The server only ever sees ciphertext.
-- - price_cache and fx_cache are shared market data, one row per symbol,
--   readable by signed-in users and written only by the get-quotes Edge
--   Function (service_role).

-- ===== Encryption keys =====
create table public.user_keys (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  kdf_salt       text not null,                 -- base64, not secret
  kdf_iterations int  not null default 600000,
  wrapped_dek    text not null,                 -- v1:iv:ciphertext
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ===== Locations (accounts) =====
create table public.accounts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null,
  kind       text not null check (kind in ('broker','dealer','bank','physical','other')),
  created_at timestamptz not null default now()
);

-- ===== Instruments =====
create table public.instruments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_type text not null check (asset_type in ('etf','gold')),
  symbol     text not null,          -- e.g. ABCD
  exchange   text,                   -- e.g. XETRA, LSE, AS
  api_symbol text not null,          -- e.g. ABCD.XETRA, ABCD.LSE, XAU
  isin       text,
  name       text not null,
  currency   char(3) not null default 'EUR',   -- EUR, GBP
  created_at timestamptz not null default now(),
  unique (user_id, api_symbol)
);

-- ===== Gold bar types =====
create table public.gold_products (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name                 text not null,               -- e.g. "1 g bar"
  grams_per_unit       numeric(10,4) not null check (grams_per_unit > 0),
  buyback_discount_pct numeric(5,2)  not null default 0 check (buyback_discount_pct between 0 and 100),
  created_at           timestamptz not null default now()
);

-- ===== Pies (groups with target weights) =====
create table public.pies (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id),
  name       text not null,
  created_at timestamptz not null default now()
);

create table public.pie_slices (
  pie_id            uuid not null references public.pies(id) on delete cascade,
  instrument_id     uuid not null references public.instruments(id),
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_weight_pct numeric(5,2) not null check (target_weight_pct between 0 and 100),
  primary key (pie_id, instrument_id)
);

-- ===== Transactions (ETF and gold) =====
create table public.transactions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id      uuid not null references public.accounts(id),
  instrument_id   uuid not null references public.instruments(id),
  pie_id          uuid references public.pies(id),           -- null = outside a pie
  gold_product_id uuid references public.gold_products(id),  -- gold only
  tx_type         text not null check (tx_type in ('buy','sell')),
  tx_date         date not null,
  payload         text not null,                             -- encrypted JSON
  created_at      timestamptz not null default now()
);
create index on public.transactions (user_id, instrument_id, tx_date);

-- ===== Manual assets and liabilities =====
create table public.manual_assets (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind             text not null check (kind in ('cash','car','liability','other')),
  account_id       uuid references public.accounts(id),
  payload          text not null,            -- encrypted {name, note}
  include_in_total boolean not null default true,
  is_archived      boolean not null default false,
  created_at       timestamptz not null default now()
);

create table public.valuations (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_id       uuid not null references public.manual_assets(id) on delete cascade,
  valuation_date date not null,
  payload        text not null,              -- encrypted {amountEur, note}
  created_at     timestamptz not null default now()
);
create index on public.valuations (asset_id, valuation_date desc);

-- ===== Monthly snapshots =====
create table public.snapshots (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  snapshot_month date not null,              -- always the 1st of the month
  payload        text not null,              -- encrypted totals
  created_at     timestamptz not null default now(),
  unique (user_id, snapshot_month)
);

-- ===== Manual prices (fallback) =====
create table public.manual_prices (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  api_symbol text not null,
  price      numeric(18,6) not null,
  currency   char(3) not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, api_symbol)
);

-- ===== Market data cache (shared, one row per symbol) =====
create table public.price_cache (
  api_symbol text primary key,
  price      numeric(18,6) not null,
  currency   char(3) not null,               -- after GBX→GBP normalization
  price_time timestamptz,                    -- quote time as reported by the API
  source     text not null,                  -- eodhd, yahoo, metalcharts
  fetched_at timestamptz not null default now()
);

create table public.fx_cache (
  base       char(3) not null,               -- e.g. GBP
  quote      char(3) not null,               -- EUR
  rate       numeric(18,8) not null,
  rate_date  date,
  fetched_at timestamptz not null default now(),
  primary key (base, quote)
);

-- ===== RLS =====
do $$
declare t text;
begin
  foreach t in array array['user_keys','accounts','instruments','gold_products','pies',
                           'pie_slices','transactions','manual_assets','valuations','snapshots',
                           'manual_prices']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy own_rows on public.%I for all to authenticated
                     using (user_id = (select auth.uid()))
                     with check (user_id = (select auth.uid()))$p$, t);
  end loop;
end $$;

alter table public.price_cache enable row level security;
alter table public.fx_cache    enable row level security;
create policy read_prices on public.price_cache for select to authenticated using (true);
create policy read_fx     on public.fx_cache    for select to authenticated using (true);
-- Cache writes come only from the get-quotes Edge Function using service_role.
