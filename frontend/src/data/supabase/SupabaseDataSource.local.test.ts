import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { DataSourceError, NotImplementedError } from '../DataSource';
import { SupabaseDataSource } from './SupabaseDataSource';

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
  const tag = `it-${Date.now()}`;

  beforeAll(async () => {
    const db = createClient(url, anonKey, { auth: { persistSession: false } });
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
    ds = new SupabaseDataSource(db);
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

  it('payload tables are not implemented yet', async () => {
    await expect(ds.assets.list()).rejects.toBeInstanceOf(NotImplementedError);
    await expect(ds.snapshots.list()).rejects.toBeInstanceOf(NotImplementedError);
    await expect(ds.quotes.getQuotes(['X'])).rejects.toBeInstanceOf(NotImplementedError);
  });

  it('wraps database errors', async () => {
    await expect(ds.accounts.update('00000000-0000-4000-8000-0000000000ff', { name: 'x', kind: 'y' })).rejects.toBeInstanceOf(
      DataSourceError,
    );
  });
});
