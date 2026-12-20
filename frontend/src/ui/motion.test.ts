import { describe, expect, it } from 'vitest';
import { cubicBezier, easeOut, numberDuration, tweenAt } from './motion';

describe('easing', () => {
  it('starts at 0, ends at 1, is monotonic', () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    let prev = 0;
    for (let t = 0.05; t < 1; t += 0.05) {
      const v = easeOut(t);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
  it('ease-out is ahead of linear', () => {
    expect(easeOut(0.25)).toBeGreaterThan(0.5);
  });
  it('linear bezier is the identity', () => {
    expect(cubicBezier(0, 0, 1, 1, 0.3)).toBeCloseTo(0.3, 5);
  });
});

describe('tweenAt', () => {
  it('passes through intermediate values (0 → 5 shows 1, 2, 3, 4)', () => {
    const seen = new Set<number>();
    for (let ms = 0; ms <= 800; ms += 4) seen.add(Math.round(tweenAt(0, 5, ms, 800)));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('ends exactly on the target', () => {
    expect(tweenAt(1200, 1250, 800, 800)).toBe(1250);
    expect(tweenAt(1200, 1250, 5000, 800)).toBe(1250);
    expect(tweenAt(10, -10, 0, 800)).toBe(10);
  });
});

describe('numberDuration', () => {
  it('full duration for big changes, scaled down to 300 ms for tiny ones', () => {
    expect(numberDuration(0, 48215)).toBe(800);
    expect(numberDuration(1000, 1001)).toBe(310);
    expect(numberDuration(5, 5)).toBe(0);
  });
});
