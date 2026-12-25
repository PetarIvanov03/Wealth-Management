import { ChartLine } from 'lucide-react';
import { useState } from 'react';
import { usePortfolio } from '../app/PortfolioContext';
import type { Category } from '../data/types';
import { LineChart } from '../ui/charts';
import { Card, CATEGORY_LABELS, EmptyState, SegmentedControl, Table } from '../ui/components';
import { formatMoney, formatMonth } from '../ui/format';
import { useMoney } from '../ui/preferences';
import { monthRange } from './Overview';

type Range = '6m' | '1y' | 'all';
const CAT_COLORS: Record<Exclude<Category, 'liability'>, string> = { investment: 'var(--cat-investment)', cash: 'var(--cat-cash)', other: 'var(--cat-other)' };

export function History() {
  const { data } = usePortfolio();
  const money = useMoney();
  const [range, setRange] = useState<Range>('1y');
  const [byCategory, setByCategory] = useState(false);
  if (!data) return null;
  const snaps = data.snapshots;
  if (snaps.length === 0) {
    return (
      <div className="page">
        <h1 className="page-title">History</h1>
        <Card>
          <EmptyState icon={ChartLine} title="No snapshots yet">
            A snapshot of your net worth is saved on the first unlock of every month when all prices are there.
          </EmptyState>
        </Card>
      </div>
    );
  }
  const last = snaps.at(-1)!.snapshotMonth;
  const allMonths = monthRange(snaps[0]!.snapshotMonth, last);
  const keep = range === '6m' ? 6 : range === '1y' ? 12 : allMonths.length;
  const months = allMonths.slice(-keep);
  const byMonth = new Map(snaps.map((s) => [s.snapshotMonth, s.payload]));

  const series = byCategory
    ? (Object.keys(CAT_COLORS) as (keyof typeof CAT_COLORS)[]).map((c) => ({
        key: c,
        label: CATEGORY_LABELS[c],
        color: CAT_COLORS[c],
        values: months.map((m) => byMonth.get(m)?.byCategory[c] ?? (byMonth.has(m) ? 0 : null)),
      }))
    : [{ key: 'nw', label: 'Net worth', color: 'var(--accent)', values: months.map((m) => byMonth.get(m)?.netWorth ?? null) }];

  const tableRows = [...months].reverse().map((m, i, arr) => {
    const p = byMonth.get(m);
    const prevMonth = arr.slice(i + 1).find((x) => byMonth.has(x));
    const prev = prevMonth ? byMonth.get(prevMonth) : undefined;
    return { m, p, change: p && prev ? p.netWorth - prev.netWorth : null };
  });

  return (
    <div className="page history">
      <header className="page-head">
        <h1 className="page-title">History</h1>
        <div className="row">
          <SegmentedControl size="sm" label="Show" value={byCategory ? 'cat' : 'nw'} onChange={(v) => setByCategory(v === 'cat')} options={[{ value: 'nw', label: 'Net worth' }, { value: 'cat', label: 'By category' }]} />
          <SegmentedControl size="sm" label="Range" value={range} onChange={setRange} options={[{ value: '6m', label: '6M' }, { value: '1y', label: '1Y' }, { value: 'all', label: 'All' }]} />
        </div>
      </header>
      <Card>
        <LineChart
          key={`${range}-${byCategory}`}
          height={280}
          labels={months}
          series={series}
          stacked={byCategory}
          ariaLabel={`Net worth by month, ${formatMonth(months[0]!)} to ${formatMonth(months.at(-1)!)}. The table below lists the values.`}
          formatLabel={(m) => formatMonth(m).replace(/ \d{2}(\d{2})$/, " '$1")}
          formatValue={(n) => formatMoney(n)}
        />
        {byCategory && (
          <div className="legend">
            {series.map((s) => (
              <span key={s.key}>
                <span className="dot" style={{ background: s.color }} /> {s.label}
              </span>
            ))}
          </div>
        )}
      </Card>
      <Card title="Snapshots">
        <Table
          caption="Monthly snapshots"
          rowKey={(r) => r.m}
          rows={tableRows}
          columns={[
            { key: 'm', header: 'Month', render: (r) => formatMonth(r.m) },
            { key: 'nw', header: 'Net worth', align: 'right', render: (r) => (r.p ? money(r.p.netWorth) : <span className="muted">No snapshot</span>) },
            { key: 'inv', header: 'Investments', align: 'right', desktopOnly: true, render: (r) => (r.p ? money(r.p.investments) : '') },
            { key: 'cash', header: 'Cash', align: 'right', desktopOnly: true, render: (r) => (r.p ? money(r.p.cash) : '') },
            { key: 'other', header: 'Other', align: 'right', desktopOnly: true, render: (r) => (r.p ? money(r.p.other) : '') },
            { key: 'liab', header: 'Liabilities', align: 'right', desktopOnly: true, render: (r) => (r.p ? money(-r.p.liabilities) : '') },
            {
              key: 'chg',
              header: 'Change',
              align: 'right',
              render: (r) => (r.change == null ? '' : <span className={r.change >= 0 ? 'positive' : 'negative'}>{money(r.change, 'EUR', { sign: true })}</span>),
            },
          ]}
        />
      </Card>
    </div>
  );
}
