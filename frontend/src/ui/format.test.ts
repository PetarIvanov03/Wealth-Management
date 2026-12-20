import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDateLong,
  formatDayMonth,
  formatMoney,
  formatMoneyParts,
  formatMoneyShort,
  formatMonth,
  formatPercent,
  formatPoints,
  formatQuantity,
  maskedMoney,
  MINUS,
} from './format';

describe('formatMoney', () => {
  it('formats EUR and GBP with grouping and 2 decimals', () => {
    expect(formatMoney(1234.56)).toBe('€1,234.56');
    expect(formatMoney(48215.371)).toBe('€48,215.37');
    expect(formatMoney(12, 'GBP')).toBe('£12.00');
    expect(formatMoney(0)).toBe('€0.00');
  });
  it('uses a typographic minus and an optional plus', () => {
    expect(formatMoney(-88.4)).toBe(`${MINUS}€88.40`);
    expect(formatMoney(1204.1, 'EUR', { sign: true })).toBe('+€1,204.10');
    expect(formatMoney(-1204.1, 'EUR', { sign: true })).toBe(`${MINUS}€1,204.10`);
  });
  it('never shows a signed zero', () => {
    expect(formatMoney(-0.004)).toBe('€0.00');
    expect(formatMoney(0.001, 'EUR', { sign: true })).toBe('€0.00');
  });
  it('rounds half away from zero at 2 decimals', () => {
    expect(formatMoney(1.005 + 1e-9)).toBe('€1.01');
    expect(formatMoney(999.999)).toBe('€1,000.00');
  });
  it('splits into parts for the hero', () => {
    expect(formatMoneyParts(-1500)).toEqual({ sign: MINUS, symbol: '€', number: '1,500.00' });
  });
  it('masks amounts', () => {
    expect(maskedMoney()).toBe('€ ••••');
  });
});

describe('formatPercent / formatPoints', () => {
  it('2 decimals, optional sign', () => {
    expect(formatPercent(6.8812)).toBe('6.88%');
    expect(formatPercent(6.8812, { sign: true })).toBe('+6.88%');
    expect(formatPercent(-2.4)).toBe(`${MINUS}2.40%`);
    expect(formatPercent(-0.001, { sign: true })).toBe('0.00%');
  });
  it('percentage points', () => {
    expect(formatPoints(2.4)).toBe('+2.40 pp');
    expect(formatPoints(-5.123)).toBe(`${MINUS}5.12 pp`);
  });
});

describe('formatQuantity', () => {
  it('shares up to 6 decimals', () => {
    expect(formatQuantity(10.75)).toBe('10.75');
    expect(formatQuantity(0.1234567)).toBe('0.123457');
    expect(formatQuantity(1200)).toBe('1,200');
  });
  it('grams up to 4, FX exactly 6', () => {
    expect(formatQuantity(1.23456, 'grams')).toBe('1.2346');
    expect(formatQuantity(1.1712, 'fx')).toBe('1.171200');
  });
  it('negative quantities', () => {
    expect(formatQuantity(-2.5)).toBe(`${MINUS}2.5`);
  });
});

describe('dates', () => {
  it('ISO dates and headings', () => {
    expect(formatDate('2026-12-20T10:00:00Z')).toBe('2026-12-20');
    expect(formatDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(formatDateLong('2026-12-20')).toBe('20 Dec 2026');
    expect(formatDateLong('2026-01-01')).toBe('1 Jan 2026');
    expect(formatMonth('2026-07-01')).toBe('Jul 2026');
    expect(formatDayMonth('2026-12-19')).toBe('19 Dec');
  });
});

describe('formatMoneyShort', () => {
  it('abbreviates for axes', () => {
    expect(formatMoneyShort(48215)).toBe('€48k');
    expect(formatMoneyShort(1500)).toBe('€1.5k');
    expect(formatMoneyShort(2000)).toBe('€2k');
    expect(formatMoneyShort(950.4)).toBe('€950');
    expect(formatMoneyShort(1_250_000)).toBe('€1.3M');
    expect(formatMoneyShort(-3000)).toBe(`${MINUS}€3k`);
  });
});
