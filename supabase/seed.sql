-- Wealth Management: LOCAL seed with made-up data.
--
-- Run automatically by `npx supabase db reset` against the local stack only.
-- Never run it on production: the real seed lives in the private repo.
-- Every ticker, name and price below is invented.
--
-- Not seeded: user_keys, transactions, manual_assets, valuations, snapshots.
-- They need the browser (encryption), so they are created from the app after
-- unlocking with a local test passphrase.

-- ===== Local test user (local stack only) =====
-- Email: dev@wealth.test   Password: local-dev-only
do $$
declare
  v_user uuid := '00000000-0000-4000-8000-000000000001';
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
    'dev@wealth.test', extensions.crypt('local-dev-only', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(),
    '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), v_user, v_user::text,
    jsonb_build_object('sub', v_user::text, 'email', 'dev@wealth.test', 'email_verified', true),
    'email', now(), now(), now()
  );
end $$;

-- ===== Made-up portfolio =====
do $$
declare
  v_user   uuid := '00000000-0000-4000-8000-000000000001';
  v_broker uuid;
  v_pie    uuid;
begin
  insert into public.accounts (user_id, name, kind) values
    (v_user, 'Demo Broker', 'broker')
  returning id into v_broker;

  insert into public.accounts (user_id, name, kind) values
    (v_user, 'Demo Dealer', 'dealer'),
    (v_user, 'Home',        'physical');

  insert into public.instruments (user_id, asset_type, symbol, exchange, api_symbol, isin, name, currency) values
    (v_user, 'etf',  'WRLD', 'XETRA', 'WRLD.XETRA', null, 'Demo World Equity Acc', 'EUR'),
    (v_user, 'etf',  'EURQ', 'XETRA', 'EURQ.XETRA', null, 'Demo Europe Equity Acc', 'EUR'),
    (v_user, 'etf',  'USEQ', 'LSE',   'USEQ.LSE',   null, 'Demo US Equity Acc',    'GBP'),
    (v_user, 'gold', 'XAU',  null,    'XAU',        null, 'Gold',                  'EUR');

  insert into public.pies (user_id, account_id, name) values
    (v_user, v_broker, 'Demo Pie')
  returning id into v_pie;

  insert into public.pie_slices (pie_id, instrument_id, user_id, target_weight_pct)
  select v_pie, i.id, v_user, w.pct
  from (values ('WRLD.XETRA', 60), ('EURQ.XETRA', 40)) as w(api_symbol, pct)
  join public.instruments i on i.user_id = v_user and i.api_symbol = w.api_symbol;

  insert into public.gold_products (user_id, name, grams_per_unit, buyback_discount_pct) values
    (v_user, 'Demo 1 g bar',  1,  6.00),
    (v_user, 'Demo 10 g bar', 10, 3.00);

  -- The made-up symbols are unknown to the price APIs, so the app falls back to
  -- these manual prices locally.
  insert into public.manual_prices (user_id, api_symbol, price, currency) values
    (v_user, 'WRLD.XETRA', 125.40, 'EUR'),
    (v_user, 'EURQ.XETRA',  48.10, 'EUR'),
    (v_user, 'USEQ.LSE',    96.75, 'GBP'),
    (v_user, 'XAU',        118.00, 'EUR');  -- EUR per gram
end $$;

-- ===== Shared market data (made-up) =====
insert into public.fx_cache (base, quote, rate, rate_date) values
  ('GBP', 'EUR', 1.17000000, current_date);
