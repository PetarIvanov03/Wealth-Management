import { describe, expect, it } from 'vitest';
import { ASSET_TYPE_RULES } from './assetTypeDefinitions';
import { entry } from './testHelpers';
import { entryFieldMeta, entryToValues, isIsoDate, newEntryDefaults, parseNumber, suggestTotalEur, validateAssetFields, validateEntry } from './forms';

const ETF = ASSET_TYPE_RULES.etf!;
const GOLD = ASSET_TYPE_RULES.gold!;
const SAVINGS = ASSET_TYPE_RULES.savings_account!;
const VEHICLE = ASSET_TYPE_RULES.vehicle!;

describe('parseNumber', () => {
  it('accepts common formats', () => {
    expect(parseNumber('1234.56')).toBe(1234.56);
    expect(parseNumber('1,234.56')).toBe(1234.56);
    expect(parseNumber('1234,56')).toBe(1234.56);
    expect(parseNumber(' 12 ')).toBe(12);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('-3')).toBe(-3);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('12abc')).toBeNaN();
    expect(parseNumber('1.2.3')).toBeNaN();
  });

  it('reads one comma as the decimal sign, whatever follows it', () => {
    expect(parseNumber('0,125')).toBe(0.125);
    expect(parseNumber('1,234')).toBe(1.234);
    expect(parseNumber('12,500')).toBe(12.5);
    expect(parseNumber('-0,250')).toBe(-0.25);
    expect(parseNumber(',5')).toBe(0.5);
  });

  it('reads thousands only where they cannot be mistaken', () => {
    expect(parseNumber('1,234,567')).toBe(1234567);
    expect(parseNumber('1,234,567.8')).toBe(1234567.8);
    expect(parseNumber('1.234,56')).toBe(1234.56);
    expect(parseNumber('1.234.567,89')).toBe(1234567.89);
    expect(parseNumber('12 500')).toBe(12500);
    expect(parseNumber('12\u00a0500,75')).toBe(12500.75);
  });

  it('refuses what is not a number', () => {
    for (const text of ['1,2,3', '12,34.56', '1.23,4.5', '1,234.5,6', ',', '-', '1,,5']) expect(parseNumber(text)).toBeNaN();
  });
});

describe('isIsoDate', () => {
  it('only real calendar dates', () => {
    expect(isIsoDate('2026-12-20')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('20.12.2026')).toBe(false);
  });
});

describe('validateEntry', () => {
  const buyValues = { quantity: '4.25', unitPrice: '118.20', priceCurrency: 'EUR', fxRateToEur: '1', totalEur: '503.35', feesEur: '', note: ' June buy ' };

  it('builds a typed buy payload with fees defaulting to 0', () => {
    const r = validateEntry(ETF, 'buy', '2026-06-10', buyValues);
    expect(r).toEqual({
      ok: true,
      entry: {
        entryType: 'buy',
        entryDate: '2026-06-10',
        payload: { quantity: 4.25, unitPrice: 118.2, priceCurrency: 'EUR', fxRateToEur: 1, totalEur: 503.35, feesEur: 0, note: 'June buy' },
      },
    });
  });

  it('reports field errors', () => {
    const r = validateEntry(ETF, 'buy', '2026-13-01', { ...buyValues, quantity: '0', unitPrice: 'abc', priceCurrency: '' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual({ date: 'Enter a date as YYYY-MM-DD', quantity: 'Must be greater than 0', unitPrice: 'Enter a number', priceCurrency: 'Choose a currency' });
  });

  it('rejects an entry type the asset type does not allow', () => {
    const r = validateEntry(VEHICLE, 'buy', '2026-01-01', {});
    expect(r.ok).toBe(false);
  });

  it('validates a rate change and a sync-point valuation', () => {
    expect(validateEntry(SAVINGS, 'rate_change', '2026-08-01', { annualRatePct: '2.1', rateKind: 'nominal' })).toMatchObject({ ok: true, entry: { payload: { annualRatePct: 2.1, rateKind: 'nominal', note: '' } } });
    expect(validateEntry(SAVINGS, 'valuation', '2026-01-01', { amountEur: '-5' })).toMatchObject({ ok: false, errors: { amountEur: 'Must be at least 0' } });
  });

  it('a transfer needs a quantity', () => {
    expect(validateEntry(ETF, 'transfer_out', '2026-01-01', { quantity: '', toAccountId: '' })).toMatchObject({ ok: false, errors: { quantity: 'Enter a quantity or an amount' } });
    expect(validateEntry(ETF, 'transfer_out', '2026-01-01', { quantity: '2', toAccountId: 'acc-1' })).toMatchObject({
      ok: true,
      entry: { payload: { quantity: 2, toAccountId: 'acc-1', note: '' } },
    });
  });

  it('labels depend on the entry type and method', () => {
    expect(entryFieldMeta('sell', 'totalEur').label).toBe('Total received (EUR)');
    expect(entryFieldMeta('valuation', 'amountEur', VEHICLE).label).toBe('Estimated value (EUR)');
    expect(entryFieldMeta('valuation', 'amountEur', ASSET_TYPE_RULES.liability).label).toBe('Outstanding amount (EUR)');
    expect(entryFieldMeta('buy', 'quantity', GOLD).label).toBe('Bars / coins');
  });
});

describe('rateKind in the entry form', () => {
  it('a new rate change starts with APY; other types have no default', () => {
    expect(newEntryDefaults('rate_change')).toEqual({ rateKind: 'apy' });
    expect(newEntryDefaults('deposit')).toEqual({});
  });
  it('an old entry without rateKind opens as nominal, a stored kind is kept', () => {
    expect(entryToValues(entry('a', 'rate_change', '2026-01-01', { annualRatePct: 2.47 }))).toEqual({ annualRatePct: '2.47', rateKind: 'nominal', note: '' });
    expect(entryToValues(entry('a', 'rate_change', '2026-01-01', { annualRatePct: 2.5, rateKind: 'apy' }))).toMatchObject({ rateKind: 'apy' });
    expect(entryToValues(entry('a', 'deposit', '2026-01-01', { amountEur: 5 }))).toEqual({ amountEur: '5', note: '' });
  });
  it('rejects a missing or unknown kind', () => {
    for (const rateKind of ['', 'APY', 'other']) {
      expect(validateEntry(SAVINGS, 'rate_change', '2026-08-01', { annualRatePct: '2.1', rateKind })).toEqual({ ok: false, errors: { rateKind: 'Choose APY or nominal' } });
    }
  });
});

describe('suggestTotalEur', () => {
  it('quantity × price × FX ± fees', () => {
    // 5 × £88.40 × 1.18 = €521.56; + €1.94 fees = €523.50
    expect(suggestTotalEur('buy', { quantity: '5', unitPrice: '88.40', priceCurrency: 'GBP', fxRateToEur: '1.18', feesEur: '1.94' })).toBeCloseTo(523.5, 9);
    // sell: 1.5 × 122.80 − 1 = 183.20
    expect(suggestTotalEur('sell', { quantity: '1.5', unitPrice: '122.80', priceCurrency: 'EUR', feesEur: '1' })).toBeCloseTo(183.2, 9);
    expect(suggestTotalEur('buy', { quantity: '', unitPrice: '1', priceCurrency: 'EUR' })).toBeNull();
  });

  it('a part of a share typed with a comma', () => {
    expect(suggestTotalEur('buy', { quantity: '0,125', unitPrice: '100,50', priceCurrency: 'EUR' })).toBeCloseTo(12.5625, 9);
  });
});

describe('validateAssetFields', () => {
  it('gold needs grams and a discount within 0–100', () => {
    expect(validateAssetFields(GOLD, { name: '1 g bars', gramsPerUnit: '1', discountPct: '6', note: '' })).toEqual({
      ok: true,
      payload: { name: '1 g bars', gramsPerUnit: 1, discountPct: 6, note: '' },
    });
    expect(validateAssetFields(GOLD, { name: '', gramsPerUnit: '0', discountPct: '120' })).toEqual({
      ok: false,
      errors: { name: 'Required', gramsPerUnit: 'Must be at least 0.0001', discountPct: 'Must be at most 100' },
    });
  });
  it('booleans come from "true"/"false"', () => {
    expect(validateAssetFields(VEHICLE, { name: 'Car', includeInTotal: 'false' })).toMatchObject({ ok: true, payload: { includeInTotal: false } });
  });
});
