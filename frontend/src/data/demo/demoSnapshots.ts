import { computePortfolio, marketFrom, toSnapshotPayload } from '../../domain/portfolio';
import { dayNumber } from '../../domain/valuation';
import type { DataSource } from '../DataSource';
import type { IsoDate } from '../types';
import { DEMO_FX, DEMO_PRICES } from './demoPrices';

/** Months the demo leaves out, to show gaps in the history ("the app was not opened"). */
export const DEMO_GAP_MONTHS = [3, 8];

/**
 * Builds the demo's monthly snapshots in memory: one per month from the first
 * entry's month to the current month, valued on the 1st (the current month: today),
 * with a made-up gentle price path so the chart is not flat. Some months are left
 * out to show gaps. Real snapshots are created by the app on the first unlock of a month.
 */
export async function generateDemoSnapshots(ds: DataSource, today: IsoDate): Promise<number> {
  const [assets, assetTypes, entries, instruments] = await Promise.all([ds.assets.list(), ds.assetTypes.list(), ds.entries.list(), ds.instruments.list()]);
  if (entries.length === 0) return 0;
  const first = entries.map((e) => e.entryDate).sort()[0]!;
  let y = Number(first.slice(0, 4));
  let m = Number(first.slice(5, 7));
  const endY = Number(today.slice(0, 4));
  const endM = Number(today.slice(5, 7));
  let created = 0;
  let i = 0;
  while (y < endY || (y === endY && m <= endM)) {
    const month = `${y}-${String(m).padStart(2, '0')}-01`;
    const current = y === endY && m === endM;
    if (current || !DEMO_GAP_MONTHS.includes(m)) {
      const asOf = current ? today : month;
      // Older months drift a few percent around today's demo prices.
      const factor = current ? 1 : 1 + 0.045 * Math.sin(i * 1.3) - 0.004 * ((dayNumber(today) - dayNumber(month)) / 30);
      const prices = Object.fromEntries(Object.entries(DEMO_PRICES).map(([k, p]) => [k, { ...p, price: p.price * factor }]));
      const portfolio = computePortfolio({ assets, assetTypes, entries, instruments, market: marketFrom(prices, { GBP: DEMO_FX['GBP/EUR']! }), asOf });
      await ds.snapshots.create({ snapshotMonth: month, payload: toSnapshotPayload(portfolio) });
      created++;
    }
    i++;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return created;
}
