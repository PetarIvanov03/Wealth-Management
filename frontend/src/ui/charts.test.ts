import { describe, expect, it } from 'vitest';
import { niceTicks } from './charts';
import { formatMoneyShort } from './format';

describe('niceTicks', () => {
  it('covers the values with round steps', () => {
    expect(niceTicks(8620, 14147, 3)).toEqual([8000, 10000, 12000, 14000]);
    expect(niceTicks(0, 95, 4)).toEqual([0, 25, 50, 75, 100]);
  });

  it('works for a flat line', () => {
    const t = niceTicks(500, 500);
    expect(t[0]).toBeLessThanOrEqual(500);
    expect(t.at(-1)).toBeGreaterThanOrEqual(500);
  });

  it('gives gridlines that are close together different labels', () => {
    const labels = niceTicks(13100, 14200, 3).map((t) => formatMoneyShort(t, 'EUR', 2));
    expect(new Set(labels).size).toBe(labels.length);
  });
});
