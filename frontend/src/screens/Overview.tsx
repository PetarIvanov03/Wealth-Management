import { Inbox, RefreshCw, TriangleAlert, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import type { Category } from '../data/types';
import { changeSince, netWorthHistory } from '../domain/history';
import { Money } from '../ui/AnimatedNumber';
import { StackedBar } from '../ui/charts';
import { Button, Card, EmptyState, RangeBar, ResultBadge, SegmentedControl, Skeleton, Switch } from '../ui/components';
import { formatMonth, formatPercent, formatTime } from '../ui/format';
import { Change, Hero } from '../ui/Hero';
import { DESKTOP_QUERY, useMediaQuery } from '../ui/useMediaQuery';
import { CATEGORY_NAMES, sinceMonth, useSurface } from './shared';

const POSITIVE: Exclude<Category, 'liability'>[] = ['investment', 'cash', 'other'];

export function Overview() {
  const { status, error, data, portfolio, reload } = usePortfolio();
  const surface = useSurface();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  if (status === 'loading') return <OverviewSkeleton />;
  if (status === 'error' || !data || !portfolio) {
    return (
      <div className="page">
        <Card>
          <EmptyState icon={TriangleAlert} title="Data could not load" action={<Button onClick={() => void reload()}>Retry</Button>}>
            {error}
          </EmptyState>
        </Card>
      </div>
    );
  }
  if (data.assets.length === 0) {
    return (
      <div className="page">
        <Hero title="Net worth" value={0}>
          <EmptyState
            icon={Inbox}
            title="Nothing here yet"
            action={
              <div className="row row--center">
                <Button variant="primary" onClick={() => surface.openAsset()}>
                  Add your first asset
                </Button>
                {!surface.demo && (
                  <Link to="/import" className="btn btn--secondary">
                    <Upload size={18} strokeWidth={1.9} aria-hidden="true" /> Import
                  </Link>
                )}
              </div>
            }
          >
            Add your first asset or import your data.
          </EmptyState>
        </Hero>
      </div>
    );
  }
  return (
    <div className="page overview">
      {desktop ? (
        <>
          <NetWorth />
          <Card flush className="overview__made">
            <MadeOf />
          </Card>
          <Groups />
          <Result />
        </>
      ) : (
        <>
          <NetWorth>
            <MadeOf />
          </NetWorth>
          <Result />
          <Groups />
        </>
      )}
    </div>
  );
}

function NetWorth({ children }: { children?: React.ReactNode }) {
  const { data, portfolio } = usePortfolio();
  const points = netWorthHistory(data!.snapshots, portfolio!, 12);
  const change = (index: number) => {
    const c = changeSince(points, index);
    return c && <Change amount={c.amount}> since {sinceMonth(c.month, points[index]!.month)}</Change>;
  };
  return (
    <Hero
      title="Net worth"
      action={<PriceTime />}
      value={portfolio!.totals.netWorth}
      detail={change(points.length - 1)}
      detailAt={change}
      points={points.map((p) => ({ label: formatMonth(p.month), value: p.netWorth }))}
      chartLabel={`Net worth over the last ${points.length} months`}
    >
      {children}
    </Hero>
  );
}

/** The time of the prices, and a tap to ask for new ones. */
function PriceTime() {
  const { data, refreshing, refreshPrices } = usePortfolio();
  const time = data!.pricesFetchedAt ? formatTime(data!.pricesFetchedAt) : '';
  return (
    <button type="button" className={`price-time${refreshing ? ' is-spinning' : ''}`} onClick={() => void refreshPrices()} aria-label={`Prices from ${time}, refresh`}>
      {time}
      <RefreshCw size={16} strokeWidth={1.9} aria-hidden="true" />
    </button>
  );
}

/** Only when something is wrong with a price. */
function PriceNotice() {
  const { data, portfolio } = usePortfolio();
  const surface = useSurface();
  const staleSymbols = new Set([...data!.quotes.values()].filter((q) => q.stale).map((q) => q.apiSymbol));
  const missing = portfolio!.missingPrices.length;
  const stale = staleSymbols.size;
  if (missing + stale === 0) return null;
  const snapshotWaits = missing > 0 && !surface.demo && !data!.snapshots.some((s) => s.snapshotMonth === `${portfolio!.asOf.slice(0, 7)}-01`);
  const symbolOf = (id: string | null) => data!.instruments.find((i) => i.id === id)?.apiSymbol ?? '';
  const first = data!.assets.find((a) => (missing > 0 ? portfolio!.missingPrices.includes(a.id) : staleSymbols.has(symbolOf(a.instrumentId))));
  const n = missing || stale;
  return (
    <div className="line line--notice">
      <TriangleAlert size={19} strokeWidth={1.9} aria-hidden="true" />
      <span className="line__main">
        {n === 1 ? '1 price is' : `${n} prices are`} {missing > 0 ? 'missing' : 'old'}.{snapshotWaits && ` This month's snapshot waits for ${n === 1 ? 'it' : 'them'}.`}
      </span>
      {first && (
        <Link to={`${surface.base}/assets/${first.id}`} className="text-button">
          Show
        </Link>
      )}
    </div>
  );
}

function MadeOf() {
  const { portfolio, data, reload } = usePortfolio();
  const ds = useDataSource();
  const [by, setBy] = useState<'category' | 'asset'>('category');
  const p = portfolio!;
  const t = p.totals;
  const whole = POSITIVE.reduce((s, c) => s + t.byCategory[c], 0);

  const rows =
    by === 'category'
      ? (['investment', 'cash', 'other', 'liability'] as Category[]).filter((c) => t.byCategory[c] > 0.004).map((c) => ({ key: c, name: CATEGORY_NAMES[c], category: c, value: t.byCategory[c] }))
      : data!.assets
          .map((a) => ({ a, v: p.assets.get(a.id) }))
          .filter((x) => x.v?.includeInTotal && x.v.currentValue > 0.004)
          .map(({ a, v }) => ({ key: a.id, name: a.payload.name, category: v!.category, value: v!.currentValue }))
          .sort((a, b) => Number(a.category === 'liability') - Number(b.category === 'liability') || b.value - a.value);

  const vehicles = data!.assets.filter((a) => p.assets.get(a.id)?.category === 'other' && 'includeInTotal' in a.payload);
  const toggleVehicles = async (on: boolean) => {
    for (const v of vehicles) await ds.assets.update(v.id, { ...v, payload: { ...v.payload, includeInTotal: on } });
    await reload();
  };

  return (
    <>
      <header className="card__header">
        <h2 className="card__title">Made of</h2>
        <SegmentedControl
          label="Made of, by"
          value={by}
          onChange={setBy}
          options={[
            { value: 'category', label: 'Category' },
            { value: 'asset', label: 'Asset' },
          ]}
        />
      </header>
      <PriceNotice />
      <StackedBar label="Made of" segments={POSITIVE.map((c) => ({ key: c, value: t.byCategory[c], category: c, label: CATEGORY_NAMES[c] }))} />
      <ul className="lines fade-in" key={by}>
        {rows.map((r) => (
          <li key={r.key} className="line">
            <span className={`mark fill--${r.category}`} aria-hidden="true" />
            <span className="line__main line__name--plain">{r.name}</span>
            {r.category !== 'liability' && <span className="line__share num">{formatPercent(whole > 0 ? (r.value / whole) * 100 : 0, { decimals: 1 })}</span>}
            <span className={`line__value num${r.category === 'liability' ? ' negative' : ''}`}>
              <Money value={r.category === 'liability' ? -r.value : r.value} flash={false} />
            </span>
          </li>
        ))}
      </ul>
      {vehicles.length > 0 && <Switch row checked={vehicles.every((v) => v.payload.includeInTotal !== false)} onChange={(on) => void toggleVehicles(on)} label="Include vehicle" />}
    </>
  );
}

/** The result as a sum on paper: value now + sold or received − invested. */
function Result() {
  const t = usePortfolio().portfolio!.totals;
  if (t.invested <= 0) return null;
  const rows = [
    { sign: '', name: 'Value now', note: 'at today’s prices', value: t.currentValue },
    { sign: '+', name: 'Sold or received', note: 'sells, withdrawals, income', value: t.sold },
    { sign: '−', name: 'Invested', note: 'buys and deposits, with fees', value: t.invested },
  ];
  return (
    <Card title="Result" flush className="overview__result">
      {rows.map((r) => (
        <div key={r.name} className="line">
          <span className="line__sign">{r.sign}</span>
          <span className="line__main">
            <span className="line__name--plain">{r.name}</span>
            <span className="line__note line__note--wrap">{r.note}</span>
          </span>
          <span className="line__value num">
            <Money value={r.value} flash={false} />
          </span>
        </div>
      ))}
      <div className="line line--total">
        <span className="line__sign" />
        <span className="line__main">Result</span>
        <ResultBadge value={t.result} percent={t.resultPct} />
      </div>
    </Card>
  );
}

function Groups() {
  const { portfolio, data, byId } = usePortfolio();
  const { base } = useSurface();
  return data!.groups.map((g) => {
    const gv = portfolio!.groups.get(g.id);
    if (!gv) return null;
    return (
      <Card
        key={g.id}
        flush
        className="overview__group"
        title={<Link to={`${base}/groups/${g.id}`}>{g.name}</Link>}
        action={
          <span className="card__value num">
            <Money value={gv.value} flash={false} />
          </span>
        }
      >
        {gv.members.map((m) => (
          <div key={m.memberId} className="weight">
            <div className="weight__head">
              <b>{byId.asset(m.assetId)?.payload.name}</b>
              <span className="num muted">
                {formatPercent(m.weightPct, { decimals: 1 })}
                {m.targetPct != null && ` of ${formatPercent(m.targetPct, { decimals: m.targetPct % 1 ? 1 : 0 })}`}
              </span>
            </div>
            <RangeBar value={m.weightPct} target={m.targetPct} />
          </div>
        ))}
        <div className="line">
          <span className="line__main line__name--plain">Result</span>
          <ResultBadge value={gv.result} percent={gv.resultPct} />
        </div>
      </Card>
    );
  });
}

function OverviewSkeleton() {
  return (
    <div className="page" aria-busy="true">
      <section className="card hero">
        <div className="hero__field hero__field--loading">
          <div className="hero__head">
            <Skeleton height={16} width={90} />
            <Skeleton height={44} width="62%" />
            <Skeleton height={24} width={170} />
          </div>
        </div>
        <div className="hero__rest">
          <div className="card__body">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={22} width={`${92 - i * 9}%`} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
