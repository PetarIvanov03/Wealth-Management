-- Wealth Management: LOCAL seed (Docker only).
--
-- Run automatically by `npx supabase db reset`. Never run it on production.
-- Creates two local test users and nothing else: portfolio data has encrypted
-- payloads, so it is loaded through the Import screen (e.g. sample-data/demo.json)
-- with a local test passphrase.
--
--   username  role   login (Supabase Auth)   password (local only)
--   admin     admin  admin@wm.local          local-admin-only
--   user      user   user@wm.local           local-user-only

do $$
declare
  u record;
begin
  for u in
    select * from (values
      ('00000000-0000-4000-8000-000000000001'::uuid, 'admin', 'admin', 'local-admin-only'),
      ('00000000-0000-4000-8000-000000000002'::uuid, 'user',  'user',  'local-user-only')
    ) as t(id, username, role, password)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated',
      u.username || '@wm.local', extensions.crypt(u.password, extensions.gen_salt('bf')), now(),
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'),
                         'role', u.role, 'must_change_password', false),
      jsonb_build_object('username', u.username), now(), now(),
      '', '', '', ''
    );

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), u.id, u.id::text,
      jsonb_build_object('sub', u.id::text, 'email', u.username || '@wm.local', 'email_verified', true),
      'email', now(), now(), now()
    );
  end loop;
end $$;
