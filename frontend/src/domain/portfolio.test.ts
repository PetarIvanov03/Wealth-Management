import { describe, expect, it } from 'vitest';
import { loadDemo } from '../data/demo/loadDemo';
import { DEMO_FX, DEMO_PRICES } from '../data/demo/demoPrices';
import type { AssetType } from '../data/types';
import { computePortfolio, isCompleteForSnapshot, marketFrom, toSnapshotPayload } from './portfolio';

const market = marketFrom(DEMO_PRICES, { GBP: DEMO_FX['GBP/EUR']! });
const daily = (pct: number) => 1 + pct / 100 / 365;
// The demo savings account (see valuation.test.ts for the day counts).
const SAVINGS = (((2000 * daily(2.5) ** 120 + 500) * daily(2.5) ** 92) * daily(2.1) ** 106 - 200) * daily(2.1) ** 35;

async function demoPortfolio(asOf = '2026-12-20') {
  const ds = await loadDemo();
  const [assets, assetTypes, entries, instruments, groups, groupMembers] = await Promise.all([
    ds.assets.list(),
    ds.assetTypes.list(),
    ds.entries.list(),
    ds.instruments.list(),
    ds.groups.list(),
    ds.groupMembers.list(),
  ]);
  const byName = (n: string) => assets.find((a) => a.payload.name === n)!.id;
  return { p: computePortfolio({ assets, assetTypes, entries, instruments, groups, groupMembers, market, asOf }), byName, assets, assetTypes, entries, instruments };
}

describe('computePortfolio on the demo data (2026-12-20)', () => {
  it('values every asset', async () => {
    const { p, byName } = await demoPortfolio();
    const value = (n: string) => p.assets.get(byName(n))!.currentValue;
    expect(value('Demo World Equity')).toBeCloseTo(1336.225, 9); // 10.75 × 124.30
    expect(value('Demo Europe Equity')).toBeCloseTo(574.2, 9); // 12 × 47.85
    expect(value('Demo US Equity')).toBeCloseTo(563.3472, 9); // 5 × £96.20 × 1.1712
    expect(value('1 g bars')).toBeCloseTo(556.48, 9); // 5 × 1 × 118.40 × 0.94
    expect(value('10 g bar')).toBeCloseTo(1148.48, 9); // 10 × 118.40 × 0.97
    expect(value('Wallet')).toBe(80);
    expect(value('Demo savings')).toBeCloseTo(SAVINGS, 8);
    expect(value('Car')).toBe(8900);
    expect(value('Demo loan')).toBe(1500);
    expect(p.missingPrices).toEqual([]);
    expect(p.invalidTypes).toEqual([]);
  });

  it('adds up net worth with signs and categories', async () => {
    const { p } = await demoPortfolio();
    // investments = 1,336.225 + 574.20 + 563.3472 + 556.48 + 1,148.48 = 4,178.7322
    expect(p.totals.investments).toBeCloseTo(4178.7322, 8);
    expect(p.totals.cash).toBeCloseTo(80 + SAVINGS, 8);
    expect(p.totals.other).toBe(8900);
    expect(p.totals.liabilities).toBe(1500);
    // net worth = 4,178.7322 + (80 + savings) + 8,900 − 1,500
    expect(p.totals.netWorth).toBeCloseTo(4178.7322 + 80 + SAVINGS + 8900 - 1500, 8);
  });

  it('computes total results over investments and savings only', async () => {
    const { p } = await demoPortfolio();
    // invested = 1,388.35 + 530.20 + 523.50 + 525 + 1,040 + (2,000 opening + 500) = 6,507.05
    expect(p.totals.invested).toBeCloseTo(6507.05, 9);
    // sold/received = 183.20 + 6.40 (dividend) + 200 (withdrawal) = 389.60
    expect(p.totals.sold).toBeCloseTo(389.6, 9);
    expect(p.totals.currentValue).toBeCloseTo(4178.7322 + SAVINGS, 8);
    const result = 4178.7322 + SAVINGS + 389.6 - 6507.05;
    expect(p.totals.result).toBeCloseTo(result, 8);
    expect(p.totals.resultPct).toBeCloseTo((result / 6507.05) * 100, 8);
  });

  it('leaves out an asset with includeInTotal = false', async () => {
    const { assets, assetTypes, entries, instruments, byName } = await demoPortfolio();
    const car = assets.find((a) => a.id === byName('Car'))!;
    car.payload.includeInTotal = false;
    const p = computePortfolio({ assets, assetTypes, entries, instruments, market, asOf: '2026-12-20' });
    expect(p.totals.other).toBe(0);
    expect(p.assets.get(car.id)!.currentValue).toBe(8900);
  });

  it('values the pie: weights vs targets', async () => {
    const { p, byName } = await demoPortfolio();
    const g = [...p.groups.values()][0]!;
    // value = 1,336.225 + 574.20 = 1,910.425
    expect(g.value).toBeCloseTo(1910.425, 9);
    const wrld = g.members.find((m) => m.assetId === byName('Demo World Equity'))!;
    const eurq = g.members.find((m) => m.assetId === byName('Demo Europe Equity'))!;
    // 1,336.225 / 1,910.425 = 69.9442 %; target 70 → −0.0558 pp
    expect(wrld.weightPct).toBeCloseTo((1336.225 / 1910.425) * 100, 9);
    expect(wrld.deviationPp).toBeCloseTo((1336.225 / 1910.425) * 100 - 70, 9);
    expect(eurq.weightPct + wrld.weightPct).toBeCloseTo(100, 9);
    // group results: invested 1,388.35 + 530.20 = 1,918.55; sold 183.20 + 6.40 = 189.60
    expect(g.invested).toBeCloseTo(1918.55, 9);
    expect(g.sold).toBeCloseTo(189.6, 9);
    expect(g.result).toBeCloseTo(1910.425 + 189.6 - 1918.55, 9);
  });

  it('reports a missing price and an invalid asset type', async () => {
    const { assets, assetTypes, entries, instruments, byName } = await demoPortfolio();
    const noGold = marketFrom({ ...DEMO_PRICES, XAU: undefined as never }, { GBP: 1.1712 });
    const broken: AssetType[] = assetTypes.map((t) => (t.code === 'vehicle' ? { ...t, rules: { valuation: 'nope' } } : t));
    const p = computePortfolio({ assets, assetTypes: broken, entries, instruments, market: noGold, asOf: '2026-12-20' });
    expect(p.missingPrices.sort()).toEqual([byName('1 g bars'), byName('10 g bar')].sort());
    expect(p.invalidTypes).toHaveLength(1);
    expect(p.invalidTypes[0]!.message).toMatch(/Invalid rules for vehicle/);
    expect(p.assets.has(byName('Car'))).toBe(false);
  });

  it('builds a snapshot payload', async () => {
    const { p, byName } = await demoPortfolio();
    const s = toSnapshotPayload(p);
    expect(s.netWorth).toBe(p.totals.netWorth);
    expect(s.liabilities).toBe(1500);
    expect(s.byAsset[byName('Demo loan')]).toBe(-1500);
    expect(s.byCategory.other).toBe(8900);
  });

  it('a snapshot needs assets, every price and readable types', async () => {
    const { p, assets, assetTypes, entries, instruments } = await demoPortfolio();
    const input = { assets, assetTypes, entries, instruments, asOf: '2026-12-20' };
    const market = marketFrom(DEMO_PRICES, { GBP: 1.1712 });
    expect(isCompleteForSnapshot(p)).toBe(true);
    expect(isCompleteForSnapshot(computePortfolio({ ...input, assets: [], entries: [], market }))).toBe(false);
    expect(isCompleteForSnapshot(computePortfolio({ ...input, market: marketFrom({ ...DEMO_PRICES, XAU: undefined as never }, { GBP: 1.1712 }) }))).toBe(false);
    expect(isCompleteForSnapshot(computePortfolio({ ...input, market: marketFrom(DEMO_PRICES, {}) }))).toBe(false);
    const broken: AssetType[] = assetTypes.map((t) => (t.code === 'vehicle' ? { ...t, rules: { valuation: 'nope' } } : t));
    expect(isCompleteForSnapshot(computePortfolio({ ...input, assetTypes: broken, market }))).toBe(false);
  });

  it('values the past: before any buy everything is 0', async () => {
    const { p } = await demoPortfolio('2025-12-31');
    expect(p.totals.netWorth).toBe(0);
    expect(p.totals.invested).toBe(0);
  });
});
