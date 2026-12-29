import { describe, expect, it } from 'vitest';
import { goesOn, rubber } from './drag';

describe('goesOn', () => {
  it('goes on when far enough or fast enough', () => {
    expect(goesOn(170, 0, 390, 0.4)).toBe(true);
    expect(goesOn(40, 0.6, 390, 0.4)).toBe(true);
  });
  it('comes back when neither, when thrown back, or when it went the other way', () => {
    expect(goesOn(100, 0.1, 390, 0.4)).toBe(false);
    expect(goesOn(300, -0.5, 390, 0.4)).toBe(false);
    expect(goesOn(-200, -1, 390, 0.4)).toBe(false);
    expect(goesOn(6, 1, 390, 0.4)).toBe(false);
  });
});

describe('rubber', () => {
  it('keeps the direction and never passes the end', () => {
    expect(rubber(0)).toBe(0);
    expect(rubber(40)).toBeGreaterThan(0);
    expect(rubber(-40)).toBe(-rubber(40));
    expect(rubber(5000)).toBeLessThan(56);
  });
});
