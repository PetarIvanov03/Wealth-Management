import { describe, expect, it } from 'vitest';
import { priceLabel, sourceName } from './components';

const now = new Date(2026, 11, 20, 15, 0);
const local = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString();

describe('priceLabel', () => {
  it('shows the time for a price from today', () => {
    expect(priceLabel({ source: 'yahoo', priceTime: local(20, 14, 32), fetchedAt: local(20, 14, 33), stale: false, manual: false }, now)).toBe(
      'Yahoo · 14:32',
    );
  });
  it('shows the close date for an older price', () => {
    expect(priceLabel({ source: 'eodhd', priceTime: local(19, 17, 30), fetchedAt: local(20, 9, 0), stale: false, manual: false }, now)).toBe(
      'EODHD · close 19 Dec',
    );
  });
  it('falls back to fetchedAt and names manual prices', () => {
    expect(priceLabel({ source: 'manual', priceTime: null, fetchedAt: local(18, 10, 0), stale: false, manual: true }, now)).toBe('Manual · 18 Dec');
  });
  it('maps source codes to names', () => {
    expect(sourceName('frankfurter')).toBe('ECB');
    expect(sourceName('Demo')).toBe('Demo');
    expect(sourceName('other')).toBe('other');
  });
});
