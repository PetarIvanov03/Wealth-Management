import { describe, expect, it } from 'vitest';
import demoJson from '../../../../sample-data/demo.json';
import { ASSET_TYPE_DEFINITIONS } from '../../domain/assetTypeDefinitions';
import { DataSourceError } from '../DataSource';
import { DemoDataSource } from './DemoDataSource';
import { DEMO_PRICES } from './demoPrices';
import { loadDemo } from './loadDemo';

describe('DemoDataSource', () => {
  it('loads every object from demo.json', async () => {
    const ds = await loadDemo();
    expect(ds.kind).toBe('demo');
    expect(await ds.accounts.list()).toHaveLength(demoJson.accounts.length);
    expect(await ds.instruments.list()).toHaveLength(demoJson.instruments.length);
    expect(await ds.assets.list()).toHaveLength(demoJson.assets.length);
    expect(await ds.entries.list()).toHaveLength(demoJson.entries.length);
    expect(await ds.groups.list()).toHaveLength(demoJson.groups.length);
    const members = demoJson.groups.reduce((n, g) => n + g.members.length, 0);
    expect(await ds.groupMembers.list()).toHaveLength(members);
    expect((await ds.assetTypes.list()).map((t) => t.code)).toEqual(ASSET_TYPE_DEFINITIONS.map((t) => t.code));
  });

  it('maps keys to ids and resolves every reference', async () => {
    const ds = await loadDemo();
    const accounts = new Set((await ds.accounts.list()).map((a) => a.id));
    const instruments = new Set((await ds.instruments.list()).map((i) => i.id));
    const types = new Set((await ds.assetTypes.list()).map((t) => t.id));
    const assets = await ds.assets.list();
    const assetIds = new Set(assets.map((a) => a.id));

    for (const a of assets) {
      expect(types.has(a.assetTypeId)).toBe(true);
      if (a.accountId) expect(accounts.has(a.accountId)).toBe(true);
      if (a.instrumentId) expect(instruments.has(a.instrumentId)).toBe(true);
    }
    for (const e of await ds.entries.list()) expect(assetIds.has(e.assetId)).toBe(true);
    for (const m of await ds.groupMembers.list()) expect(assetIds.has(m.assetId)).toBe(true);
    // Ids are UUIDs, not the import keys.
    expect(assets.every((a) => /^[0-9a-f-]{36}$/.test(a.id))).toBe(true);
  });

  it('keeps names and per-asset fields in the payload', async () => {
    const ds = await loadDemo();
    const gold = (await ds.assets.list()).find((a) => a.payload.name === '10 g bar');
    expect(gold?.payload).toMatchObject({ name: '10 g bar', gramsPerUnit: 10, discountPct: 3, note: '' });
    expect(gold?.payload).not.toHaveProperty('key');
    expect(gold?.payload).not.toHaveProperty('type');
  });

  it('types entry payloads by entry type', async () => {
    const ds = await loadDemo();
    const entries = await ds.entries.list();
    const sell = entries.find((e) => e.entryType === 'sell');
    expect(sell?.entryType === 'sell' && sell.payload.quantity).toBe(1.5);
    const rate = entries.filter((e) => e.entryType === 'rate_change');
    expect(rate.map((e) => (e.entryType === 'rate_change' ? e.payload.annualRatePct : null))).toEqual([2.5, 2.1]);
  });

  it('soft delete hides the row and a second delete fails', async () => {
    const ds = await loadDemo();
    const [first] = await ds.entries.list();
    await ds.entries.softDelete(first!.id);
    expect((await ds.entries.list()).some((e) => e.id === first!.id)).toBe(false);
    await expect(ds.entries.softDelete(first!.id)).rejects.toBeInstanceOf(DataSourceError);
  });

  it('update replaces the value and keeps the id', async () => {
    const ds = await loadDemo();
    const [acc] = await ds.accounts.list();
    const updated = await ds.accounts.update(acc!.id, { name: 'Renamed', kind: acc!.kind });
    expect(updated).toEqual({ id: acc!.id, name: 'Renamed', kind: acc!.kind });
    expect((await ds.accounts.list()).find((a) => a.id === acc!.id)?.name).toBe('Renamed');
  });

  it('returns copies, so callers cannot change the store', async () => {
    const ds = await loadDemo();
    const [asset] = await ds.assets.list();
    asset!.payload.name = 'Mutated';
    expect((await ds.assets.list())[0]!.payload.name).not.toBe('Mutated');
  });

  it('each load is a fresh copy (changes are lost on reload)', async () => {
    const a = await loadDemo();
    await a.accounts.create({ name: 'Extra', kind: 'other' });
    const b = await loadDemo();
    expect(await b.accounts.list()).toHaveLength(demoJson.accounts.length);
  });

  it('serves constant demo prices with source "Demo"', async () => {
    const ds = await loadDemo();
    const quotes = await ds.quotes.getQuotes(['WRLD.XETRA', 'USEQ.LSE', 'XAU', 'UNKNOWN']);
    expect(quotes.map((q) => q.apiSymbol)).toEqual(['WRLD.XETRA', 'USEQ.LSE', 'XAU']);
    for (const q of quotes) {
      expect(q.source).toBe('Demo');
      expect(q.price).toBe(DEMO_PRICES[q.apiSymbol]!.price);
      expect(q.stale).toBe(false);
      expect(q.priceTime).not.toBeNull();
    }
    expect(quotes[1]!.currency).toBe('GBP');
    expect((await ds.quotes.getFx('GBP', 'EUR'))?.rate).toBeGreaterThan(1);
    expect((await ds.quotes.getFx('EUR', 'EUR'))?.rate).toBe(1);
    expect(await ds.quotes.getFx('USD', 'EUR')).toBeNull();
  });

  it('has a demo price for every demo instrument', () => {
    for (const ins of demoJson.instruments) expect(DEMO_PRICES[ins.apiSymbol]).toBeDefined();
  });

  it('a manual price overrides the demo price', async () => {
    const ds = await loadDemo();
    await ds.manualPrices.upsert({ apiSymbol: 'XAU', price: 100, currency: 'EUR' });
    const [q] = await ds.quotes.getQuotes(['XAU']);
    expect(q).toMatchObject({ price: 100, source: 'manual', manual: true });
    await ds.manualPrices.remove('XAU');
    expect((await ds.quotes.getQuotes(['XAU']))[0]!.source).toBe('Demo');
  });

  it('snapshots are append-only, one per month', async () => {
    const ds = await loadDemo();
    const payload = { netWorth: 1, investments: 1, cash: 0, other: 0, liabilities: 0, byCategory: {}, byAsset: {} };
    await ds.snapshots.create({ snapshotMonth: '2026-11-01', payload });
    await ds.snapshots.create({ snapshotMonth: '2026-10-01', payload });
    expect((await ds.snapshots.list()).map((s) => s.snapshotMonth)).toEqual(['2026-10-01', '2026-11-01']);
    await expect(ds.snapshots.create({ snapshotMonth: '2026-11-01', payload })).rejects.toThrow('already exists');
  });

  it('rejects invalid demo data', async () => {
    await expect(DemoDataSource.fromImport({ format: 'x' }, ASSET_TYPE_DEFINITIONS)).rejects.toThrow('Invalid demo data');
  });

  it('rejects an asset type that is not defined in code', async () => {
    const data = structuredClone(demoJson);
    data.assets[0]!.type = 'yacht';
    await expect(DemoDataSource.fromImport(data, ASSET_TYPE_DEFINITIONS)).rejects.toThrow('Unknown asset type "yacht"');
  });
});
