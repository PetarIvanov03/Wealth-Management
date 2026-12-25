import { Inbox, RefreshCw, TriangleAlert, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import type { Category } from '../data/types';
import { AnimatedNumber, Money, renderHeroMoney } from '../ui/AnimatedNumber';
import { BarList, LineChart, StackedBar, type BarListRow } from '../ui/charts';
import { Button, Card, CATEGORY_LABELS, Chip, EmptyState, RangeBar, ResultBadge, SegmentedControl, Skeleton, sourceName, StatTile, Switch } from '../ui/components';
import { formatMoney, formatMonth, formatPoints, formatTime } from '../ui/format';
import { useSurface } from './shared';

const CATS: Category[] = ['investment', 'cash', 'other', 'liability'];

export function Overview() {
  const { status, error, data, portfolio, reload } = usePortfolio();
  const surface = useSurface();
  if (status === 'loading') return <OverviewSkeleton />;
  if (status === 'error' || !data || !portfolio) {
    return (
      <Card>
        <EmptyState icon={TriangleAlert} title="Data could not load" action={<Button onClick={() => void reload()}>Retry</Button>}>
          {error}
        </EmptyState>
      </Card>
    );
  }
  if (data.assets.length === 0) {
    return (
      <div className="page overview">
        <Hero />
        <Card>
          <EmptyState
            icon={Inbox}
            title="Nothing here yet"
            action={
              <div className="row">
                <Button variant="primary" onClick={() => surface.openAsset()}>
                  Add your first asset
                </Button>
                {!surface.demo && (
                  <Button icon={Upload} disabled>
                    Import JSON
                  </Button>
                )}
              </div>
            }
          >
            Add your first asset or import your data.
          </EmptyState>
        </Card>
      </div>
    );
  }
  return (
    <div className="page overview">
      <div className="ov-hero">
        <Hero />
      </div>
      <div className="ov-prices">
        <PriceStatus />
      </div>
      <ResultTiles />
      <div className="ov-alloc">
        <Allocation />
      </div>
      <div className="ov-pie">
        <Groups />
      </div>
      <div className="ov-trend">
        <Trend />
      </div>
    </div>
  );
}

function Hero() {
  const { portfolio, data, reload } = usePortfolio();
  const t = portfolio!.totals;
  const vehicles = data!.assets.filter((a) => portfolio!.assets.get(a.id)?.category === 'other' && 'includeInTotal' in a.payload);
  const ds = useDataSource();
  const vehicleIncluded = vehicles.every((v) => v.payload.includeInTotal !== false);
  const toggleVehicle = async (on: boolean) => {
    for (const v of vehicles) await ds.assets.update(v.id, { ...v, payload: { ...v.payload, includeInTotal: on } });
    await reload();
  };

  return (
    <section className="card hero" aria-labelledby="nw-label">
      <h2 id="nw-label" className="label">
        Net worth
      </h2>
      <div className="hero__value num">
        <AnimatedNumber value={t.netWorth} format={(n) => formatMoney(n)} render={(n) => renderHeroMoney(n)} live />
      </div>
      {t.invested > 0 && <ResultBadge value={t.result} percent={t.resultPct} />}
      <dl className="hero__breakdown">
        {CATS.map((c) => (
          <div key={c}>
            <dt>
              <span className={`dot dot--${c}`} aria-hidden="true" />
              {c === 'investment' ? 'Investments' : c === 'liability' ? 'Liabilities' : CATEGORY_LABELS[c]}
            </dt>
            <dd className={`num${c === 'liability' ? ' negative' : ''}`}>
              {c === 'liability' ? <Money value={-t.liabilities} flash={false} /> : <Money value={t.byCategory[c]} flash={false} />}
            </dd>
            {c === 'other' && vehicles.length > 0 && (
              <Switch checked={vehicleIncluded} onChange={(on) => void toggleVehicle(on)} label={<span className="hero__switch">Include vehicle</span>} />
            )}
          </div>
        ))}
      </dl>
      <StackedBar
        label="Category split"
        segments={CATS.filter((c) => c !== 'liability').map((c) => ({ key: c, value: t.byCategory[c], category: c, label: CATEGORY_LABELS[c] }))}
      />
    </section>
  );
}

function PriceStatus() {
  const { data, portfolio, refreshing, refreshPrices } = usePortfolio();
  const surface = useSurface();
  const quotes = [...data!.quotes.values()];
  const live = quotes.filter((q) => !q.stale && !q.manual).length;
  const stale = quotes.filter((q) => q.stale).length;
  const manual = quotes.filter((q) => q.manual).length;
  const missing = portfolio!.missingPrices.length;
  const snapshotWaits = missing > 0 && !surface.demo && !data!.snapshots.some((s) => s.snapshotMonth === `${portfolio!.asOf.slice(0, 7)}-01`);
  const sources = [...new Set(quotes.map((q) => sourceName(q.source)))];
  const staleSymbols = new Set(quotes.filter((q) => q.stale).map((q) => q.apiSymbol));
  const firstProblem = data!.assets.find(
    (a) => portfolio!.missingPrices.includes(a.id) || (a.instrumentId != null && staleSymbols.has(data!.instruments.find((i) => i.id === a.instrumentId)?.apiSymbol ?? '')),
  );
  return (
    <Card
      title="Prices"
      action={
        <Button compact variant="ghost" icon={RefreshCw} className={refreshing ? 'is-spinning' : undefined} onClick={() => void refreshPrices()} aria-label="Refresh prices">
          Refresh
        </Button>
      }
    >
      <p className="price-status__line">
        {data!.pricesFetchedAt ? `Updated ${formatTime(data!.pricesFetchedAt)}` : 'Not fetched yet'}
        {sources.length > 0 && <span className="muted"> · {sources.join(', ')}</span>}
      </p>
      <div className="row">
        <Chip>
          <span className="dot dot--cash" aria-hidden="true" /> {live} live
        </Chip>
        {stale > 0 && <Chip tone="warning" icon={TriangleAlert}>{`${stale} stale`}</Chip>}
        {manual > 0 && <Chip>{`${manual} manual`}</Chip>}
        {missing > 0 && <Chip tone="negative">{`${missing} missing`}</Chip>}
      </div>
      {(stale > 0 || missing > 0) && (
        <p className="price-status__warn">
          {missing > 0 ? `${missing === 1 ? '1 price is' : `${missing} prices are`} missing.` : `${stale === 1 ? '1 price is' : `${stale} prices are`} stale.`}{' '}
          {snapshotWaits && `This month's snapshot waits for ${missing === 1 ? 'it' : 'them'}. `}
          {firstProblem && <Link to={`${surface.base}/assets/${firstProblem.id}`}>Show</Link>}
        </p>
      )}
    </Card>
  );
}

function ResultTiles() {
  const t = usePortfolio().portfolio!.totals;
  const tone = t.result > 0.005 ? 'positive' : t.result < -0.005 ? 'negative' : null;
  return (
    <div className="ov-tiles">
      <StatTile label="Invested" value={t.invested} format={(n) => formatMoney(n)} caption="buys and deposits, fees included" />
      <StatTile label="Sold / received" value={t.sold} format={(n) => formatMoney(n)} caption="sells, withdrawals, income" />
      <StatTile label="Current value" value={t.currentValue} format={(n) => formatMoney(n)} caption="at today's prices" />
      <StatTile label="Result" value={t.result} format={(n) => formatMoney(n, 'EUR', { sign: true })} caption="value + sold − invested" tone={tone} />
    </div>
  );
}

function Allocation() {
  const { portfolio, data } = usePortfolio();
  const [mode, setMode] = useState<'category' | 'asset'>('category');
  const p = portfolio!;
  let rows: BarListRow[];
  if (mode === 'category') {
    rows = (['investment', 'cash', 'other'] as Category[])
      .filter((c) => p.totals.byCategory[c] > 0)
      .map((c) => ({ key: c, label: CATEGORY_LABELS[c], value: p.totals.byCategory[c], category: c }));
  } else {
    const perCat = new Map<Category, number>();
    rows = data!.assets
      .map((a) => ({ a, v: p.assets.get(a.id) }))
      .filter((x) => x.v && x.v.includeInTotal && x.v.category !== 'liability' && x.v.currentValue > 0)
      .sort((x, y) => y.v!.currentValue - x.v!.currentValue)
      .map(({ a, v }) => {
        const tint = perCat.get(v!.category) ?? 0;
        perCat.set(v!.category, tint + 1);
        return { key: a.id, label: a.payload.name, value: v!.currentValue, category: v!.category, tint };
      });
  }
  return (
    <Card
      title="Allocation"
      action={
        <SegmentedControl
          size="sm"
          label="Allocation by"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'category', label: 'Category' },
            { value: 'asset', label: 'Asset' },
          ]}
        />
      }
    >
      <BarList key={mode} rows={rows} />
    </Card>
  );
}

function Groups() {
  const { portfolio, data, byId } = usePortfolio();
  const { base } = useSurface();
  const groups = data!.groups;
  if (groups.length === 0) return null;
  return (
    <>
      {groups.map((g) => {
        const gv = portfolio!.groups.get(g.id);
        if (!gv) return null;
        return (
          <Card key={g.id} title={<Link to={`${base}/groups/${g.id}`}>{g.name}</Link>} action={<span className="muted">{byId.account(g.accountId)?.name}</span>}>
            <div className="pie-head">
              <span className="pie-head__value num">
                <Money value={gv.value} />
              </span>
              <ResultBadge value={gv.result} percent={gv.resultPct} size="sm" />
            </div>
            <ul className="pie-members">
              {gv.members.map((m) => {
                const a = byId.asset(m.assetId);
                const off = m.deviationPp != null && Math.abs(m.deviationPp) > 5;
                return (
                  <li key={m.memberId}>
                    <div className="pie-members__head">
                      <span>{a?.payload.name}</span>
                      <span className="num muted">
                        {m.weightPct.toFixed(2)}%{m.targetPct != null && ` / ${m.targetPct.toFixed(2)}%`}
                      </span>
                      {m.deviationPp != null && <span className={`num${off ? (m.deviationPp > 0 ? ' positive' : ' negative') : ' muted'}`}>{formatPoints(m.deviationPp)}</span>}
                    </div>
                    <RangeBar value={m.weightPct} target={m.targetPct} />
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </>
  );
}

function Trend() {
  const { data } = usePortfolio();
  const { base } = useSurface();
  const snaps = data!.snapshots.slice(-12);
  if (snaps.length < 2) return null;
  const labels = monthRange(snaps[0]!.snapshotMonth, snaps.at(-1)!.snapshotMonth);
  const byMonth = new Map(snaps.map((s) => [s.snapshotMonth, s.payload.netWorth]));
  return (
    <Card title="Net worth trend" action={<Link to={`${base}/history`}>History</Link>}>
      <LineChart
        compact
        height={96}
        labels={labels}
        series={[{ key: 'nw', label: 'Net worth', color: 'var(--accent)', values: labels.map((m) => byMonth.get(m) ?? null) }]}
        ariaLabel={`Net worth over the last ${labels.length} months`}
        formatLabel={formatMonth}
        formatValue={(n) => formatMoney(n)}
      />
    </Card>
  );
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

function OverviewSkeleton() {
  return (
    <div className="page overview" aria-busy="true">
      <div className="ov-hero card">
        <Skeleton height={12} width={90} />
        <div style={{ height: 16 }} />
        <Skeleton height={56} width="60%" />
        <div style={{ height: 16 }} />
        <Skeleton height={28} width={180} radius={999} />
      </div>
      <div className="ov-prices card">
        <Skeleton height={12} width={60} />
        <div style={{ height: 16 }} />
        <Skeleton height={16} width="70%" />
      </div>
      <div className="ov-tiles">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card">
            <Skeleton height={12} width={80} />
            <div style={{ height: 12 }} />
            <Skeleton height={26} width="70%" />
          </div>
        ))}
      </div>
    </div>
  );
}
