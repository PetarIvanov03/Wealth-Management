import { describe, expect, it } from 'vitest';
import { alphaVantageSymbol, isFresh, isSuspiciousJump, normalize, usdOunceToEurGram, yahooSymbol } from './quoteLogic';

const at = (iso: string) => new Date(iso);

describe('isFresh', () => {
  it('freshness layer: 10 minutes', () => {
    expect(isFresh('yahoo', '2026-12-20T14:00:00Z', at('2026-12-20T14:09:59Z'))).toBe(true);
    expect(isFresh('yahoo', '2026-12-20T14:00:00Z', at('2026-12-20T14:10:01Z'))).toBe(false);
  });
  it('end-of-day: once a day after 18:00 UTC', () => {
    // fetched after yesterday's boundary, now before today's → fresh
    expect(isFresh('eodhd', '2026-12-19T19:00:00Z', at('2026-12-20T17:00:00Z'))).toBe(true);
    // now after today's boundary → needs the new close
    expect(isFresh('eodhd', '2026-12-19T19:00:00Z', at('2026-12-20T18:30:00Z'))).toBe(false);
    expect(isFresh('eodhd', '2026-12-20T18:05:00Z', at('2026-12-20T23:00:00Z'))).toBe(true);
  });
  it('hourly gold and daily FX', () => {
    expect(isFresh('apininjas', '2026-12-20T14:00:00Z', at('2026-12-20T14:59:00Z'))).toBe(true);
    expect(isFresh('apininjas', '2026-12-20T14:00:00Z', at('2026-12-20T15:01:00Z'))).toBe(false);
    expect(isFresh('frankfurter', '2026-12-20T15:10:00Z', at('2026-12-21T14:00:00Z'))).toBe(true);
    expect(isFresh('frankfurter', '2026-12-20T15:10:00Z', at('2026-12-21T15:30:00Z'))).toBe(false);
  });
});

describe('normalize and conversions', () => {
  it('pence to pounds', () => {
    expect(normalize({ price: 9620, currency: 'GBp', priceTime: null })).toEqual({ price: 96.2, currency: 'GBP', priceTime: null });
    expect(normalize({ price: 9620, currency: 'GBX', priceTime: null }).price).toBe(96.2);
    expect(normalize({ price: 10, currency: 'eur', priceTime: null }).currency).toBe('EUR');
  });
  it('USD/oz to EUR/g', () => {
    // $3,110.35/oz × 0.92 €/$ ÷ 31.1034768 g = €92.0000…/g
    expect(usdOunceToEurGram(3110.34768, 0.92)).toBeCloseTo(92, 9);
  });
  it('flags jumps over 25 %', () => {
    expect(isSuspiciousJump(126, 100)).toBe(true);
    expect(isSuspiciousJump(124, 100)).toBe(false);
    expect(isSuspiciousJump(1, null)).toBe(false);
    // a GBX value read as GBP is a ×100 jump
    expect(isSuspiciousJump(9620, 96.2)).toBe(true);
  });
  it('maps symbols per source', () => {
    expect(yahooSymbol('WRLD.XETRA')).toBe('WRLD.DE');
    expect(yahooSymbol('USEQ.LSE')).toBe('USEQ.L');
    expect(yahooSymbol('IJPA.AS')).toBe('IJPA.AS');
    expect(alphaVantageSymbol('USEQ.LSE')).toBe('USEQ.LON');
    expect(alphaVantageSymbol('WRLD.XETRA')).toBe('WRLD.DEX');
  });
});
