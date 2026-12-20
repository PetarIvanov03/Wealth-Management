import type { SupabaseClient } from '@supabase/supabase-js';
import type { UserKeyMaterial } from '../../crypto/crypto';
import { DataSourceError } from '../DataSource';

// The user_keys row: wrapped keys and salts only (safe to store; useless without
// the passphrase or the recovery code). One row per user; never deleted.

type Row = Record<string, unknown>;
const COLUMNS = 'kdf_salt, kdf_iterations, wrapped_dek, recovery_salt, wrapped_dek_recovery';

function fromRow(r: Row): UserKeyMaterial {
  return {
    kdfSalt: String(r.kdf_salt),
    kdfIterations: Number(r.kdf_iterations),
    wrappedDek: String(r.wrapped_dek),
    recoverySalt: String(r.recovery_salt ?? ''),
    wrappedDekRecovery: String(r.wrapped_dek_recovery ?? ''),
  };
}

function toRow(k: UserKeyMaterial): Row {
  return {
    kdf_salt: k.kdfSalt,
    kdf_iterations: k.kdfIterations,
    wrapped_dek: k.wrappedDek,
    recovery_salt: k.recoverySalt,
    wrapped_dek_recovery: k.wrappedDekRecovery,
    updated_at: new Date().toISOString(),
  };
}

/** The signed-in user's key material, or null before the first-run setup. */
export async function loadUserKeys(db: SupabaseClient): Promise<UserKeyMaterial | null> {
  const { data, error } = await db.from('user_keys').select(COLUMNS).maybeSingle();
  if (error) throw new DataSourceError(error.message, error.code);
  return data ? fromRow(data as Row) : null;
}

/** First run: insert the row. Fails if one already exists (never overwrite keys silently). */
export async function createUserKeys(db: SupabaseClient, userId: string, keys: UserKeyMaterial): Promise<void> {
  const { error } = await db.from('user_keys').insert({ user_id: userId, ...toRow(keys) });
  if (error) throw new DataSourceError(error.message, error.code);
}

/** Change passphrase / new recovery code / recovery: only the wrapped copies and salts change. */
export async function updateUserKeys(db: SupabaseClient, userId: string, keys: UserKeyMaterial): Promise<void> {
  const { error, count } = await db.from('user_keys').update(toRow(keys), { count: 'exact' }).eq('user_id', userId);
  if (error) throw new DataSourceError(error.message, error.code);
  if (count === 0) throw new DataSourceError('No key row to update', 'P0001');
}
