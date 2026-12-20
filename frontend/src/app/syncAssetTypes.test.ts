import { describe, expect, it } from 'vitest';
import { DemoDataSource } from '../data/demo/DemoDataSource';
import { ASSET_TYPE_DEFINITIONS } from '../domain/assetTypeDefinitions';
import { stableStringify, syncAssetTypes } from './syncAssetTypes';

describe('syncAssetTypes', () => {
  it('ignores key order (jsonb reorders keys)', () => {
    expect(stableStringify({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(stableStringify({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));
  });
  it('writes only when the definitions differ', async () => {
    const ds = new DemoDataSource();
    expect(await syncAssetTypes(ds)).toBe(true);
    expect(await syncAssetTypes(ds)).toBe(false);
    // simulate jsonb key reordering
    const [etf] = await ds.assetTypes.list();
    const reordered = Object.fromEntries(Object.entries(etf!.rules as object).reverse());
    await ds.assetTypes.upsertByCode([{ code: etf!.code, name: etf!.name, sortOrder: etf!.sortOrder, rules: reordered }]);
    expect(await syncAssetTypes(ds)).toBe(false);
    expect((await ds.assetTypes.list()).map((t) => t.code)).toEqual(ASSET_TYPE_DEFINITIONS.map((t) => t.code));
  });
});
