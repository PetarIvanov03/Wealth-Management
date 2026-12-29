import { useState } from 'react';
import { usePortfolio } from '../app/PortfolioContext';
import { changeSince, monthRange, netWorthHistory, type MonthPoint } from '../domain/history';
import { Card, SegmentedControl } from '../ui/components';
import { formatMonth } from '../ui/format';
import { Change, Hero } from '../ui/Hero';
import { useMoney, usePreferences } from '../ui/preferences';
import { DESKTOP_QUERY, useMediaQuery } from '../ui/useMediaQuery';
import { CATEGORY_NAMES, sinceMonth } from './shared';

type Range = '6m' | '1y' | 'all';
const KEEP: Record<Range, number> = { '6m': 6, '1y': 12, all: Infinity };
/** From the bottom of the stack up. */
const LAYERS = ['other', 'cash', 'investment'] as const;

export function History() {
  const { data, portfolio } = usePortfolio();
  const { look } = usePreferences();
  const [range, setRange] = useState<Range>('1y');
  const [show, setShow] = useState<'total' | 'category'>('total');
  if (!data || !portfolio) return null;

  const points = netWorthHistory(data.snapshots, portfolio);
  const from = Math.max(0, points.length - KEEP[range]);
  const change = (index: number) => {
    const c = changeSince(points, index);
    return c && <Change amount={c.amount}> since {sinceMonth(c.month, points[index]!.month)}</Change>;
  };
  const choices = (
    <header className="card__header card__header--choices">
      <SegmentedControl
        label="Show"
        value={show}
        onChange={setShow}
        options={[
          { value: 'total', label: 'Net worth' },
          { value: 'category', label: 'By category' },
        ]}
      />
      <SegmentedControl
        label="Range"
        value={range}
        onChange={setRange}
        options={[
          { value: '6m', label: '6M' },
          { value: '1y', label: '1Y' },
          { value: 'all', label: 'All' },
        ]}
      />
    </header>
  );
  const full = look.layout === 'full';
  return (
    <div className="page history">
      <Hero
        title="Net worth"
        value={portfolio.totals.netWorth}
        detail={change(points.length - 1)}
        detailAt={change}
        points={points.map((p) => ({ label: formatMonth(p.month), value: p.netWorth }))}
        from={from}
        stacked={show === 'category'}
        series={LAYERS.map((c) => ({ key: c, values: points.map((p) => p[c]), tone: `layer--${c}` }))}
        chartLabel={`Net worth by month, ${formatMonth(points[from]!.month)} to ${formatMonth(points.at(-1)!.month)}. The table below lists the values.`}
        grid
        showLegend={show === 'category'}
        legend={
          <div className="legend">
            {[...LAYERS].reverse().map((c) => (
              <span key={c}>
                <i className={`layer--${c}`} aria-hidden="true" />
                {CATEGORY_NAMES[c]}
              </span>
            ))}
          </div>
        }
        above={!full && choices}
      >
        {full && (
          <>
            {choices}
            <Months points={points.slice(from)} />
          </>
        )}
      </Hero>
      {!full && (
        <Card title="Months" flush>
          <Months points={points.slice(from)} />
        </Card>
      )}
    </div>
  );
}

/** The snapshots as they were saved. The months on the chart, newest first. */
function Months({ points }: { points: MonthPoint[] }) {
  const { data } = usePortfolio();
  const money = useMoney();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const saved = new Map(data!.snapshots.map((s) => [s.snapshotMonth, s.payload]));
  if (saved.size === 0) return <p className="note">A snapshot of your net worth is saved on the first unlock of every month, when all prices are there.</p>;
  const months = monthRange(points[0]!.month, points.at(-1)!.month);
  const before = [...saved.keys()].sort();
  return (
    <table className="months">
      <thead>
        <tr>
          <th scope="col">Month</th>
          {desktop && ['Investments', 'Cash', 'Other', 'Liabilities'].map((h) => <th key={h} scope="col">{h}</th>)}
          <th scope="col">Net worth</th>
          <th scope="col">Change</th>
        </tr>
      </thead>
      <tbody className="fade-in" key={points.length}>
        {months.reverse().map((m) => {
          const p = saved.get(m);
          if (!p) {
            return (
              <tr key={m}>
                <td>{formatMonth(m)}</td>
                <td colSpan={desktop ? 6 : 2} className="muted">
                  No snapshot
                </td>
              </tr>
            );
          }
          const prev = saved.get(before[before.indexOf(m) - 1] ?? '');
          const change = prev && p.netWorth - prev.netWorth;
          return (
            <tr key={m}>
              <td>{formatMonth(m)}</td>
              {desktop && [p.investments, p.cash, p.other].map((v, i) => <td key={i}>{money(v)}</td>)}
              {desktop && <td className={p.liabilities > 0 ? 'negative' : undefined}>{money(-p.liabilities)}</td>}
              <td className="months__total">{money(p.netWorth)}</td>
              <td className={change == null ? undefined : change < 0 ? 'negative' : 'positive'}>{change != null && money(change, 'EUR', { sign: true })}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
