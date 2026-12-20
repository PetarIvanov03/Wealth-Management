import type { SupabaseClient } from '@supabase/supabase-js';
import { DataSourceError } from '../DataSource';

// Encrypted backup: every row of the user's tables exactly as stored (payloads
// stay ciphertext) plus the wrapped keys. Produced and restored in the browser.
// Useless without the passphrase or the recovery code.

export const BACKUP_FORMAT = 'wealth-management-encrypted-backup';

/** Restore order follows the foreign keys. */
export const BACKUP_TABLES = ['accounts', 'asset_types', 'instruments', 'assets', 'entries', 'groups', 'group_members', 'snapshots', 'manual_prices'] as const;
type Table = (typeof BACKUP_TABLES)[number];

export interface EncryptedBackup {
  format: typeof BACKUP_FORMAT;
  version: 1;
  createdAt: string;
  userKeys: Record<string, unknown>;
  tables: Record<Table, Record<string, unknown>[]>;
}

const strip = (row: Record<string, unknown>) => {
  const { user_id: _u, deleted_at: _d, ...rest } = row;
  return rest;
};

export async function exportEncryptedBackup(db: SupabaseClient): Promise<EncryptedBackup> {
  const tables = {} as EncryptedBackup['tables'];
  for (const t of BACKUP_TABLES) {
    const { data, error } = await db.from(t).select('*');
    if (error) throw new DataSourceError(error.message, error.code);
    tables[t] = (data as Record<string, unknown>[]).map(strip);
  }
  const { data: keys, error } = await db.from('user_keys').select('*').maybeSingle();
  if (error) throw new DataSourceError(error.message, error.code);
  if (!keys) throw new DataSourceError('No keys to back up');
  const { user_id: _u, ...userKeys } = keys as Record<string, unknown>;
  return { format: BACKUP_FORMAT, version: 1, createdAt: new Date().toISOString(), userKeys, tables };
}

export function isEncryptedBackup(x: unknown): x is EncryptedBackup {
  const b = x as EncryptedBackup;
  return !!b && b.format === BACKUP_FORMAT && b.version === 1 && typeof b.tables === 'object' && typeof b.userKeys === 'object';
}

/**
 * Restores a backup into the signed-in user's account, which must have no data
 * yet. Rows keep their ids; user_id comes from the session. The wrapped keys
 * replace the current ones, so afterwards the backup's passphrase unlocks.
 */
export async function restoreEncryptedBackup(db: SupabaseClient, userId: string, backup: EncryptedBackup, onProgress?: (done: number, total: number) => void): Promise<void> {
  const total = BACKUP_TABLES.reduce((n, t) => n + (backup.tables[t]?.length ?? 0), 0);
  let done = 0;
  for (const t of BACKUP_TABLES) {
    const rows = backup.tables[t] ?? [];
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const { error } = await db.from(t).insert(chunk);
      if (error) throw new DataSourceError(`${t}: ${error.message}`, error.code);
      done += chunk.length;
      onProgress?.(done, total);
    }
  }
  const { created_at: _c, ...keys } = backup.userKeys;
  const { error } = await db.from('user_keys').upsert({ ...keys, user_id: userId, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw new DataSourceError(`user_keys: ${error.message}`, error.code);
}
