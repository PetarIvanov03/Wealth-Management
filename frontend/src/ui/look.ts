// How the net worth is shown and in which colours (ui-design.md §2.1). Kept per device, never any data.
// The rest of the palette is mixed from these three colours in styles/tokens.css.

export const COLOURS = [
  { id: 'soft', name: 'Soft blue', hex: '#456bbf' },
  { id: 'ocean', name: 'Ocean', hex: '#2b6cab' },
  { id: 'steel', name: 'Steel', hex: '#4c6680' },
  { id: 'petrol', name: 'Petrol', hex: '#2a717c' },
  { id: 'violet', name: 'Violet', hex: '#6a5eb3' },
  { id: 'plum', name: 'Plum', hex: '#87527c' },
  { id: 'bronze', name: 'Bronze', hex: '#846539' },
  { id: 'graphite', name: 'Graphite', hex: '#55555f' },
] as const;

export type ColourId = (typeof COLOURS)[number]['id'];

export interface Look {
  /** `full`: the net worth on a field of colour over the whole screen. `card`: on a card. */
  layout: 'full' | 'card';
  card: ColourId;
  portions: ColourId;
  /** Only for `card`: with `full` the page takes the colour of the card. */
  page: ColourId;
}

export const DEFAULT_LOOK: Look = { layout: 'full', card: 'soft', portions: 'petrol', page: 'soft' };

export function colour(id: ColourId): (typeof COLOURS)[number] {
  return COLOURS.find((c) => c.id === id) ?? COLOURS[0];
}

/** Reads what was saved. Anything unknown falls back to the default, one choice at a time. */
export function parseLook(saved: string | null): Look {
  let v: Partial<Record<keyof Look, unknown>> = {};
  try {
    v = (JSON.parse(saved ?? '{}') as typeof v | null) ?? {};
  } catch {
    /* not ours: use the defaults */
  }
  const pick = (k: 'card' | 'portions' | 'page') => COLOURS.find((c) => c.id === v[k])?.id ?? DEFAULT_LOOK[k];
  return { layout: v.layout === 'card' ? 'card' : 'full', card: pick('card'), portions: pick('portions'), page: pick('page') };
}

/** `share` percent of the first colour, the rest of the second, as color-mix does it in tokens.css. */
export function mix(a: string, share: number, b: string): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round((part(a, i) * share + part(b, i) * (100 - share)) / 100).toString(16).padStart(2, '0')).join('')}`;
}

/** The bar of the browser continues the top of the page: the same mixes as --h1 and --topbar-bg in tokens.css. */
export function barColour(look: Look, dark: boolean): string {
  if (look.layout === 'card') return dark ? '#0b0b0d' : mix(mix(colour(look.page).hex, 82, '#8d929c'), 42, '#ffffff');
  const card = colour(look.card).hex;
  return dark ? mix(card, 76, '#0b0d14') : mix(card, 44, '#0a1440');
}

/** The three colours the stylesheet starts from. */
export function lookColours(look: Look): { '--H': string; '--P': string; '--B': string } {
  return {
    '--H': colour(look.card).hex,
    '--P': colour(look.portions).hex,
    '--B': colour(look.layout === 'full' ? look.card : look.page).hex,
  };
}
