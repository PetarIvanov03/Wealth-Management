// Fixed demo prices. The demo never calls a price API; every quote has source "Demo".
// Symbols match the made-up instruments in sample-data/demo.json.

export const DEMO_SOURCE = 'Demo';

export interface DemoPrice {
  price: number;
  currency: string;
}

export const DEMO_PRICES: Readonly<Record<string, DemoPrice>> = {
  'WRLD.XETRA': { price: 124.3, currency: 'EUR' },
  'EURQ.XETRA': { price: 47.85, currency: 'EUR' },
  'USEQ.LSE': { price: 96.2, currency: 'GBP' },
  /** Gold spot, EUR per gram. */
  XAU: { price: 118.4, currency: 'EUR' },
};

export const DEMO_FX: Readonly<Record<string, number>> = {
  'GBP/EUR': 1.1712,
};
