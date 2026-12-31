import { describe, expect, it } from 'vitest';
import { barColour, COLOURS, DEFAULT_LOOK, lookColours, parseLook } from './look';

describe('look', () => {
  it('uses the defaults for nothing, rubbish and null', () => {
    for (const s of [null, '', 'x{', 'null', '[]', '5']) expect(parseLook(s)).toEqual(DEFAULT_LOOK);
  });

  it('keeps what is known and replaces only what is not', () => {
    expect(parseLook('{"layout":"card","card":"plum","portions":"pink","page":"steel"}')).toEqual({ layout: 'card', card: 'plum', portions: 'petrol', page: 'steel' });
  });

  it('reads back every colour it saved', () => {
    for (const c of COLOURS) {
      const look = { layout: 'card', card: c.id, portions: c.id, page: c.id } as const;
      expect(parseLook(JSON.stringify(look))).toEqual(look);
    }
  });

  it('gives the page the colour of the card in full screen only', () => {
    const look = { layout: 'full', card: 'plum', portions: 'petrol', page: 'steel' } as const;
    expect(lookColours(look)['--B']).toBe('#87527c');
    expect(lookColours({ ...look, layout: 'card' })['--B']).toBe('#4c6680');
  });

  it('gives the bar of the browser a plain colour, darker than the chosen one', () => {
    const full = { layout: 'full', card: 'soft', portions: 'petrol', page: 'soft' } as const;
    for (const look of [full, { ...full, layout: 'card' } as const])
      for (const dark of [true, false]) expect(barColour(look, dark)).toMatch(/^#[0-9a-f]{6}$/);
    expect(barColour(full, false)).toBe('#243a78');
    expect(barColour({ ...full, layout: 'card' }, true)).toBe('#0b0b0d');
  });
});
