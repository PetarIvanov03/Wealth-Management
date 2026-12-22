import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { setupKeys, unlockWithPassphrase } from '../../crypto/crypto';
import { DataSourceError } from '../DataSource';
import { syncAssetTypes } from '../../app/syncAssetTypes';
import { ASSET_TYPE_DEFINITIONS } from '../../domain/assetTypeDefinitions';
import { entryToValues, validateEntry } from '../../domain/forms';
import { parseRules } from '../../domain/rules';
import { valueAsset } from '../../domain/valuation';
import { exportEncryptedBackup, restoreEncryptedBackup } from './backup';
import { createUserKeys, loadUserKeys } from './keys';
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
// Only for tests that need a throwaway user; printed by `npx supabase status`.
const serviceKey = env['WM_LOCAL_SERVICE_ROLE_KEY'] ?? '';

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

  // Needs WM_LOCAL_SERVICE_ROLE_KEY: a backup can only be restored into an empty account.
  it.skipIf(!serviceKey)('a backup from before rateKind restores, keeps its amount and can be edited to APY', async () => {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const passphrase = 'integration test passphrase';
    const testEmail = `${tag}@wm.local`;
    const testPassword = crypto.randomUUID();
    const newUser = async () => {
      const { data, error } = await admin.auth.admin.createUser({ email: testEmail, password: testPassword, email_confirm: true, app_metadata: { role: 'user' } });
      if (error) throw error;
      const client = createClient(url, anonKey, { auth: { persistSession: false } });
      const signIn = await client.auth.signInWithPassword({ email: testEmail, password: testPassword });
      if (signIn.error) throw signIn.error;
      return { id: data.user.id, client };
    };
    const removeUser = async (id: string) => {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw error;
    };

    // The old state: type rules and an encrypted rate entry that do not know rateKind.
    const current = ASSET_TYPE_DEFINITIONS.find((d) => d.code === 'savings_account')!;
    const oldRules = structuredClone(current.rules) as { entryTypes: Record<string, { fields: string[] }> };
    oldRules.entryTypes.rate_change!.fields = ['annualRatePct', 'note'];
    let userId = '';
    try {
      const first = await newUser();
      userId = first.id;
      const setup = await setupKeys(passphrase, { iterations: 1000 });
      await createUserKeys(first.client, first.id, setup.keys);
      const before = new SupabaseDataSource(first.client, { current: setup.dek });
      const [type] = await before.assetTypes.upsertByCode([{ ...current, rules: oldRules }]);
      const asset = await before.assets.create({ assetTypeId: type!.id, accountId: null, instrumentId: null, isArchived: false, sortOrder: 0, payload: { name: 'Test savings', note: '' } });
      await before.entries.create({ assetId: asset.id, entryType: 'valuation', entryDate: '2026-01-01', payload: { amountEur: 10000, note: '' } });
      await before.entries.create({ assetId: asset.id, entryType: 'rate_change', entryDate: '2026-01-01', payload: { annualRatePct: 2.4693, note: 'old' } });
      const backup = JSON.parse(JSON.stringify(await exportEncryptedBackup(first.client)));
      await removeUser(first.id);
      userId = '';

      const second = await newUser();
      userId = second.id;
      await restoreEncryptedBackup(second.client, second.id, backup);
      const dek = await unlockWithPassphrase((await loadUserKeys(second.client))!, passphrase);
      const after = new SupabaseDataSource(second.client, { current: dek });
      expect(await syncAssetTypes(after)).toBe(true);
      const rules = parseRules((await after.assetTypes.list()).find((t) => t.code === 'savings_account')!.rules);
      expect(rules.entryTypes.rate_change!.fields).toContain('rateKind');

      const amount = async () =>
        valueAsset({ asset, rules, entries: await after.entries.list(), instrument: null, market: { getPrice: () => null, fxToEur: () => null }, asOf: '2027-01-01' }).currentValue;
      const rateEntry = async () => (await after.entries.list()).find((e) => e.entryType === 'rate_change')!;
      // Syncing the types leaves the entry itself alone.
      const old = await rateEntry();
      expect(old.payload).toEqual({ annualRatePct: 2.4693, note: 'old' });
      const oldAmount = await amount();
      expect(oldAmount).toBeCloseTo(10000 * (1 + 2.4693 / 100 / 365) ** 365, 6);

      const save = async (changes: Record<string, string>) => {
        const r = validateEntry(rules, 'rate_change', old.entryDate, { ...entryToValues(old), ...changes });
        if (!r.ok) throw new Error(JSON.stringify(r.errors));
        await after.entries.update(old.id, { ...r.entry, assetId: asset.id });
      };
      await save({});
      expect(await amount()).toBe(oldAmount);
      await save({ annualRatePct: '2.50', rateKind: 'apy' });
      expect((await rateEntry()).payload).toEqual({ annualRatePct: 2.5, rateKind: 'apy', note: 'old' });
      expect(await amount()).toBeCloseTo(10250, 6);
      expect(Math.abs((await amount()) - oldAmount)).toBeLessThan(0.01);
    } finally {
      if (userId) await removeUser(userId);
    }
  });

  it('wraps database errors', async () => {
    await expect(ds.accounts.update('00000000-0000-4000-8000-0000000000ff', { name: 'x', kind: 'y' })).rejects.toBeInstanceOf(
      DataSourceError,
    );
  });
});
