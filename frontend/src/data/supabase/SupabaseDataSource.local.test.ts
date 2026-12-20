import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { setupKeys, unlockWithPassphrase } from '../../crypto/crypto';
import { DataSourceError } from '../DataSource';
import { exportEncryptedBackup } from './backup';
import { loadUserKeys } from './keys';
import { LockedError, SupabaseDataSource, type KeyHolder } from './SupabaseDataSource';

// Integration test against the local Supabase stack in Docker. Run with
// `npm run test:local` after `npx supabase start` / `npx supabase db reset`.
// URL and anon key come from frontend/.env.local; the login is the local seed
// user from supabase/seed.sql (local only, never production).

const env = import.meta.env;
const url = env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const anonKey = env.VITE_SUPABASE_ANON_KEY ?? '';
const email = `${env['WM_LOCAL_USERNAME'] ?? 'user'}@wm.local`;
const password = env['WM_LOCAL_PASSWORD'] ?? 'local-user-only';

if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  throw new Error(`Refusing to run integration tests against a non-local Supabase: ${url}`);
}

describe('SupabaseDataSource (local Docker)', () => {
  let ds: SupabaseDataSource;
  let db: ReturnType<typeof createClient>;
  const holder: KeyHolder = { current: null };
  const tag = `it-${Date.now()}`;

  beforeAll(async () => {
    db = createClient(url, anonKey, { auth: { persistSession: false } });
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
    ds = new SupabaseDataSource(db, holder);
    // An in-memory DEK for this test run (the user_keys row is not touched here).
    holder.current = (await setupKeys('integration test passphrase', { iterations: 1000 })).dek;
  });

  it('creates, lists, updates and soft-deletes an account', async () => {
    const created = await ds.accounts.create({ name: `${tag} broker`, kind: 'broker' });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect((await ds.accounts.list()).some((a) => a.id === created.id)).toBe(true);

    const updated = await ds.accounts.update(created.id, { name: `${tag} renamed`, kind: 'broker' });
    expect(updated.name).toBe(`${tag} renamed`);

    await ds.accounts.softDelete(created.id);
    expect((await ds.accounts.list()).some((a) => a.id === created.id)).toBe(false);
    // Deleted rows are gone for good: a second soft delete matches nothing.
    await expect(ds.accounts.softDelete(created.id)).rejects.toMatchObject({ code: 'P0001' });
  });

  it('round-trips an instrument, a group and a member', async () => {
    const ins = await ds.instruments.create({
      symbol: 'TEST',
      exchange: 'XETRA',
      apiSymbol: `${tag}.XETRA`,
      isin: null,
      name: 'Test Fund',
      currency: 'EUR',
      priceSource: 'eodhd',
    });
    expect(ins).toMatchObject({ apiSymbol: `${tag}.XETRA`, currency: 'EUR', isin: null });
    const group = await ds.groups.create({ kind: 'pie', accountId: null, name: `${tag} pie` });
    expect(group.accountId).toBeNull();
    await ds.instruments.softDelete(ins.id);
    await ds.groups.softDelete(group.id);
  });

  it('upserts asset types by code', async () => {
    const code = `${tag}_type`;
    const [first] = await ds.assetTypes.upsertByCode([{ code, name: 'Test', rules: { a: 1 }, sortOrder: 99 }]);
    const [second] = await ds.assetTypes.upsertByCode([{ code, name: 'Test 2', rules: { a: 2 }, sortOrder: 99 }]);
    expect(second!.id).toBe(first!.id);
    expect(second).toMatchObject({ name: 'Test 2', rules: { a: 2 } });
    await ds.assetTypes.list().then((types) => expect(types.some((t) => t.code === code)).toBe(true));
    await ds.accounts.softDelete(first!.id).catch(() => undefined); // wrong table: must not delete
    expect((await ds.assetTypes.list()).some((t) => t.id === first!.id)).toBe(true);
  });

  it('upserts and removes a manual price', async () => {
    const apiSymbol = `${tag}.LSE`;
    const p = await ds.manualPrices.upsert({ apiSymbol, price: 12.345678, currency: 'GBP' });
    expect(p).toMatchObject({ apiSymbol, price: 12.345678, currency: 'GBP' });
    await ds.manualPrices.upsert({ apiSymbol, price: 13, currency: 'GBP' });
    expect((await ds.manualPrices.list()).find((m) => m.apiSymbol === apiSymbol)?.price).toBe(13);
    await ds.manualPrices.remove(apiSymbol);
    expect((await ds.manualPrices.list()).some((m) => m.apiSymbol === apiSymbol)).toBe(false);
  });

  it('encrypts asset and entry payloads; the database sees only ciphertext', async () => {
    const [type] = await ds.assetTypes.upsertByCode([{ code: `${tag}_cash`, name: 'Cash', rules: {}, sortOrder: 98 }]);
    const asset = await ds.assets.create({ assetTypeId: type!.id, accountId: null, instrumentId: null, isArchived: false, sortOrder: 1, payload: { name: 'Secret wallet', note: '' } });
    expect(asset.payload.name).toBe('Secret wallet');
    const entry = await ds.entries.create({ assetId: asset.id, entryType: 'valuation', entryDate: '2026-12-01', payload: { amountEur: 123.45, note: 'x' } });
    expect(entry.payload).toEqual({ amountEur: 123.45, note: 'x' });

    const raw = (await db.from('assets').select('payload').eq('id', asset.id).single()) as unknown as { data: { payload: string } };
    expect(String(raw.data!.payload)).toMatch(/^v1:/);
    expect(String(raw.data!.payload)).not.toContain('Secret');
    const rawEntry = (await db.from('entries').select('payload, entry_type, entry_date').eq('id', entry.id).single()) as unknown as { data: { payload: string } };
    expect(rawEntry.data).toMatchObject({ entry_type: 'valuation', entry_date: '2026-12-01' });
    expect(String(rawEntry.data!.payload)).not.toContain('123.45');

    const listed = (await ds.entries.list()).find((e) => e.id === entry.id);
    expect(listed?.payload).toEqual({ amountEur: 123.45, note: 'x' });
    const updated = await ds.assets.update(asset.id, { ...asset, payload: { name: 'Renamed', note: '' } });
    expect(updated.payload.name).toBe('Renamed');

    await ds.entries.softDelete(entry.id);
    await ds.assets.softDelete(asset.id);
    expect((await ds.assets.list()).some((a) => a.id === asset.id)).toBe(false);
  });

  it('locked: payload tables refuse to work', async () => {
    const dek = holder.current;
    holder.current = null;
    await expect(ds.assets.list()).rejects.toBeInstanceOf(LockedError);
    holder.current = dek;
  });

  it('quotes fall back to the shared cache and manual prices when get-quotes is not running', async () => {
    const sym = `${tag}.MAN`;
    await ds.manualPrices.upsert({ apiSymbol: sym, price: 7, currency: 'EUR' });
    const quotes = await ds.quotes.getQuotes([sym]);
    expect(quotes).toContainEqual(expect.objectContaining({ apiSymbol: sym, price: 7, manual: true }));
    await ds.manualPrices.remove(sym);
  });

  it('reads the user_keys row and exports an encrypted backup', async () => {
    const keys = await loadUserKeys(db);
    if (keys) await expect(unlockWithPassphrase(keys, 'definitely not it!')).rejects.toThrow('Wrong passphrase');
    if (keys) {
      const backup = await exportEncryptedBackup(db);
      expect(backup.format).toBe('wealth-management-encrypted-backup');
      expect(Object.keys(backup.tables)).toContain('entries');
    }
  });

  it('wraps database errors', async () => {
    await expect(ds.accounts.update('00000000-0000-4000-8000-0000000000ff', { name: 'x', kind: 'y' })).rejects.toBeInstanceOf(
      DataSourceError,
    );
  });
});
