// Price providers behind one adapter shape. Each returns a raw price or null
// (null = no answer: skipped silently). Keys come from Supabase secrets
// (production) or supabase/functions/.env (local); never from the browser.

import { alphaVantageSymbol, GOLD_SYMBOL, type RawPrice, usdOunceToEurGram, yahooSymbol } from '../_shared/quoteLogic.ts';

export interface Provider {
  name: string;
  /** Freshness layer: short timeout and a back-off after failures. */
  freshness: boolean;
  fetch(apiSymbol: string, ctx: ProviderContext): Promise<RawPrice | null>;
}

export interface ProviderContext {
  /** Instrument quote currency (after normalisation), e.g. EUR or GBP. */
  currency: string;
  /** EUR per 1 USD, for gold quoted in USD/oz. */
  eurPerUsd(): Promise<number | null>;
}

const FRESH_TIMEOUT_MS = 3000;
const OFFICIAL_TIMEOUT_MS = 8000;

async function getJson(url: string, timeoutMs: number, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (wealth-management price fetcher)', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Yahoo Finance chart API (unofficial, no key). ETFs: ~15 min delayed. */
export const yahoo: Provider = {
  name: 'yahoo',
  freshness: true,
  async fetch(apiSymbol) {
    if (apiSymbol === GOLD_SYMBOL) return null;
    const data = (await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(apiSymbol))}?interval=1d&range=1d`, FRESH_TIMEOUT_MS)) as {
      chart?: { result?: { meta?: { regularMarketPrice?: number; currency?: string; regularMarketTime?: number } }[] };
    };
    const meta = data.chart?.result?.[0]?.meta;
    const price = num(meta?.regularMarketPrice);
    if (!price || !meta?.currency) return null;
    return { price, currency: meta.currency, priceTime: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null };
  },
};

/**
 * Gold freshness: xaus.com (EUR per gram, no key) is the planned source; its
 * endpoint is to be confirmed. Until then the Yahoo gold future (GC=F, USD/oz)
 * converted to EUR/g serves as the near-live layer.
 */
export const yahooGold: Provider = {
  name: 'yahoo',
  freshness: true,
  async fetch(apiSymbol, ctx) {
    if (apiSymbol !== GOLD_SYMBOL) return null;
    const data = (await getJson('https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=1d&range=1d', FRESH_TIMEOUT_MS)) as {
      chart?: { result?: { meta?: { regularMarketPrice?: number; regularMarketTime?: number } }[] };
    };
    const meta = data.chart?.result?.[0]?.meta;
    const usd = num(meta?.regularMarketPrice);
    const eurPerUsd = await ctx.eurPerUsd();
    if (!usd || !eurPerUsd) return null;
    return { price: usdOunceToEurGram(usd, eurPerUsd), currency: 'EUR', priceTime: meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null };
  },
};

/** EODHD real-time/EOD endpoint (official base for ETFs). Returns the last close on the free plan. */
export const eodhd: Provider = {
  name: 'eodhd',
  freshness: false,
  async fetch(apiSymbol, ctx) {
    const key = Deno.env.get('EODHD_API_KEY');
    if (!key || apiSymbol === GOLD_SYMBOL) return null;
    const data = (await getJson(`https://eodhd.com/api/real-time/${encodeURIComponent(apiSymbol)}?api_token=${encodeURIComponent(key)}&fmt=json`, OFFICIAL_TIMEOUT_MS)) as {
      close?: number | string;
      previousClose?: number | string;
      timestamp?: number;
    };
    const price = num(data.close) ?? num(data.previousClose);
    if (!price) return null;
    // EODHD gives no currency; London prices are usually in pence (GBX). The
    // sanity check against the last cached price catches a wrong unit.
    return { price, currency: ctx.currency, priceTime: data.timestamp ? new Date(data.timestamp * 1000).toISOString() : null };
  },
};

/** Alpha Vantage GLOBAL_QUOTE (fallback for ETFs). */
export const alphaVantage: Provider = {
  name: 'alphavantage',
  freshness: false,
  async fetch(apiSymbol, ctx) {
    const key = Deno.env.get('ALPHA_VANTAGE_API_KEY');
    if (!key || apiSymbol === GOLD_SYMBOL) return null;
    const data = (await getJson(
      `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(alphaVantageSymbol(apiSymbol))}&apikey=${encodeURIComponent(key)}`,
      OFFICIAL_TIMEOUT_MS,
    )) as { 'Global Quote'?: Record<string, string> };
    const q = data['Global Quote'];
    const price = num(q?.['05. price']);
    if (!price) return null;
    const day = q?.['07. latest trading day'];
    return { price, currency: ctx.currency, priceTime: day ? `${day}T17:30:00Z` : null };
  },
};

/**
 * MetalCharts (official base for gold, EUR/g). The endpoint and response shape
 * are to be confirmed with a real key; until then this adapter answers nothing
 * and the fallback (API Ninjas) is used.
 */
export const metalcharts: Provider = {
  name: 'metalcharts',
  freshness: false,
  fetch() {
    return Promise.resolve(null);
  },
};

/** API Ninjas gold price (USD/oz, last daily close) → EUR/g. */
export const apiNinjas: Provider = {
  name: 'apininjas',
  freshness: false,
  async fetch(apiSymbol, ctx) {
    const key = Deno.env.get('API_NINJAS_API_KEY');
    if (!key || apiSymbol !== GOLD_SYMBOL) return null;
    const data = (await getJson('https://api.api-ninjas.com/v1/goldprice', OFFICIAL_TIMEOUT_MS, { 'X-Api-Key': key })) as { price?: number; timestamp?: number };
    const usd = num(data.price);
    const eurPerUsd = await ctx.eurPerUsd();
    if (!usd || !eurPerUsd) return null;
    return { price: usdOunceToEurGram(usd, eurPerUsd), currency: 'EUR', priceTime: data.timestamp ? new Date(data.timestamp * 1000).toISOString() : null };
  },
};

/** Order per symbol: freshness layer first, then the official base. */
export function providersFor(apiSymbol: string): Provider[] {
  return apiSymbol === GOLD_SYMBOL ? [yahooGold, metalcharts, apiNinjas] : [yahoo, eodhd, alphaVantage];
}

// ----- FX (to EUR) -----

export interface RawFx {
  rate: number;
  rateDate: string | null;
  source: string;
}

/** Yahoo `GBPEUR=X` (near-live), then Frankfurter (ECB reference rate). */
export async function fetchFx(base: string): Promise<RawFx | null> {
  try {
    const data = (await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${base}EUR%3DX?interval=1d&range=1d`, FRESH_TIMEOUT_MS)) as {
      chart?: { result?: { meta?: { regularMarketPrice?: number; regularMarketTime?: number } }[] };
    };
    const meta = data.chart?.result?.[0]?.meta;
    const rate = num(meta?.regularMarketPrice);
    if (rate) return { rate, rateDate: meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10) : null, source: 'yahoo' };
  } catch {
    /* fall through to the ECB rate */
  }
  try {
    const data = (await getJson(`https://api.frankfurter.app/latest?from=${base}&to=EUR`, OFFICIAL_TIMEOUT_MS)) as { rates?: { EUR?: number }; date?: string };
    const rate = num(data.rates?.EUR);
    if (rate) return { rate, rateDate: data.date ?? null, source: 'frankfurter' };
  } catch {
    /* no rate */
  }
  return null;
}
