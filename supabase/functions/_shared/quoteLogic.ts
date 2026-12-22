// Pure price logic shared by get-quotes and its tests (no Deno or network APIs).

export type SourceKind = 'freshness' | 'official-eod' | 'official-hourly' | 'fx-daily';

export const SOURCE_KIND: Record<string, SourceKind> = {
  yahoo: 'freshness',
  xaus: 'freshness',
  eodhd: 'official-eod',
  alphavantage: 'official-eod',
  metalcharts: 'official-hourly',
  apininjas: 'official-hourly',
  frankfurter: 'fx-daily',
};

const MIN = 60_000;
export const FRESHNESS_TTL_MS = 10 * MIN;
export const HOURLY_TTL_MS = 60 * MIN;
/** End-of-day sources: refreshed at most once a day, after this hour (UTC) — European closes are done by then. */
export const EOD_REFRESH_HOUR_UTC = 18;
/** ECB reference rates are published around 16:00 CET. */
export const FX_REFRESH_HOUR_UTC = 15;

function lastBoundary(now: Date, hourUtc: number): number {
  const b = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc);
  return now.getTime() >= b ? b : b - 24 * 3600_000;
}

/** Is a cached value from `source`, fetched at `fetchedAt`, still fresh at `now`? */
export function isFresh(source: string, fetchedAt: string | Date, now: Date): boolean {
  const t = new Date(fetchedAt).getTime();
  switch (SOURCE_KIND[source]) {
    case 'freshness':
      return now.getTime() - t < FRESHNESS_TTL_MS;
    case 'official-hourly':
      return now.getTime() - t < HOURLY_TTL_MS;
    case 'official-eod':
      return t >= lastBoundary(now, EOD_REFRESH_HOUR_UTC);
    case 'fx-daily':
      return t >= lastBoundary(now, FX_REFRESH_HOUR_UTC);
    default:
      return now.getTime() - t < FRESHNESS_TTL_MS;
  }
}

export interface RawPrice {
  price: number;
  currency: string;
  priceTime: string | null;
}

/** Every source is normalised the same way: GBX/GBp (pence) → GBP. */
export function normalize(p: RawPrice): RawPrice {
  if (p.currency === 'GBX' || p.currency === 'GBp') return { ...p, price: p.price / 100, currency: 'GBP' };
  return { ...p, currency: p.currency.toUpperCase() };
}

export const TROY_OUNCE_GRAMS = 31.1034768;

/** USD per troy ounce → EUR per gram. */
export function usdOunceToEurGram(usdPerOunce: number, eurPerUsd: number): number {
  return (usdPerOunce * eurPerUsd) / TROY_OUNCE_GRAMS;
}

/** A jump of more than this from the last cached price needs a second source to agree. */
export const MAX_JUMP = 0.25;

export function isSuspiciousJump(next: number, previous: number | null | undefined): boolean {
  if (previous == null || previous <= 0) return false;
  return Math.abs(next / previous - 1) > MAX_JUMP;
}

/** Map our api_symbol (e.g. WRLD.XETRA, USEQ.LSE, ABCD.AS) to Yahoo's ticker. */
export function yahooSymbol(apiSymbol: string): string {
  const [base, ex] = apiSymbol.split('.');
  const map: Record<string, string> = { XETRA: 'DE', LSE: 'L', AS: 'AS', PA: 'PA', MI: 'MI', SW: 'SW', F: 'F' };
  return ex ? `${base}.${map[ex] ?? ex}` : apiSymbol;
}

/** Map our api_symbol to Alpha Vantage's ticker (coverage to verify per exchange). */
export function alphaVantageSymbol(apiSymbol: string): string {
  const [base, ex] = apiSymbol.split('.');
  const map: Record<string, string> = { XETRA: 'DEX', LSE: 'LON', AS: 'AMS' };
  return ex ? `${base}.${map[ex] ?? ex}` : apiSymbol;
}

export const GOLD_SYMBOL = 'XAU';
