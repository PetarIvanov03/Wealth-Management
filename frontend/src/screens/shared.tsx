import { Banknote, Car, Gem, Landmark, PiggyBank, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import { createContext, useContext } from 'react';
import type { Asset, Category, Entry, Quote } from '../data/types';
import { ENTRY_TYPE_LABELS, rateKindSuffix } from '../domain/forms';
import type { PriceInfo } from '../ui/components';
import { formatDateLong, formatMoney, formatMonth, formatPercent, formatQuantity } from '../ui/format';

// ----- Surface: where the screens live (/demo or the real app) and what they can do -----

export interface Surface {
  /** "/demo" or "". */
  base: string;
  demo: boolean;
  openEntry(options?: { assetId?: string; entry?: Entry }): void;
  openAsset(options?: { asset?: Asset }): void;
}

const SurfaceContext = createContext<Surface | null>(null);
export const SurfaceProvider = SurfaceContext.Provider;
export function useSurface(): Surface {
  const s = useContext(SurfaceContext);
  if (!s) throw new Error('useSurface must be used inside a SurfaceProvider');
  return s;
}

/** The names of the categories where they stand for many assets. */
export const CATEGORY_NAMES: Record<Category, string> = { investment: 'Investments', cash: 'Cash', other: 'Other', liability: 'Liabilities' };

/** "May", or "Dec 2025" from another year. */
export function sinceMonth(month: string, from: string): string {
  const name = formatMonth(month);
  return month.slice(0, 4) === from.slice(0, 4) ? name.slice(0, 3) : name;
}

/** The icon of an asset on a small tile. */
export function AssetTile({ code, liability }: { code: string | undefined; liability?: boolean }) {
  const Icon = typeIcon(code);
  return (
    <span className={`tile${liability ? ' tile--negative' : ''}`} aria-hidden="true">
      <Icon size={19} strokeWidth={1.9} />
    </span>
  );
}

// ----- Entry types -----

export const TYPE_ICONS: Record<string, LucideIcon> = {
  etf: TrendingUp,
  gold: Gem,
  cash: Wallet,
  savings_account: PiggyBank,
  vehicle: Car,
  liability: Landmark,
};
export const typeIcon = (code: string | undefined): LucideIcon => (code ? (TYPE_ICONS[code] ?? Banknote) : Banknote);

/** Key figures of an entry, for lists. Amounts respect privacy via `money`. */
export function entrySummary(e: Entry, money: (n: number, c?: string) => string): { detail: string; amount: number | null } {
  switch (e.entryType) {
    case 'buy':
    case 'sell': {
      const p = e.payload;
      const price = p.priceCurrency === 'EUR' ? money(p.unitPrice) : `${money(p.unitPrice, p.priceCurrency)} @ ${formatQuantity(p.fxRateToEur, 'fx')}`;
      return { detail: `${formatQuantity(p.quantity)} × ${price}${p.feesEur ? ` · fees ${money(p.feesEur)}` : ''}`, amount: p.totalEur };
    }
    case 'rate_change':
      return { detail: `${formatPercent(e.payload.annualRatePct)} ${rateKindSuffix(e.payload.rateKind)}`, amount: null };
    case 'split':
      return { detail: `${formatQuantity(e.payload.ratio)}-for-1`, amount: null };
    case 'dividend':
    case 'interest':
      return { detail: e.payload.currency === 'EUR' ? '' : money(e.payload.amountOriginal, e.payload.currency), amount: e.payload.amountEur };
    case 'transfer_in':
    case 'transfer_out':
      return { detail: e.payload.quantity != null ? `${formatQuantity(e.payload.quantity)} units` : '', amount: e.payload.amountEur ?? null };
    default:
      return { detail: '', amount: e.payload.amountEur };
  }
}

/** The confirmation text names the object: "Delete this buy of 3.2 WRLD on 2026-12-01?". */
export function describeEntry(e: Entry, assetLabel: string): string {
  const what = ENTRY_TYPE_LABELS[e.entryType].toLowerCase();
  if ((e.entryType === 'buy' || e.entryType === 'sell') && e.payload.quantity) return `${what} of ${formatQuantity(e.payload.quantity)} ${assetLabel} on ${formatDateLong(e.entryDate)}`;
  if ('amountEur' in e.payload && typeof e.payload.amountEur === 'number') return `${what} of ${formatMoney(e.payload.amountEur)} on ${formatDateLong(e.entryDate)}`;
  return `${what} on ${formatDateLong(e.entryDate)}`;
}

export function priceInfo(q: Quote | undefined): PriceInfo | null {
  return q ? { source: q.source, priceTime: q.priceTime, fetchedAt: q.fetchedAt, stale: q.stale, manual: q.manual } : null;
}
