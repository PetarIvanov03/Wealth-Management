import type { Asset, Category, Entry, Id, Instrument, IsoDate, RateChangePayload, RateKind } from '../data/types';
import { compileExpression, ExpressionError } from './expression';
import type { AssetTypeRules, ValuationMethod } from './rules';

// Valuation methods and results (CLAUDE.md "Asset types and valuation", db-schema.md
// "Calculation rules"). Pure functions; all amounts in EUR. Never "profit":
//   Invested  = buys (totalEur, fees included) + deposits + standalone fees
//               (+ an opening balance, see balance methods)
//   Sold/received = sells (totalEur) + withdrawals + dividends + paid-out interest
//   Current value = per valuation method
//   Result    = current value + sold − invested

export interface Price {
  price: number;
  currency: string;
}

export interface MarketData {
  /** Latest price of an instrument (any currency, GBX allowed), or null if none. */
  getPrice(apiSymbol: string): Price | null;
  /** EUR for one unit of `currency` (EUR → 1), or null if unknown. */
  fxToEur(currency: string): number | null;
}

/** GBX / GBp (pence) → GBP. Every source is normalised the same way. */
export function normalizePrice(p: Price): Price {
  if (p.currency === 'GBX' || p.currency === 'GBp') return { price: p.price / 100, currency: 'GBP' };
  return p;
}

export interface AssetValuation {
  assetId: Id;
  method: ValuationMethod;
  category: Category;
  sign: 1 | -1;
  includeInTotal: boolean;
  /** EUR, as a magnitude (a liability's outstanding amount is positive). */
  currentValue: number;
  invested: number;
  sold: number;
  result: number;
  /** result / invested × 100, or null when nothing was invested. */
  resultPct: number | null;
  /** Net quantity (units) for quantity methods. */
  quantity: number | null;
  /** Market price per unit (per gram for gold), in priceCurrency. */
  unitPrice: number | null;
  priceCurrency: string | null;
  /** EUR per 1 priceCurrency. */
  fxRate: number | null;
  gramsPerUnit: number | null;
  totalGrams: number | null;
  discountPct: number | null;
  /** Interest accrued since the latest valuation (sync point). */
  accruedInterest: number | null;
  currentRatePct: number | null;
  /** Kind of the current rate; null without a rate. */
  currentRateKind: RateKind | null;
  /** Date of the valuation the value is based on (sync point / estimate). */
  lastValuationDate: IsoDate | null;
  /** Units are held but there is no price (or no FX rate): value counted as 0. */
  missingPrice: boolean;
  formulaError: string | null;
}

export interface ValueAssetInput {
  asset: Asset;
  rules: AssetTypeRules;
  /** Entries of this asset (any order). Entries after asOf are ignored. */
  entries: Entry[];
  instrument: Instrument | null;
  market: MarketData;
  /** The day to value at (YYYY-MM-DD). */
  asOf: IsoDate;
}

// ----- Dates -----

const DAY_MS = 86_400_000;
export function dayNumber(iso: IsoDate): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / DAY_MS);
}
export function isoFromDay(day: number): IsoDate {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** On the same day: a split applies to the quantity held before that day, so it goes first. */
const SAME_DAY_ORDER: Record<string, number> = { split: 0, valuation: 1, rate_change: 2 };
export function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort(
    (a, b) => a.entryDate.localeCompare(b.entryDate) || (SAME_DAY_ORDER[a.entryType] ?? 3) - (SAME_DAY_ORDER[b.entryType] ?? 3),
  );
}

// ----- Results shared by all methods -----

interface Flows {
  invested: number;
  sold: number;
}

function cashFlows(entries: Entry[], openingBalance: number): Flows {
  let invested = openingBalance;
  let sold = 0;
  for (const e of entries) {
    switch (e.entryType) {
      case 'buy':
        invested += e.payload.totalEur;
        break;
      case 'deposit':
      case 'fee':
        invested += e.payload.amountEur;
        break;
      case 'sell':
        sold += e.payload.totalEur;
        break;
      case 'withdraw':
      case 'dividend':
      case 'interest':
        sold += e.payload.amountEur;
        break;
      default:
        break;
    }
  }
  return { invested, sold };
}

// ----- Quantity methods -----

/** Net quantity = Σ buy − Σ sell ± transfers, with splits multiplying what is held before them. */
export function netQuantity(sorted: Entry[]): number {
  let q = 0;
  for (const e of sorted) {
    switch (e.entryType) {
      case 'buy':
        q += e.payload.quantity;
        break;
      case 'sell':
        q -= e.payload.quantity;
        break;
      case 'split':
        q *= e.payload.ratio;
        break;
      case 'transfer_in':
        q += e.payload.quantity ?? 0;
        break;
      case 'transfer_out':
        q -= e.payload.quantity ?? 0;
        break;
      default:
        break;
    }
  }
  // Remove float noise like 1e-15 after selling everything.
  return Math.abs(q) < 1e-9 ? 0 : q;
}

// ----- Balance methods (fixed_amount, interest_accrual) -----

export interface BalanceResult {
  balance: number;
  /** Interest accrued since the anchor (0 without a rate). */
  accrued: number;
  currentRatePct: number | null;
  currentRateKind: RateKind | null;
  anchorDate: IsoDate | null;
  /** Amount counted as invested before any deposit: the first entry, if it is a valuation. */
  openingBalance: number;
}

/**
 * Interest for one day, as a fraction of the balance. APY already includes the
 * compounding; a nominal rate does not. A missing kind means nominal.
 */
export function dailyRate({ annualRatePct, rateKind }: Pick<RateChangePayload, 'annualRatePct' | 'rateKind'>): number {
  return rateKind === 'apy' ? (1 + annualRatePct / 100) ** (1 / 365) - 1 : annualRatePct / 100 / 365;
}

/**
 * Latest `valuation` (sync point) + deposits − withdrawals after it, with interest
 * accrued every day at the rate in effect that day (see dailyRate). Interest
 * is credited daily, so it compounds daily. Flows on the anchor's own date are
 * taken as already included in the synced balance. Flows on a day earn interest
 * from that day on.
 */
export function balanceAt(sorted: Entry[], asOf: IsoDate, withInterest: boolean): BalanceResult {
  const end = dayNumber(asOf);
  const upTo = sorted.filter((e) => dayNumber(e.entryDate) <= end);
  const first = upTo[0];
  const openingBalance = first?.entryType === 'valuation' ? first.payload.amountEur : 0;

  let anchor: Extract<Entry, { entryType: 'valuation' }> | null = null;
  for (const e of upTo) if (e.entryType === 'valuation') anchor = e;

  const rates = upTo.filter((e) => e.entryType === 'rate_change');
  const rateOn = (day: number): RateChangePayload | null => {
    let r: RateChangePayload | null = null;
    for (const e of rates) {
      if (dayNumber(e.entryDate) <= day && e.entryType === 'rate_change') r = e.payload;
    }
    return r;
  };
  const current = rateOn(end);
  const currentRatePct = current?.annualRatePct ?? null;
  const currentRateKind = current ? (current.rateKind ?? 'nominal') : null;

  // Balance changes by day, after the anchor.
  const flows = new Map<number, number>();
  const startDay = anchor ? dayNumber(anchor.entryDate) : first ? dayNumber(first.entryDate) : end;
  for (const e of upTo) {
    const day = dayNumber(e.entryDate);
    if (anchor && day <= startDay) continue;
    let delta = 0;
    if (e.entryType === 'deposit') delta = e.payload.amountEur;
    else if (e.entryType === 'withdraw') delta = -e.payload.amountEur;
    else if (e.entryType === 'transfer_in') delta = e.payload.amountEur ?? 0;
    else if (e.entryType === 'transfer_out') delta = -(e.payload.amountEur ?? 0);
    if (delta) flows.set(day, (flows.get(day) ?? 0) + delta);
  }

  let balance = anchor ? anchor.payload.amountEur : 0;
  let accrued = 0;
  for (let day = startDay; day < end; day++) {
    balance += flows.get(day) ?? 0;
    if (withInterest) {
      const rate = rateOn(day);
      const interest = rate ? balance * dailyRate(rate) : 0;
      balance += interest;
      accrued += interest;
    }
  }
  if (startDay <= end) balance += flows.get(end) ?? 0;

  return { balance, accrued, currentRatePct, currentRateKind, anchorDate: anchor?.entryDate ?? null, openingBalance };
}

function latestValuation(sorted: Entry[], asOf: IsoDate): { amount: number; date: IsoDate } | null {
  let found: { amount: number; date: IsoDate } | null = null;
  for (const e of sorted) {
    if (e.entryType === 'valuation' && e.entryDate <= asOf) found = { amount: e.payload.amountEur, date: e.entryDate };
  }
  return found;
}

// ----- One asset -----

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function valueAsset(input: ValueAssetInput): AssetValuation {
  const { asset, rules, instrument, market, asOf } = input;
  const sorted = sortEntries(input.entries.filter((e) => e.assetId === asset.id && e.entryDate <= asOf));
  const includeInTotal = asset.payload.includeInTotal !== false;

  const v: AssetValuation = {
    assetId: asset.id,
    method: rules.valuation,
    category: rules.category,
    sign: rules.sign,
    includeInTotal,
    currentValue: 0,
    invested: 0,
    sold: 0,
    result: 0,
    resultPct: null,
    quantity: null,
    unitPrice: null,
    priceCurrency: null,
    fxRate: null,
    gramsPerUnit: null,
    totalGrams: null,
    discountPct: null,
    accruedInterest: null,
    currentRatePct: null,
    currentRateKind: null,
    lastValuationDate: null,
    missingPrice: false,
    formulaError: null,
  };

  let opening = 0;
  const scope: Record<string, number> = {};

  switch (rules.valuation) {
    case 'quantity_x_price':
    case 'quantity_x_price_discount': {
      const quantity = netQuantity(sorted);
      v.quantity = quantity;
      const raw = instrument ? market.getPrice(instrument.apiSymbol) : null;
      const price = raw ? normalizePrice(raw) : null;
      const fx = price ? market.fxToEur(price.currency) : null;
      if (price) {
        v.unitPrice = price.price;
        v.priceCurrency = price.currency;
      }
      v.fxRate = fx;
      let perUnitEur = price && fx != null ? price.price * fx : null;
      if (rules.valuation === 'quantity_x_price_discount') {
        const gramsPerUnit = num(asset.payload.gramsPerUnit, 0);
        const discountPct = num(asset.payload.discountPct, 0);
        v.gramsPerUnit = gramsPerUnit;
        v.discountPct = discountPct;
        v.totalGrams = quantity * gramsPerUnit;
        if (perUnitEur != null) perUnitEur = perUnitEur * gramsPerUnit * (1 - discountPct / 100);
        scope.gramsPerUnit = gramsPerUnit;
        scope.discountPct = discountPct;
      }
      if (perUnitEur != null) v.currentValue = quantity * perUnitEur;
      else v.missingPrice = quantity !== 0;
      scope.quantity = quantity;
      scope.price = price?.price ?? 0;
      scope.fx = fx ?? 0;
      break;
    }
    case 'fixed_amount':
    case 'interest_accrual': {
      const accrue = rules.valuation === 'interest_accrual';
      const b = balanceAt(sorted, asOf, accrue);
      v.currentValue = b.balance;
      v.lastValuationDate = b.anchorDate;
      opening = b.openingBalance;
      if (accrue) {
        v.accruedInterest = b.accrued;
        v.currentRatePct = b.currentRatePct;
        v.currentRateKind = b.currentRateKind;
      }
      break;
    }
    case 'manual_valuation':
    case 'liability': {
      const latest = latestValuation(sorted, asOf);
      v.currentValue = latest?.amount ?? 0;
      v.lastValuationDate = latest?.date ?? null;
      break;
    }
  }

  const flows = cashFlows(sorted, opening);
  v.invested = flows.invested;
  v.sold = flows.sold;

  if (rules.formula) {
    for (const [k, val] of Object.entries(asset.payload)) {
      if (typeof val === 'number' && Number.isFinite(val) && !(k in scope)) scope[k] = val;
    }
    scope.value = v.currentValue;
    scope.invested = v.invested;
    scope.sold = v.sold;
    try {
      v.currentValue = compileExpression(rules.formula).evaluate(scope);
    } catch (e) {
      v.formulaError = e instanceof ExpressionError ? e.message : 'Formula failed';
    }
  }

  v.result = v.currentValue + v.sold - v.invested;
  v.resultPct = v.invested > 0 ? (v.result / v.invested) * 100 : null;
  return v;
}
