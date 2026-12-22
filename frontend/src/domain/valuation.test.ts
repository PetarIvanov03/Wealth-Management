import { describe, expect, it } from 'vitest';
import { ASSET_TYPE_RULES } from './assetTypeDefinitions';
import type { RateChangePayload } from '../data/types';
import { entryToValues, validateEntry, type FormValues } from './forms';
import { marketFrom } from './portfolio';
import type { AssetTypeRules } from './rules';
import { asset, buy, entry, instrument, sell } from './testHelpers';
import { balanceAt, dayNumber, isoFromDay, netQuantity, normalizePrice, sortEntries, valueAsset, type MarketData } from './valuation';

// Every expected number below is worked out by hand in the comment next to it.

const ETF = ASSET_TYPE_RULES.etf!;
const GOLD = ASSET_TYPE_RULES.gold!;
const CASH = ASSET_TYPE_RULES.cash!;
const SAVINGS = ASSET_TYPE_RULES.savings_account!;
const VEHICLE = ASSET_TYPE_RULES.vehicle!;
const LIABILITY = ASSET_TYPE_RULES.liability!;

const market = marketFrom(
  {
    'WRLD.XETRA': { price: 124.3, currency: 'EUR' },
    'USEQ.LSE': { price: 96.2, currency: 'GBP' },
    'PENCE.LSE': { price: 9620, currency: 'GBX' },
    XAU: { price: 118.4, currency: 'EUR' },
  },
  { GBP: 1.1712 },
);
const noFx: MarketData = { getPrice: market.getPrice, fxToEur: (c) => (c === 'EUR' ? 1 : null) };

describe('dates and ordering', () => {
  it('day numbers round-trip and count calendar days', () => {
    expect(dayNumber('2026-05-01') - dayNumber('2026-01-01')).toBe(120);
    expect(dayNumber('2028-03-01') - dayNumber('2028-02-28')).toBe(2); // leap year
    expect(isoFromDay(dayNumber('2026-12-20'))).toBe('2026-12-20');
  });
  it('sorts by date, a split first within a day', () => {
    const a = 'a';
    const sorted = sortEntries([buy(a, '2026-02-01', 1, 10), entry(a, 'split', '2026-02-01', { ratio: 2 }), buy(a, '2026-01-01', 1, 10)]);
    expect(sorted.map((e) => `${e.entryDate}:${e.entryType}`)).toEqual(['2026-01-01:buy', '2026-02-01:split', '2026-02-01:buy']);
  });
});

describe('normalizePrice', () => {
  it('turns pence into pounds', () => {
    expect(normalizePrice({ price: 9620, currency: 'GBX' })).toEqual({ price: 96.2, currency: 'GBP' });
    expect(normalizePrice({ price: 9620, currency: 'GBp' })).toEqual({ price: 96.2, currency: 'GBP' });
    expect(normalizePrice({ price: 96.2, currency: 'GBP' })).toEqual({ price: 96.2, currency: 'GBP' });
  });
});

describe('quantity_x_price', () => {
  const ins = instrument('WRLD.XETRA');
  const a = asset({}, { instrumentId: ins.id });
  const entries = [buy(a.id, '2026-01-15', 8, 885), buy(a.id, '2026-06-10', 4.25, 503.35), sell(a.id, '2026-10-02', 1.5, 183.2)];

  it('values net quantity at the market price and computes results', () => {
    const v = valueAsset({ asset: a, rules: ETF, entries, instrument: ins, market, asOf: '2026-12-20' });
    // quantity = 8 + 4.25 − 1.5 = 10.75; value = 10.75 × 124.30 = 1,336.225
    expect(v.quantity).toBe(10.75);
    expect(v.currentValue).toBeCloseTo(1336.225, 9);
    // invested = 885 + 503.35 = 1,388.35; sold = 183.20
    expect(v.invested).toBeCloseTo(1388.35, 9);
    expect(v.sold).toBeCloseTo(183.2, 9);
    // result = 1,336.225 + 183.20 − 1,388.35 = 131.075; 131.075 / 1,388.35 = 9.441063 %
    expect(v.result).toBeCloseTo(131.075, 9);
    expect(v.resultPct).toBeCloseTo(9.441063, 5);
    expect(v.unitPrice).toBe(124.3);
    expect(v.fxRate).toBe(1);
    expect(v.missingPrice).toBe(false);
  });

  it('ignores entries after asOf', () => {
    const v = valueAsset({ asset: a, rules: ETF, entries, instrument: ins, market, asOf: '2026-06-09' });
    // only the first buy: 8 × 124.30 = 994.40, invested 885
    expect(v.quantity).toBe(8);
    expect(v.currentValue).toBeCloseTo(994.4, 9);
    expect(v.invested).toBe(885);
  });

  it('converts a GBP price with the current FX rate', () => {
    const gbp = instrument('USEQ.LSE', 'GBP');
    const b = asset({}, { instrumentId: gbp.id });
    const v = valueAsset({ asset: b, rules: ETF, entries: [buy(b.id, '2026-03-12', 5, 523.5, 88.4, 'GBP')], instrument: gbp, market, asOf: '2026-12-20' });
    // 5 × £96.20 = £481.00; × 1.1712 = €563.3472; result = 563.3472 − 523.50 = 39.8472
    expect(v.currentValue).toBeCloseTo(563.3472, 9);
    expect(v.priceCurrency).toBe('GBP');
    expect(v.fxRate).toBe(1.1712);
    expect(v.result).toBeCloseTo(39.8472, 9);
  });

  it('treats a GBX quote as pence', () => {
    const pence = instrument('PENCE.LSE', 'GBP');
    const b = asset({}, { instrumentId: pence.id });
    const v = valueAsset({ asset: b, rules: ETF, entries: [buy(b.id, '2026-03-12', 5, 523.5)], instrument: pence, market, asOf: '2026-12-20' });
    // 9,620 GBX = £96.20 → same €563.3472 as above
    expect(v.unitPrice).toBeCloseTo(96.2, 9);
    expect(v.currentValue).toBeCloseTo(563.3472, 9);
  });

  it('counts dividends as received and standalone fees as invested', () => {
    const e2 = [
      buy(a.id, '2026-02-03', 12, 530.2),
      entry(a.id, 'dividend', '2026-07-20', { amountEur: 6.4, amountOriginal: 6.4, currency: 'EUR' }),
      entry(a.id, 'fee', '2026-08-01', { amountEur: 2.5 }),
    ];
    const v = valueAsset({ asset: a, rules: ETF, entries: e2, instrument: ins, market, asOf: '2026-12-20' });
    // value 12 × 124.30 = 1,491.60; invested 530.20 + 2.50 = 532.70; sold 6.40
    // result = 1,491.60 + 6.40 − 532.70 = 965.30
    expect(v.invested).toBeCloseTo(532.7, 9);
    expect(v.sold).toBeCloseTo(6.4, 9);
    expect(v.result).toBeCloseTo(965.3, 9);
  });

  it('applies splits to the quantity held before them', () => {
    // 10 bought, 2-for-1 split → 20, then sell 5 → 15. Same-day buy of 4 counts after the split.
    const e2 = [buy(a.id, '2026-01-01', 10, 1000), entry(a.id, 'split', '2026-03-01', { ratio: 2 }), buy(a.id, '2026-03-01', 4, 200), sell(a.id, '2026-04-01', 5, 300)];
    expect(netQuantity(sortEntries(e2))).toBe(10 * 2 + 4 - 5);
    const v = valueAsset({ asset: a, rules: ETF, entries: e2, instrument: ins, market, asOf: '2026-12-20' });
    expect(v.quantity).toBe(19);
    // a split changes no money: invested 1,200, sold 300
    expect(v.invested).toBe(1200);
    expect(v.sold).toBe(300);
  });

  it('moves quantity on transfers without changing invested or sold', () => {
    const e2 = [buy(a.id, '2026-01-01', 10, 1000), entry(a.id, 'transfer_out', '2026-02-01', { quantity: 3, toAccountId: null }), entry(a.id, 'transfer_in', '2026-03-01', { quantity: 1, fromAccountId: null })];
    const v = valueAsset({ asset: a, rules: ETF, entries: e2, instrument: ins, market, asOf: '2026-12-20' });
    expect(v.quantity).toBe(8);
    expect(v.invested).toBe(1000);
    expect(v.sold).toBe(0);
  });

  it('flags a missing price (value 0) but not when nothing is held', () => {
    const missing = instrument('NONE.XETRA');
    const b = asset({}, { instrumentId: missing.id });
    const held = valueAsset({ asset: b, rules: ETF, entries: [buy(b.id, '2026-01-01', 2, 100)], instrument: missing, market, asOf: '2026-12-20' });
    expect(held.missingPrice).toBe(true);
    expect(held.currentValue).toBe(0);
    const closed = valueAsset({ asset: b, rules: ETF, entries: [buy(b.id, '2026-01-01', 2, 100), sell(b.id, '2026-02-01', 2, 110)], instrument: missing, market, asOf: '2026-12-20' });
    expect(closed.missingPrice).toBe(false);
    // fully sold: result = 0 + 110 − 100 = 10
    expect(closed.result).toBe(10);
  });

  it('flags a missing FX rate', () => {
    const gbp = instrument('USEQ.LSE', 'GBP');
    const b = asset({}, { instrumentId: gbp.id });
    const v = valueAsset({ asset: b, rules: ETF, entries: [buy(b.id, '2026-01-01', 1, 100)], instrument: gbp, market: noFx, asOf: '2026-12-20' });
    expect(v.missingPrice).toBe(true);
    expect(v.fxRate).toBeNull();
  });

  it('removes float noise after selling everything', () => {
    const e2 = [buy(a.id, '2026-01-01', 0.1, 10), buy(a.id, '2026-01-02', 0.2, 20), sell(a.id, '2026-01-03', 0.3, 31)];
    expect(valueAsset({ asset: a, rules: ETF, entries: e2, instrument: ins, market, asOf: '2026-12-20' }).quantity).toBe(0);
  });
});

describe('quantity_x_price_discount (gold)', () => {
  const xau = instrument('XAU');
  it('grams × spot €/g × (1 − discount)', () => {
    const a = asset({ gramsPerUnit: 1, discountPct: 6 }, { instrumentId: xau.id });
    const v = valueAsset({ asset: a, rules: GOLD, entries: [buy(a.id, '2026-04-01', 5, 525)], instrument: xau, market, asOf: '2026-12-20' });
    // 5 bars × 1 g = 5 g; 5 × 118.40 × 0.94 = 556.48; result 556.48 − 525 = 31.48
    expect(v.totalGrams).toBe(5);
    expect(v.currentValue).toBeCloseTo(556.48, 9);
    expect(v.result).toBeCloseTo(31.48, 9);
    expect(v.discountPct).toBe(6);
  });
  it('uses the per-asset grams and discount', () => {
    const a = asset({ gramsPerUnit: 10, discountPct: 3 }, { instrumentId: xau.id });
    const v = valueAsset({ asset: a, rules: GOLD, entries: [buy(a.id, '2026-09-14', 1, 1040)], instrument: xau, market, asOf: '2026-12-20' });
    // 1 × 10 g × 118.40 × 0.97 = 1,148.48
    expect(v.currentValue).toBeCloseTo(1148.48, 9);
    expect(v.totalGrams).toBe(10);
  });
  it('a 0 % discount is spot value', () => {
    const a = asset({ gramsPerUnit: 31.1035, discountPct: 0 }, { instrumentId: xau.id });
    const v = valueAsset({ asset: a, rules: GOLD, entries: [buy(a.id, '2026-01-01', 1, 3000)], instrument: xau, market, asOf: '2026-12-20' });
    // 1 oz = 31.1035 g × 118.40 = 3,682.6544
    expect(v.currentValue).toBeCloseTo(3682.6544, 9);
  });
});

describe('fixed_amount (cash)', () => {
  const a = asset();
  it('latest valuation', () => {
    const v = valueAsset({ asset: a, rules: CASH, entries: [entry(a.id, 'valuation', '2026-11-01', { amountEur: 60 }), entry(a.id, 'valuation', '2026-12-01', { amountEur: 80 })], instrument: null, market, asOf: '2026-12-20' });
    expect(v.currentValue).toBe(80);
    expect(v.lastValuationDate).toBe('2026-12-01');
    expect(v.accruedInterest).toBeNull();
  });
  it('valuation + later deposits − withdrawals; same-day flows are inside the valuation', () => {
    const e = [
      entry(a.id, 'valuation', '2026-12-01', { amountEur: 80 }),
      entry(a.id, 'deposit', '2026-12-01', { amountEur: 999 }),
      entry(a.id, 'deposit', '2026-12-05', { amountEur: 20 }),
      entry(a.id, 'withdraw', '2026-12-10', { amountEur: 15 }),
    ];
    // 80 + 20 − 15 = 85
    expect(valueAsset({ asset: a, rules: CASH, entries: e, instrument: null, market, asOf: '2026-12-20' }).currentValue).toBe(85);
  });
  it('without a valuation: deposits − withdrawals', () => {
    const e = [entry(a.id, 'deposit', '2026-01-01', { amountEur: 100 }), entry(a.id, 'withdraw', '2026-02-01', { amountEur: 30 })];
    const v = valueAsset({ asset: a, rules: CASH, entries: e, instrument: null, market, asOf: '2026-12-20' });
    expect(v.currentValue).toBe(70);
    expect(v.invested).toBe(100);
    expect(v.sold).toBe(30);
    expect(v.result).toBe(0);
  });
});

describe('interest_accrual (savings account)', () => {
  const a = asset();
  const daily = (pct: number) => 1 + pct / 100 / 365;

  it('accrues daily at annualRatePct / 365, compounding', () => {
    // 3.65 % a year = 0.01 % a day; 10 days: 1,000 × 1.0001^10 = 1,001.00045012 (1 + 10·0.0001 + 45·0.0001² + 120·0.0001³)
    const e = [entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 }), entry(a.id, 'rate_change', '2026-01-01', { annualRatePct: 3.65 })];
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: e, instrument: null, market, asOf: '2026-01-11' });
    expect(v.currentValue).toBeCloseTo(1001.00045012, 8);
    expect(v.accruedInterest).toBeCloseTo(1.00045012, 8);
    expect(v.currentRatePct).toBe(3.65);
    // opening balance counts as invested, so the result equals the interest
    expect(v.invested).toBe(1000);
    expect(v.result).toBeCloseTo(1.00045012, 8);
  });

  it('no interest accrues on the anchor day itself', () => {
    const e = [entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 }), entry(a.id, 'rate_change', '2025-06-01', { annualRatePct: 3.65 })];
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: e, instrument: null, market, asOf: '2026-01-01' });
    expect(v.currentValue).toBe(1000);
    expect(v.accruedInterest).toBe(0);
    // a rate set before the anchor still applies
    expect(v.currentRatePct).toBe(3.65);
  });

  it('follows deposits, withdrawals and rate changes (the demo savings account)', () => {
    const e = [
      entry(a.id, 'valuation', '2026-01-01', { amountEur: 2000 }),
      entry(a.id, 'rate_change', '2026-01-01', { annualRatePct: 2.5 }),
      entry(a.id, 'deposit', '2026-05-01', { amountEur: 500 }),
      entry(a.id, 'rate_change', '2026-08-01', { annualRatePct: 2.1 }),
      entry(a.id, 'withdraw', '2026-11-15', { amountEur: 200 }),
    ];
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: e, instrument: null, market, asOf: '2026-12-20' });
    // Segments (days): Jan 1 → May 1 = 120 at 2.5 %; May 1 → Aug 1 = 92 at 2.5 %;
    // Aug 1 → Nov 15 = 106 at 2.1 %; Nov 15 → Dec 20 = 35 at 2.1 %.
    const expected = (((2000 * daily(2.5) ** 120 + 500) * daily(2.5) ** 92) * daily(2.1) ** 106 - 200) * daily(2.1) ** 35;
    expect(v.currentValue).toBeCloseTo(expected, 8);
    expect(v.currentValue).toBeGreaterThan(2352);
    expect(v.currentValue).toBeLessThan(2353);
    // invested = opening 2,000 + deposit 500; sold = withdrawal 200
    expect(v.invested).toBe(2500);
    expect(v.sold).toBe(200);
    // result = everything earned = value − 2,300
    expect(v.result).toBeCloseTo(expected - 2300, 8);
    expect(v.accruedInterest).toBeCloseTo(expected - 2300, 8);
    expect(v.currentRatePct).toBe(2.1);
  });

  it('a later valuation is a sync point: accrual restarts from the real balance', () => {
    const e = [
      entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 }),
      entry(a.id, 'rate_change', '2026-01-01', { annualRatePct: 3.65 }),
      entry(a.id, 'valuation', '2026-01-11', { amountEur: 1005 }),
    ];
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: e, instrument: null, market, asOf: '2026-01-21' });
    // from 1,005 on Jan 11, 10 days at 0.01 %: 1,005 × 1.0001^10 = 1,006.005452262
    expect(v.currentValue).toBeCloseTo(1005 * 1.0001 ** 10, 8);
    expect(v.lastValuationDate).toBe('2026-01-11');
    // result includes the sync difference: value − 1,000 invested
    expect(v.result).toBeCloseTo(1005 * 1.0001 ** 10 - 1000, 8);
  });

  it('a deposit on the valuation day itself is counted from that day, without interest yet', () => {
    const e = [entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 }), entry(a.id, 'rate_change', '2026-01-01', { annualRatePct: 3.65 }), entry(a.id, 'deposit', '2026-01-11', { amountEur: 100 })];
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: e, instrument: null, market, asOf: '2026-01-11' });
    // 1,000 × 1.0001^10 + 100 (deposited today, no interest yet)
    expect(v.currentValue).toBeCloseTo(1000 * 1.0001 ** 10 + 100, 8);
  });

  it('without any valuation it starts from 0 at the first deposit', () => {
    const e = [entry(a.id, 'deposit', '2026-01-01', { amountEur: 1000 }), entry(a.id, 'rate_change', '2026-01-01', { annualRatePct: 3.65 })];
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: e, instrument: null, market, asOf: '2026-01-11' });
    expect(v.currentValue).toBeCloseTo(1000 * 1.0001 ** 10, 8);
    expect(v.invested).toBe(1000);
    expect(v.lastValuationDate).toBeNull();
  });

  it('paid-out interest counts as received', () => {
    const e = [entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 }), entry(a.id, 'interest', '2026-02-01', { amountEur: 3, amountOriginal: 3, currency: 'EUR' })];
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: e, instrument: null, market, asOf: '2026-02-01' });
    expect(v.sold).toBe(3);
    expect(v.result).toBe(3);
  });

  it('balanceAt without interest equals the fixed_amount rule', () => {
    const e = sortEntries([entry(a.id, 'valuation', '2026-01-01', { amountEur: 50 }), entry(a.id, 'rate_change', '2026-01-01', { annualRatePct: 10 }), entry(a.id, 'deposit', '2026-02-01', { amountEur: 5 })]);
    expect(balanceAt(e, '2026-12-31', false).balance).toBe(55);
  });
});

describe('manual_valuation and liability', () => {
  it('vehicle: latest valuation up to asOf, include-in-total flag', () => {
    const a = asset({ includeInTotal: false });
    const e = [entry(a.id, 'valuation', '2026-01-10', { amountEur: 9500 }), entry(a.id, 'valuation', '2026-11-10', { amountEur: 8900 }), entry(a.id, 'valuation', '2027-01-10', { amountEur: 1 })];
    const v = valueAsset({ asset: a, rules: VEHICLE, entries: e, instrument: null, market, asOf: '2026-12-20' });
    expect(v.currentValue).toBe(8900);
    expect(v.lastValuationDate).toBe('2026-11-10');
    expect(v.includeInTotal).toBe(false);
  });
  it('liability: outstanding amount with sign −1', () => {
    const a = asset();
    const v = valueAsset({ asset: a, rules: LIABILITY, entries: [entry(a.id, 'valuation', '2026-12-01', { amountEur: 1500 })], instrument: null, market, asOf: '2026-12-20' });
    expect(v.currentValue).toBe(1500);
    expect(v.sign).toBe(-1);
    expect(v.category).toBe('liability');
  });
  it('no valuation yet → 0', () => {
    const a = asset();
    expect(valueAsset({ asset: a, rules: VEHICLE, entries: [], instrument: null, market, asOf: '2026-12-20' }).currentValue).toBe(0);
  });
});

describe('interest_accrual: APY and nominal rates (rateKind)', () => {
  const a = asset();
  /** €10,000 on 2026-01-01, valued after 365 days. */
  const afterOneYear = (rate: Partial<RateChangePayload>) =>
    valueAsset({
      asset: a,
      rules: SAVINGS,
      entries: [entry(a.id, 'valuation', '2026-01-01', { amountEur: 10000 }), entry(a.id, 'rate_change', '2026-01-01', rate)],
      instrument: null,
      market,
      asOf: '2027-01-01',
    });

  it('2.50% APY on €10,000 for 365 days gives €10,250.00', () => {
    const v = afterOneYear({ annualRatePct: 2.5, rateKind: 'apy' });
    expect(v.currentValue).toBeCloseTo(10250, 6);
    expect(v.accruedInterest).toBeCloseTo(250, 6);
    expect(v.currentRatePct).toBe(2.5);
    expect(v.currentRateKind).toBe('apy');
  });

  it('a rate without rateKind is calculated as before (nominal, rate / 365 a day)', () => {
    const old = afterOneYear({ annualRatePct: 2.5 });
    // 10,000 × (1 + 0.025 / 365)^365 = 10,253.14…, more than the APY result
    expect(old.currentValue).toBeCloseTo(10000 * (1 + 2.5 / 100 / 365) ** 365, 6);
    expect(old.currentValue).toBeCloseTo(10253.14, 2);
    expect(old.currentRateKind).toBe('nominal');
    expect(afterOneYear({ annualRatePct: 2.5, rateKind: 'nominal' }).currentValue).toBe(old.currentValue);
  });

  it('each rate change accrues by its own kind', () => {
    const e = [
      entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 }),
      entry(a.id, 'rate_change', '2026-01-01', { annualRatePct: 3.65 }),
      entry(a.id, 'rate_change', '2026-01-11', { annualRatePct: 2.5, rateKind: 'apy' }),
    ];
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: e, instrument: null, market, asOf: '2026-01-21' });
    expect(v.currentValue).toBeCloseTo(1000 * 1.0001 ** 10 * 1.025 ** (10 / 365), 8);
    expect(v.currentRateKind).toBe('apy');
  });

  it('no rate: no kind and no interest', () => {
    const v = valueAsset({ asset: a, rules: SAVINGS, entries: [entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 })], instrument: null, market, asOf: '2026-12-20' });
    expect(v).toMatchObject({ currentValue: 1000, currentRatePct: null, currentRateKind: null });
  });

  it('editing an old 2.4693 entry: unchanged keeps the amount, 2.50 APY differs by less than €0.01', () => {
    const old = entry(a.id, 'rate_change', '2026-01-01', { annualRatePct: 2.4693 });
    const values = entryToValues(old);
    const saved = (v: FormValues) => {
      const r = validateEntry(SAVINGS, 'rate_change', old.entryDate, v);
      if (!r.ok || r.entry.entryType !== 'rate_change') throw new Error('invalid');
      return r.entry.payload;
    };
    const before = afterOneYear({ annualRatePct: 2.4693 }).currentValue;
    expect(afterOneYear(saved(values)).currentValue).toBe(before);

    const edited = saved({ ...values, annualRatePct: '2.50', rateKind: 'apy' });
    expect(edited).toEqual({ annualRatePct: 2.5, rateKind: 'apy', note: '' });
    expect(Math.abs(afterOneYear(edited).currentValue - before)).toBeLessThan(0.01);
  });
});

describe('formulas', () => {
  it('a formula overrides the method value and can use asset fields', () => {
    const rules: AssetTypeRules = { ...VEHICLE, formula: 'value * (1 - haircutPct / 100)' };
    const a = asset({ haircutPct: 10 });
    const v = valueAsset({ asset: a, rules, entries: [entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 })], instrument: null, market, asOf: '2026-12-20' });
    // 1,000 × 0.9 = 900
    expect(v.currentValue).toBe(900);
    expect(v.formulaError).toBeNull();
  });
  it('the gold formula from db-schema.md gives the same value as the method', () => {
    const xau = instrument('XAU');
    const rules: AssetTypeRules = { ...GOLD, formula: 'quantity * gramsPerUnit * price * fx * (1 - discountPct / 100)' };
    const a = asset({ gramsPerUnit: 1, discountPct: 6 }, { instrumentId: xau.id });
    const v = valueAsset({ asset: a, rules, entries: [buy(a.id, '2026-04-01', 5, 525)], instrument: xau, market, asOf: '2026-12-20' });
    expect(v.currentValue).toBeCloseTo(556.48, 9);
  });
  it('a failing formula keeps the method value and reports the error', () => {
    const rules: AssetTypeRules = { ...VEHICLE, formula: 'value * missingField' };
    const a = asset();
    const v = valueAsset({ asset: a, rules, entries: [entry(a.id, 'valuation', '2026-01-01', { amountEur: 1000 })], instrument: null, market, asOf: '2026-12-20' });
    expect(v.currentValue).toBe(1000);
    expect(v.formulaError).toBe('Unknown variable "missingField"');
  });
});
