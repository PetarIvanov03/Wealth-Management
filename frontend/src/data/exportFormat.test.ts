import { describe, expect, it } from 'vitest';
import { ASSET_TYPE_DEFINITIONS, ASSET_TYPE_RULES } from '../domain/assetTypeDefinitions';
import { checkImportAgainstRules } from '../domain/importRules';
import { computePortfolio, marketFrom } from '../domain/portfolio';
import { DemoDataSource } from './demo/DemoDataSource';
import { DEMO_FX, DEMO_PRICES } from './demo/demoPrices';
import { loadDemo } from './demo/loadDemo';
import type { DataSource } from './DataSource';
import { exportPlain } from './exportFormat';
import { parseImportFile } from './importFormat';
import demoJson from '../../../sample-data/demo.json';

const rulesByCode = new Map(Object.entries(ASSET_TYPE_RULES));
const market = marketFrom(DEMO_PRICES, { GBP: DEMO_FX['GBP/EUR']! });

async function totals(ds: DataSource) {
  const [assets, assetTypes, entries, instruments] = await Promise.all([ds.assets.list(), ds.assetTypes.list(), ds.entries.list(), ds.instruments.list()]);
  return computePortfolio({ assets, assetTypes, entries, instruments, market, asOf: '2026-12-20' }).totals;
}

describe('plain export', () => {
  it('round-trips: export → parse → import gives the same totals', async () => {
    const a = await loadDemo();
    const json = JSON.parse(JSON.stringify(await exportPlain(a)));
    const parsed = parseImportFile(json);
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
    const b = await DemoDataSource.fromImport(json, ASSET_TYPE_DEFINITIONS);
    expect(await totals(b)).toEqual(await totals(a));
    expect((await b.groupMembers.list()).length).toBe(2);
  });
});

describe('rateKind in export and import', () => {
  it('survives import → export → import; an entry without it stays without it', async () => {
    const file = structuredClone(demoJson) as { entries: Record<string, unknown>[] };
    const [first] = file.entries.filter((e) => e.type === 'rate_change');
    first!.rateKind = 'apy';
    const kinds = async (ds: DataSource) => (await ds.entries.list()).flatMap((e) => (e.entryType === 'rate_change' ? [[e.entryDate, e.payload.rateKind]] : []));
    const expected = [['2026-01-01', 'apy'], ['2026-08-01', undefined]];

    const a = await DemoDataSource.fromImport(file, ASSET_TYPE_DEFINITIONS);
    expect(await kinds(a)).toEqual(expected);
    const json = JSON.parse(JSON.stringify(await exportPlain(a)));
    const b = await DemoDataSource.fromImport(json, ASSET_TYPE_DEFINITIONS);
    expect(await kinds(b)).toEqual(expected);
    expect(await totals(b)).toEqual(await totals(a));
  });
});

describe('checkImportAgainstRules', () => {
  it('accepts the demo data', () => {
    const parsed = parseImportFile(demoJson);
    if (!parsed.ok) throw new Error('demo invalid');
    expect(checkImportAgainstRules(parsed.data, rulesByCode)).toEqual([]);
  });
  it('reports wrong entry types, missing fields and instruments', () => {
    const data = structuredClone(demoJson) as typeof demoJson & { assets: Record<string, unknown>[]; entries: Record<string, unknown>[] };
    data.entries.push({ key: 'bad', asset: 'a-car', type: 'deposit', date: '2026-01-01', amountEur: 1 });
    delete data.assets[3]!.gramsPerUnit;
    (data.assets[0] as Record<string, unknown>).instrument = null;
    const parsed = parseImportFile(data);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    expect(checkImportAgainstRules(parsed.data, rulesByCode)).toEqual([
      { path: 'assets[0].instrument', message: 'A etf asset needs an instrument' },
      { path: 'assets[3].gramsPerUnit', message: 'Required' },
      { path: `entries[${demoJson.entries.length}].type`, message: '"deposit" is not allowed for a vehicle asset' },
    ]);
  });
});
