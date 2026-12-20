// get-quotes: prices and FX for the signed-in user's instruments.
//
// Per symbol: fresh cache → freshness layer (Yahoo; short timeout, ~1 h silent
// back-off on failure) → official base (EODHD → Alpha Vantage; gold: MetalCharts
// → API Ninjas) → stale cache (with its time). Manual prices are applied by the
// app. The shared cache (price_cache, fx_cache) is written here with the service
// role; it holds market data only, never anything personal.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, env, error, json } from '../_shared/http.ts';
import { isFresh, isSuspiciousJump, normalize, type RawPrice } from '../_shared/quoteLogic.ts';
import { fetchFx, providersFor, type Provider } from './providers.ts';

const BACKOFF_MS = 60 * 60_000;
const backoffUntil = new Map<string, number>();
const MAX_SYMBOLS = 50;

interface CacheRow {
  api_symbol: string;
  price: number;
  currency: string;
  price_time: string | null;
  source: string;
  fetched_at: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return error(405, 'POST only');

  const auth = req.headers.get('Authorization');
  if (!auth) return error(401, 'Sign in first');
  const userDb = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: userData } = await userDb.auth.getUser();
  if (!userData.user) return error(401, 'Sign in first');
  const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  let body: { symbols?: unknown; fx?: unknown };
  try {
    body = await req.json();
  } catch {
    return error(400, 'Expected JSON');
  }
  const symbols = [...new Set(Array.isArray(body.symbols) ? body.symbols.filter((s): s is string => typeof s === 'string' && /^[A-Za-z0-9.=^_-]{1,32}$/.test(s)) : [])].slice(0, MAX_SYMBOLS);
  const fxBases = [...new Set(Array.isArray(body.fx) ? body.fx.filter((s): s is string => typeof s === 'string' && /^[A-Z]{3}$/.test(s) && s !== 'EUR') : [])].slice(0, 10);
  const now = new Date();

  // FX first: gold in USD needs EUR per USD.
  const fxCache = new Map<string, { rate: number; rate_date: string | null; fetched_at: string; source: string }>();
  const getFx = async (base: string) => {
    if (fxCache.has(base)) return fxCache.get(base)!;
    const { data: cached } = await service.from('fx_cache').select('rate, rate_date, fetched_at').eq('base', base).eq('quote', 'EUR').maybeSingle();
    if (cached && isFresh('frankfurter', cached.fetched_at, now)) {
      const hit = { ...cached, rate: Number(cached.rate), source: 'cache' };
      fxCache.set(base, hit);
      return hit;
    }
    const fresh = await fetchFx(base);
    if (fresh) {
      const row = { base, quote: 'EUR', rate: fresh.rate, rate_date: fresh.rateDate, fetched_at: now.toISOString() };
      await service.from('fx_cache').upsert(row, { onConflict: 'base,quote' });
      const hit = { rate: fresh.rate, rate_date: fresh.rateDate, fetched_at: row.fetched_at, source: fresh.source };
      fxCache.set(base, hit);
      return hit;
    }
    if (cached) {
      const hit = { ...cached, rate: Number(cached.rate), source: 'cache' };
      fxCache.set(base, hit);
      return hit;
    }
    return null;
  };

  // The user's own instruments tell the quote currency of each symbol.
  const { data: instruments } = symbols.length ? await userDb.from('instruments').select('api_symbol, currency').in('api_symbol', symbols) : { data: [] };
  const currencyOf = new Map((instruments ?? []).map((i: { api_symbol: string; currency: string }) => [i.api_symbol, i.currency]));
  const { data: cachedRows } = symbols.length ? await service.from('price_cache').select('*').in('api_symbol', symbols) : { data: [] };
  const cache = new Map((cachedRows ?? []).map((r: CacheRow) => [r.api_symbol, { ...r, price: Number(r.price) }]));

  const tryProvider = async (p: Provider, symbol: string, currency: string): Promise<RawPrice | null> => {
    const key = `${p.name}:${symbol}`;
    if (p.freshness && (backoffUntil.get(key) ?? 0) > Date.now()) return null;
    try {
      const raw = await p.fetch(symbol, { currency, eurPerUsd: async () => (await getFx('USD'))?.rate ?? null });
      if (!raw && p.freshness) backoffUntil.set(key, Date.now() + BACKOFF_MS);
      return raw ? normalize(raw) : null;
    } catch {
      if (p.freshness) backoffUntil.set(key, Date.now() + BACKOFF_MS);
      return null;
    }
  };

  const quotes = [];
  for (const symbol of symbols) {
    const cached = cache.get(symbol);
    if (cached && isFresh(cached.source, cached.fetched_at, now)) {
      quotes.push({ apiSymbol: symbol, price: cached.price, currency: cached.currency, source: cached.source, priceTime: cached.price_time, fetchedAt: cached.fetched_at, stale: false });
      continue;
    }
    const currency = currencyOf.get(symbol) ?? cached?.currency ?? 'EUR';
    let chosen: { price: RawPrice; source: string } | null = null;
    let suspicious: { price: RawPrice; source: string } | null = null;
    for (const p of providersFor(symbol)) {
      const raw = await tryProvider(p, symbol, currency);
      if (!raw) continue;
      if (suspicious) {
        // A second source agreeing within 5 % confirms the jump.
        if (Math.abs(raw.price / suspicious.price.price - 1) < 0.05) chosen = suspicious;
        else if (!isSuspiciousJump(raw.price, cached?.price)) chosen = { price: raw, source: p.name };
        if (chosen) break;
        continue;
      }
      if (isSuspiciousJump(raw.price, cached?.price)) {
        suspicious = { price: raw, source: p.name };
        continue;
      }
      chosen = { price: raw, source: p.name };
      break;
    }
    if (chosen) {
      const row = { api_symbol: symbol, price: chosen.price.price, currency: chosen.price.currency, price_time: chosen.price.priceTime, source: chosen.source, fetched_at: now.toISOString() };
      await service.from('price_cache').upsert(row, { onConflict: 'api_symbol' });
      quotes.push({ apiSymbol: symbol, price: row.price, currency: row.currency, source: row.source, priceTime: row.price_time, fetchedAt: row.fetched_at, stale: false });
    } else if (cached) {
      quotes.push({ apiSymbol: symbol, price: cached.price, currency: cached.currency, source: cached.source, priceTime: cached.price_time, fetchedAt: cached.fetched_at, stale: true });
    }
  }

  const fx = [];
  for (const base of fxBases) {
    const r = await getFx(base);
    if (r) fx.push({ base, quote: 'EUR', rate: r.rate, rateDate: r.rate_date, source: r.source, fetchedAt: r.fetched_at });
  }

  return json({ quotes, fx });
});
