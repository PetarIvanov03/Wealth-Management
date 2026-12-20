// admin: actions that need the service key. Checks the caller's role from the
// verified JWT (app_metadata.role, not editable by users).
//
//   password-changed   any signed-in user, for themselves: clears must_change_password
//   list-users         admin
//   create-user        admin: { username, role } → temporary password, shown once
//   set-active         admin: { userId, active } (deactivate = Auth ban; data kept)
//   reset-password     admin: { userId } → temporary password, shown once
//   full-backup        admin: every table as stored (ciphertext) + wrapped keys
//
// The admin never sees decrypted data and cannot import into another account.

import { createClient, type User } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, env, error, json } from '../_shared/http.ts';

const DOMAIN = 'wm.local';
const USERNAME = /^[a-z0-9._-]{1,64}$/;
const BAN_FOREVER = '876000h'; // 100 years
const BACKUP_TABLES = ['user_keys', 'accounts', 'asset_types', 'instruments', 'assets', 'entries', 'groups', 'group_members', 'snapshots', 'manual_prices', 'audit_log'];

/** 20 characters from an unambiguous alphabet (~115 bits). */
function temporaryPassword(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

function userView(u: User) {
  const meta = (u.app_metadata ?? {}) as Record<string, unknown>;
  const banned = !!u.banned_until && new Date(u.banned_until).getTime() > Date.now();
  return {
    id: u.id,
    username: (u.email ?? '').replace(`@${DOMAIN}`, ''),
    role: meta.role === 'admin' ? 'admin' : 'user',
    active: !banned,
    mustChangePassword: meta.must_change_password === true,
    createdAt: u.created_at,
    lastSignInAt: u.last_sign_in_at ?? null,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return error(405, 'POST only');
  const auth = req.headers.get('Authorization');
  if (!auth) return error(401, 'Sign in first');

  const userDb = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: me } = await userDb.auth.getUser();
  if (!me.user) return error(401, 'Sign in first');
  const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const isAdmin = (me.user.app_metadata as Record<string, unknown> | undefined)?.role === 'admin';

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return error(400, 'Expected JSON');
  }
  const action = String(body.action ?? '');

  if (action === 'password-changed') {
    const meta = { ...(me.user.app_metadata ?? {}), must_change_password: false };
    const { error: e } = await service.auth.admin.updateUserById(me.user.id, { app_metadata: meta });
    return e ? error(500, e.message) : json({ ok: true });
  }

  if (!isAdmin) return error(403, 'Admins only');

  switch (action) {
    case 'list-users': {
      const { data, error: e } = await service.auth.admin.listUsers({ perPage: 1000 });
      if (e) return error(500, e.message);
      return json({ users: data.users.map(userView).sort((a, b) => a.username.localeCompare(b.username)) });
    }
    case 'create-user': {
      const username = String(body.username ?? '').trim().toLowerCase();
      const role = body.role === 'admin' ? 'admin' : 'user';
      if (!USERNAME.test(username)) return error(400, 'Use lowercase letters, digits, ".", "_" or "-"');
      const password = temporaryPassword();
      const { data, error: e } = await service.auth.admin.createUser({
        email: `${username}@${DOMAIN}`,
        password,
        email_confirm: true,
        app_metadata: { role, must_change_password: true },
        user_metadata: { username },
      });
      if (e) return error(e.message.toLowerCase().includes('already') ? 409 : 500, e.message.toLowerCase().includes('already') ? 'This username is taken' : e.message);
      return json({ user: userView(data.user), temporaryPassword: password });
    }
    case 'set-active': {
      const userId = String(body.userId ?? '');
      if (userId === me.user.id) return error(400, 'You cannot deactivate yourself');
      const { data, error: e } = await service.auth.admin.updateUserById(userId, { ban_duration: body.active ? 'none' : BAN_FOREVER });
      return e ? error(500, e.message) : json({ user: userView(data.user) });
    }
    case 'reset-password': {
      const userId = String(body.userId ?? '');
      const { data: target, error: ge } = await service.auth.admin.getUserById(userId);
      if (ge || !target.user) return error(404, 'No such user');
      const password = temporaryPassword();
      const { data, error: e } = await service.auth.admin.updateUserById(userId, {
        password,
        app_metadata: { ...(target.user.app_metadata ?? {}), must_change_password: true },
      });
      return e ? error(500, e.message) : json({ user: userView(data.user), temporaryPassword: password });
    }
    case 'full-backup': {
      const tables: Record<string, unknown[]> = {};
      for (const t of BACKUP_TABLES) {
        const rows: unknown[] = [];
        for (let from = 0; ; from += 1000) {
          const { data, error: e } = await service.from(t).select('*').range(from, from + 999);
          if (e) return error(500, `${t}: ${e.message}`);
          rows.push(...data);
          if (data.length < 1000) break;
        }
        tables[t] = rows;
      }
      const { data: users } = await service.auth.admin.listUsers({ perPage: 1000 });
      return json({
        format: 'wealth-management-full-backup',
        version: 1,
        createdAt: new Date().toISOString(),
        note: 'All users. Payloads are ciphertext and keys are wrapped: restorable, not readable.',
        users: users.users.map(userView),
        tables,
      });
    }
    default:
      return error(400, `Unknown action "${action}"`);
  }
});
