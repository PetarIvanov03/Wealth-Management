import type { IsoDate, Snapshot } from '../data/types';
import type { Portfolio } from './portfolio';

/** One month of the net worth. `null`: no snapshot was made. */
export interface MonthPoint {
  /** YYYY-MM-01 */
  month: IsoDate;
  netWorth: number | null;
  investment: number | null;
  cash: number | null;
  other: number | null;
}

/**
 * The months up to now, one point each. Past months come from the snapshots, the current one is what the assets are
 * worth now. What is left out of the total today is taken out of the past too, or the line would fall for no reason.
 */
export function netWorthHistory(snapshots: Snapshot[], portfolio: Portfolio, keep = Infinity): MonthPoint[] {
  const current = `${portfolio.asOf.slice(0, 7)}-01`;
  const past = new Map(snapshots.filter((s) => s.snapshotMonth < current).map((s) => [s.snapshotMonth, s.payload]));
  const first = [...past.keys()].sort()[0] ?? current;
  const months = monthRange(first, current);
  const leftOut = [...portfolio.assets.values()].filter((v) => !v.includeInTotal);
  const t = portfolio.totals;
  return months.slice(-Math.min(keep, months.length)).map((month) => {
    if (month === current) return { month, netWorth: t.netWorth, investment: t.investments, cash: t.cash, other: t.other };
    const p = past.get(month);
    if (!p) return { month, netWorth: null, investment: null, cash: null, other: null };
    const point = { month, netWorth: p.netWorth, investment: p.investments, cash: p.cash, other: p.other };
    for (const v of leftOut) {
      const then = p.byAsset[v.assetId] ?? 0;
      point.netWorth -= then;
      if (v.category !== 'liability') point[v.category] -= then;
    }
    return point;
  });
}

/** The change at `index` since the last month before it that has a value. */
export function changeSince(points: MonthPoint[], index: number): { amount: number; month: IsoDate } | null {
  const now = points[index]?.netWorth;
  if (now == null) return null;
  for (let i = index - 1; i >= 0; i--) {
    const p = points[i]!;
    if (p.netWorth != null) return { amount: now - p.netWorth, month: p.month };
  }
  return null;
}

/** Every month from `from` to `to` (YYYY-MM-01), so missing months show as gaps. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const ey = Number(to.slice(0, 4));
  const em = Number(to.slice(5, 7));
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}-01`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}
