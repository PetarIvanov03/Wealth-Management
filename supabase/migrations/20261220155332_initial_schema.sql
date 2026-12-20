-- Wealth Management: initial schema (Supabase / Postgres), v2.
--
-- First migration. Applied locally by `npx supabase db reset` and to
-- production by `npx supabase db push` (CI, from `main`). Until the first
-- release reaches production it may be rewritten in place; after that,
-- migrations are append-only and every change is a new file.
--
-- Conventions:
-- - Every table with personal data has user_id and RLS (user_id = auth.uid()).
-- - Sensitive values (names, quantities, prices, amounts, notes) live in one
--   encrypted `payload` column: AES-GCM in the browser, stored as
--   'v1:<iv base64>:<ciphertext base64>'. The server only ever sees ciphertext.
-- - Kinds and types (accounts.kind, entries.entry_type, groups.kind) are plain
--   text without check lists: allowed values come from the code.
-- - Users never hard-delete: delete = `select public.soft_delete(table, id)`,
--   which sets deleted_at. Tables with deleted_at have own_select /
--   own_insert / own_update policies and no delete policy.
-- - Every change to the main personal tables is written to audit_log by a
--   security definer trigger (payloads stay ciphertext).
-- - price_cache and fx_cache are shared market data, one row per symbol,
--   readable by signed-in users and written only by the get-quotes Edge
--   Function (service_role).
-- - Roles live in auth.users.raw_app_meta_data: { "role": "admin" | "user",
--   "must_change_password": bool }.

-- ===== Encryption keys =====
create table public.user_keys (
  user_id              uuid primary key references auth.users(id) on delete cascade,
  kdf_salt             text not null,                 -- base64, not secret
  kdf_iterations       int  not null default 600000,
  wrapped_dek          text not null,                 -- DEK wrapped with the passphrase key, v1:iv:ciphertext
  recovery_salt        text,                          -- base64
  wrapped_dek_recovery text,                          -- DEK wrapped with the recovery-code key
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ===== Locations (accounts) =====
create table public.accounts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null,
  kind       text not null,                  -- broker, dealer, bank, physical, other… (validated in code)
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ===== Asset types and their rules =====
-- Created/updated by the app from the code definitions (upsert by code).
create table public.asset_types (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code       text not null,                  -- generic: etf, gold, cash, savings_account, vehicle, liability
  name       text not null,                  -- display name
  rules      jsonb not null,                 -- valuation method, formula, fields, entry types (validated in code)
  sort_order int  not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, code)
);

-- ===== Market instruments =====
create table public.instruments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  symbol       text not null,          -- e.g. ABCD
  exchange     text,                   -- e.g. XETRA, LSE, AS
  api_symbol   text not null,          -- e.g. ABCD.XETRA, ABCD.LSE, XAU
  isin         text,
  name         text not null,
  currency     char(3) not null default 'EUR',   -- EUR, GBP
  -- Official-base source only (eodhd, metalcharts). get-quotes always tries the
  -- freshness layer (Yahoo for ETFs and FX, xaus for gold) first for every
  -- symbol, regardless of this value, and falls back to this source.
  price_source text not null,
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  unique (user_id, api_symbol)
);

-- ===== Assets (holdings) =====
create table public.assets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_type_id uuid not null references public.asset_types(id),
  account_id    uuid references public.accounts(id),
  instrument_id uuid references public.instruments(id),   -- required when rules.needsInstrument
  payload       text not null,                             -- encrypted {name, per-asset fields}
  is_archived   boolean not null default false,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

-- ===== Entries (everything that happens to an asset) =====
create table public.entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_id   uuid not null references public.assets(id) on delete cascade,
  entry_type text not null,                    -- validated in code against rules.entryTypes
  entry_date date not null,
  payload    text not null,                    -- encrypted JSON (fields depend on entry_type)
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on public.entries (user_id, asset_id, entry_date);

-- ===== Groups (assets with target weights, e.g. a pie) =====
create table public.groups (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null,                  -- pie, custom… (validated in code)
  account_id uuid references public.accounts(id),
  name       text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.group_members (
  id                uuid primary key default gen_random_uuid(),
  group_id          uuid not null references public.groups(id) on delete cascade,
  asset_id          uuid not null references public.assets(id) on delete cascade,
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_weight_pct numeric(5,2) check (target_weight_pct between 0 and 100),
  deleted_at        timestamptz,
  unique (group_id, asset_id)
);

-- ===== Monthly snapshots (immutable) =====
create table public.snapshots (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  snapshot_month date not null,              -- always the 1st of the month
  payload        text not null,              -- encrypted totals
  created_at     timestamptz not null default now(),
  unique (user_id, snapshot_month)
);

-- ===== Manual prices (last-resort fallback) =====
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
  source     text not null,                  -- yahoo, xaus, eodhd, alphavantage, metalcharts, apininjas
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

-- ===== Audit log (written only by the trigger below) =====
create table public.audit_log (
  id          bigint generated always as identity primary key,
  user_id     uuid not null,
  table_name  text not null,
  row_id      uuid not null,
  action      text not null,                 -- insert, update, soft_delete
  old_payload text,                          -- ciphertext as stored (null for tables without payload)
  new_payload text,
  changed_at  timestamptz not null default now()
);
create index on public.audit_log (user_id, changed_at desc);

-- ===== RLS: soft-delete tables =====
do $$
declare t text;
begin
  foreach t in array array['accounts','asset_types','instruments','assets',
                           'entries','groups','group_members']
  loop
    execute format('alter table public.%I enable row level security', t);
    -- read only own, not deleted
    execute format($p$create policy own_select on public.%I for select to authenticated
                     using (user_id = (select auth.uid()) and deleted_at is null)$p$, t);
    -- insert own
    execute format($p$create policy own_insert on public.%I for insert to authenticated
                     with check (user_id = (select auth.uid()))$p$, t);
    -- update own, not yet deleted (soft delete = update set deleted_at = now())
    execute format($p$create policy own_update on public.%I for update to authenticated
                     using (user_id = (select auth.uid()) and deleted_at is null)
                     with check (user_id = (select auth.uid()))$p$, t);
    -- no delete policy: users cannot hard-delete
  end loop;
end $$;

-- ===== RLS: tables without soft delete =====
alter table public.user_keys enable row level security;
create policy own_select on public.user_keys for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_insert on public.user_keys for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy own_update on public.user_keys for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
-- no delete policy: losing the wrapped keys would lose the data

alter table public.snapshots enable row level security;
create policy own_select on public.snapshots for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_insert on public.snapshots for insert to authenticated
  with check (user_id = (select auth.uid()));
-- no update or delete policy: snapshots are immutable

alter table public.manual_prices enable row level security;
create policy own_rows on public.manual_prices for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ===== RLS: shared market data =====
alter table public.price_cache enable row level security;
alter table public.fx_cache    enable row level security;
create policy read_prices on public.price_cache for select to authenticated using (true);
create policy read_fx     on public.fx_cache    for select to authenticated using (true);
-- Cache writes come only from the get-quotes Edge Function using service_role.

-- ===== RLS: audit log =====
alter table public.audit_log enable row level security;
create policy admin_read on public.audit_log for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
-- no insert/update/delete policies: only the security definer trigger writes here.

-- ===== Audit trigger =====
create function public.write_audit_log() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  v_old    jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_new    jsonb := to_jsonb(new);
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'insert';
  elsif (v_old ->> 'deleted_at') is null and (v_new ->> 'deleted_at') is not null then
    v_action := 'soft_delete';
  else
    v_action := 'update';
  end if;

  -- auth.uid() is the signed-in user (also inside soft_delete()); service_role
  -- writes have no user, so fall back to the row's owner.
  insert into public.audit_log (user_id, table_name, row_id, action, old_payload, new_payload)
  values (coalesce(auth.uid(), (v_new ->> 'user_id')::uuid), tg_table_name, (v_new ->> 'id')::uuid, v_action,
          v_old ->> 'payload', v_new ->> 'payload');
  return new;
end $$;

revoke execute on function public.write_audit_log() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['assets','entries','groups','group_members',
                           'accounts','instruments','asset_types']
  loop
    execute format('create trigger audit after insert or update on public.%I
                    for each row execute function public.write_audit_log()', t);
  end loop;
end $$;

-- ===== Soft delete =====
-- A plain `update ... set deleted_at = now()` fails RLS: the updated row no
-- longer passes own_select. Users call this function instead (rpc/soft_delete).
create function public.soft_delete(p_table text, p_id uuid) returns void
  language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_rows int;
begin
  if p_table is null or not (p_table = any (array['accounts','asset_types','instruments','assets',
                                                  'entries','groups','group_members'])) then
    raise exception 'soft_delete: table % is not allowed', p_table using errcode = '42501';
  end if;
  if v_user is null then
    raise exception 'soft_delete: not signed in' using errcode = '42501';
  end if;

  execute format('update public.%I set deleted_at = now()
                  where id = $1 and user_id = $2 and deleted_at is null', p_table)
    using p_id, v_user;
  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    raise exception 'soft_delete: no row % in %', p_id, p_table using errcode = 'P0001';
  end if;
end $$;

revoke execute on function public.soft_delete(text, uuid) from public, anon;
grant execute on function public.soft_delete(text, uuid) to authenticated;

-- ===== Keep-alive (weekly ping from a scheduled GitHub Action) =====
create function public.keepalive() returns void
  language sql security definer set search_path = '' as $$ select 1 $$;
grant execute on function public.keepalive() to anon;
