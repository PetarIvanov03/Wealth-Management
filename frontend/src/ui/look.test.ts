import { describe, expect, it } from 'vitest';
import { COLOURS, DEFAULT_LOOK, lookColours, parseLook } from './look';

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
});
