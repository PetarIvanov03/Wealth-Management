import { describe, expect, it } from 'vitest';
import { axisLabelIndexes } from './charts';

describe('axisLabelIndexes', () => {
  it('always ends with the last month', () => {
    for (const n of [1, 2, 7, 12, 40]) expect(axisLabelIndexes(n, 230).at(-1)).toBe(n - 1);
    expect(axisLabelIndexes(0, 230)).toEqual([]);
  });

  it('leaves at least 50 px between two labels', () => {
    for (const w of [180, 230, 300, 960])
      for (const n of [2, 6, 11, 12, 13, 36]) {
        const at = axisLabelIndexes(n, w).map((i) => (i / (n - 1)) * w);
        for (let k = 1; k < at.length; k++) expect(at[k]! - at[k - 1]!).toBeGreaterThanOrEqual(49.99);
      }
  });

  it('shows every month when there is room', () => {
    expect(axisLabelIndexes(12, 960)).toHaveLength(12);
  });
});
