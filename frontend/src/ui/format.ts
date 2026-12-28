// Shared formatters (CLAUDE.md "Formats"). Used by AnimatedNumber and by static text,
// so a value looks the same while it animates and when it settles.
//   money  €1,234.56 / £1,234.56   (2 decimals)
//   shares up to 6 decimals, grams 4, FX 6, percentages 2
//   dates  YYYY-MM-DD in inputs/tables, "20 Dec 2026" in headings

/** Typographic minus, as in the design ("−€88.40"). */
export const MINUS = '\u2212';
/** What a masked amount looks like in privacy mode. */
export const MASK = '••••';

const CURRENCY_SYMBOLS: Record<string, string> = { EUR: '€', GBP: '£', USD: '$' };

const numberFormats = new Map<string, Intl.NumberFormat>();
function nf(min: number, max: number): Intl.NumberFormat {
  const k = `${min}:${max}`;
  let f = numberFormats.get(k);
  if (!f) {
    f = new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });
    numberFormats.set(k, f);
  }
  return f;
}

/** Avoids "−0.00" for values that round to zero. */
function isZeroAt(value: number, decimals: number): boolean {
  return Math.abs(value) < 0.5 * 10 ** -decimals;
}

export interface SignOptions {
  /** Show "+" for positive values (results, changes). Default false. */
  sign?: boolean;
}

export function currencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency] ?? `${currency} `;
}

export interface MoneyParts {
  /** "", "+" or "−". */
  sign: string;
  symbol: string;
  /** Digits with grouping and 2 decimals, no sign. */
  number: string;
}

export function formatMoneyParts(value: number, currency = 'EUR', options: SignOptions = {}): MoneyParts {
  const zero = isZeroAt(value, 2);
  const sign = zero ? '' : value < 0 ? MINUS : options.sign ? '+' : '';
  return { sign, symbol: currencySymbol(currency), number: nf(2, 2).format(zero ? 0 : Math.abs(value)) };
}

/** `€1,234.56`, `−€88.40`, `+€1,204.10` (with `sign`), `£12.00`. */
export function formatMoney(value: number, currency = 'EUR', options: SignOptions = {}): string {
  const p = formatMoneyParts(value, currency, options);
  return `${p.sign}${p.symbol}${p.number}`;
}

/** Masked amount for privacy mode: `€ ••••`. */
export function maskedMoney(currency = 'EUR'): string {
  return `${currencySymbol(currency).trim()} ${MASK}`;
}

/** `6.88%`, `+6.88%` (with `sign`), `−2.40%`. */
export function formatPercent(value: number, options: SignOptions & { decimals?: number } = {}): string {
  const decimals = options.decimals ?? 2;
  const zero = isZeroAt(value, decimals);
  const sign = zero ? '' : value < 0 ? MINUS : options.sign ? '+' : '';
  return `${sign}${nf(decimals, decimals).format(zero ? 0 : Math.abs(value))}%`;
}

/** Percentage points, for weight deviations: `+2.40 pp`. */
export function formatPoints(value: number): string {
  return `${formatPercent(value, { sign: true }).slice(0, -1)} pp`;
}

export type QuantityKind = 'shares' | 'grams' | 'fx' | 'plain';
const QUANTITY_DECIMALS: Record<QuantityKind, [number, number]> = {
  shares: [0, 6],
  grams: [0, 4],
  fx: [6, 6],
  plain: [0, 2],
};

/** Shares up to 6 decimals, grams up to 4, FX rates exactly 6. */
export function formatQuantity(value: number, kind: QuantityKind = 'shares'): string {
  const [min, max] = QUANTITY_DECIMALS[kind];
  const zero = isZeroAt(value, max);
  const text = nf(min, max).format(zero ? 0 : Math.abs(value));
  return !zero && value < 0 ? `${MINUS}${text}` : text;
}

/** Parses `YYYY-MM-DD` as a calendar date (no time zone shift). */
function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-12-20` (inputs and tables). Accepts a Date or an ISO string. */
export function formatDate(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** `20 Dec 2026` (headings). */
export function formatDateLong(iso: string): string {
  const d = parseIsoDate(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** `Dec 2026` (months in history). */
export function formatMonth(iso: string): string {
  const d = parseIsoDate(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** `20 Dec` (short dates in chips). */
export function formatDayMonth(iso: string): string {
  const d = parseIsoDate(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Local time `14:32` of an ISO timestamp. */
export function formatTime(isoDateTime: string): string {
  const d = new Date(isoDateTime);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Short money for chart axes: `€48k`, `€1.2M`, `€950`. `decimals` keeps close gridlines apart: `€13.5k`. */
export function formatMoneyShort(value: number, currency = 'EUR', decimals?: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? MINUS : '';
  const sym = currencySymbol(currency);
  if (abs >= 1e6) return `${sign}${sym}${trimZeros((abs / 1e6).toFixed(decimals ?? 1))}M`;
  if (abs >= 1e3) return `${sign}${sym}${trimZeros((abs / 1e3).toFixed(decimals ?? (abs >= 1e4 ? 0 : 1)))}k`;
  return `${sign}${sym}${Math.round(abs)}`;
}

function trimZeros(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}
