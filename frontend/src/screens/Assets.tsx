import { ChartPie, Inbox, Plus, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import { CATEGORIES, type Asset, type Category } from '../data/types';
import { Money } from '../ui/AnimatedNumber';
import { Button, Card, EmptyState, Fold, ResultBadge, RowContent, SegmentedControl, sourceName } from '../ui/components';
import { formatQuantity, formatTime, MASK } from '../ui/format';
import { useMoney, usePreferences } from '../ui/preferences';
import { SPLIT_QUERY, useMediaQuery, WIDE_QUERY } from '../ui/useMediaQuery';
import { AssetDetail } from './AssetDetail';
import { GroupDetail } from './GroupDetail';
import { AssetTile, CATEGORY_NAMES, typeIcon, useSurface } from './shared';

type Filter = 'all' | Category | 'archived';
interface Chosen {
  kind: 'asset' | 'group';
  id: string;
}

/**
 * The list, an asset and a group. Where there is room the chosen one is open beside the list, otherwise each is its own
 * screen; from a tablet up the list is a table. The addresses are the same.
 */
export function Assets() {
  const { id } = useParams();
  const { pathname } = useLocation();
  const { base } = useSurface();
  const { data, portfolio } = usePortfolio();
  const wide = useMediaQuery(WIDE_QUERY);
  const split = useMediaQuery(SPLIT_QUERY);
  if (!data || !portfolio) return null;

  const fromAddress: Chosen | null = id ? { kind: pathname.startsWith(`${base}/groups/`) ? 'group' : 'asset', id } : null;
  const firstAsset = CATEGORIES.flatMap((c) => sorted(data.assets).filter((a) => !a.isArchived && portfolio.assets.get(a.id)?.category === c))[0];
  const chosen = fromAddress ?? (split && firstAsset ? { kind: 'asset' as const, id: firstAsset.id } : null);
  const detail = chosen && (chosen.kind === 'group' ? <GroupDetail id={chosen.id} /> : <AssetDetail id={chosen.id} />);

  if (!split) return detail ?? <AssetList chosen={null} table={wide} />;
  return (
    <div className="split">
      <AssetList chosen={chosen} table />
      {detail && (
        <div className="split__detail fade-in" key={chosen.id}>
          {detail}
        </div>
      )}
    </div>
  );
}

const sorted = (assets: Asset[]) => [...assets].sort((a, b) => a.sortOrder - b.sortOrder);

/** The search and the filter outlive the visit to an asset, but not a lock: the key is the unlocked data source itself. */
const keptFor = new WeakMap<object, { query: string; filter: Filter }>();

function AssetList({ chosen, table }: { chosen: Chosen | null; table: boolean }) {
  const { data, portfolio, typeOf, byId, refreshing, refreshPrices } = usePortfolio();
  const surface = useSurface();
  const ds = useDataSource();
  const [query, setQuery] = useState(() => keptFor.get(ds)?.query ?? '');
  const [filter, setFilter] = useState<Filter>(() => keptFor.get(ds)?.filter ?? 'all');
  useEffect(() => {
    keptFor.set(ds, { query, filter });
  }, [ds, query, filter]);
  const p = portfolio!;

  // Names are encrypted server-side, so search and sort happen here, in the browser.
  const q = query.trim().toLowerCase();
  const matches = (name: string, accountId: string | null) => !q || name.toLowerCase().includes(q) || (byId.account(accountId)?.name.toLowerCase().includes(q) ?? false);
  const visible = sorted(data!.assets)
    .filter((a) => a.isArchived === (filter === 'archived') && matches(a.payload.name, a.accountId))
    .sort((a, b) => (typeOf(a)?.sortOrder ?? 0) - (typeOf(b)?.sortOrder ?? 0));
  const sections = CATEGORIES.filter((c) => filter === 'all' || filter === 'archived' || filter === c)
    .map((c) => {
      const assets = visible.filter((a) => p.assets.get(a.id)?.category === c);
      return { category: c, assets, sum: assets.reduce((s, a) => s + p.assets.get(a.id)!.currentValue * p.assets.get(a.id)!.sign, 0) };
    })
    .filter((s) => s.assets.length > 0);
  const groups = filter === 'all' || filter === 'investment' ? data!.groups.filter((g) => p.groups.has(g.id) && matches(g.name, g.accountId)) : [];
  const sources = [...new Set([...data!.quotes.values()].map((x) => sourceName(x.source)))];

  return (
    <Card flush className={table ? (chosen ? 'asset-panel' : 'asset-panel page') : 'page'}>
      <div className="toolbar">
        <label className="search">
          <Search size={19} strokeWidth={1.9} aria-hidden="true" />
          <input type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search assets" />
        </label>
        <Button icon={Plus} onClick={() => surface.openAsset()} aria-label="Add asset">
          {table ? 'Add asset' : 'Asset'}
        </Button>
      </div>
      <div className="tabs-row">
        <SegmentedControl
          label="Category"
          value={filter}
          onChange={setFilter}
          options={[{ value: 'all' as Filter, label: 'All' }, ...CATEGORIES.map((c) => ({ value: c as Filter, label: CATEGORY_NAMES[c] })), { value: 'archived' as Filter, label: 'Archived' }]}
        />
      </div>

      <div className={table ? 'fade-in' : 'asset-list'} key={table ? filter : 'list'}>
        {!table && data!.assets.length > 0 && (
          <Fold open={sections.length + groups.length === 0}>
            <p className="nothing">{q ? 'Nothing has this name.' : filter === 'archived' ? 'Nothing is archived.' : 'Nothing here yet.'}</p>
          </Fold>
        )}
        {sections.length + groups.length === 0 && (table || data!.assets.length === 0) ? (
          data!.assets.length === 0 ? (
            <EmptyState icon={Inbox} title="No assets yet" action={<Button variant="primary" onClick={() => surface.openAsset()}>Add your first asset</Button>}>
              Add your first asset or import your data.
            </EmptyState>
          ) : (
            <p className="nothing">{q ? 'Nothing has this name.' : filter === 'archived' ? 'Nothing is archived.' : 'Nothing here yet.'}</p>
          )
        ) : table ? (
          <AssetTable groups={groups} sections={sections} chosen={chosen} />
        ) : (
          <>
            <Fold open={groups.length > 0}>
              <h2 className="section-row">Groups</h2>
            </Fold>
            {data!.groups.filter((g) => p.groups.has(g.id)).map((g) => {
              const gv = p.groups.get(g.id)!;
              return (
                <Fold key={g.id} open={groups.includes(g)}>
                  <Link to={`${surface.base}/groups/${g.id}`} className="line line--link">
                    <RowContent
                      start={
                        <span className="tile" aria-hidden="true">
                          <ChartPie size={19} strokeWidth={1.9} />
                        </span>
                      }
                      name={g.name}
                      value={<Money value={gv.value} flash={false} />}
                      note={`${gv.members.length} assets${byId.account(g.accountId) ? ` · ${byId.account(g.accountId)!.name}` : ''}`}
                      valueNote={gv.invested > 0 && <ResultBadge value={gv.result} percent={gv.resultPct} />}
                    />
                  </Link>
                </Fold>
              );
            })}
            {CATEGORIES.map((c) => sections.find((s) => s.category === c) ?? { category: c, assets: [] as Asset[], sum: 0 }).map((s) => (
              <section key={s.category} aria-labelledby={`sec-${s.category}`}>
                <Fold open={s.assets.length > 0}>
                  <h2 id={`sec-${s.category}`} className="section-row">
                    {CATEGORY_NAMES[s.category]}
                    <span className="num">
                      <Money value={s.sum} flash={false} />
                    </span>
                  </h2>
                </Fold>
                {sorted(data!.assets)
                  .filter((a) => p.assets.get(a.id)?.category === s.category)
                  .sort((a, b) => (typeOf(a)?.sortOrder ?? 0) - (typeOf(b)?.sortOrder ?? 0))
                  .map((a) => (
                    <Fold key={a.id} open={s.assets.includes(a)}>
                      <AssetRow asset={a} />
                    </Fold>
                  ))}
              </section>
            ))}
          </>
        )}
      </div>

      <footer className="card__foot">
        <span>
          {data!.pricesFetchedAt ? `Prices from ${formatTime(data!.pricesFetchedAt)}` : 'No prices yet'}
          {sources.length > 0 && ` · ${sources.join(', ')}`}
        </span>
        <button type="button" className={`price-time${refreshing ? ' is-spinning' : ''}`} onClick={() => void refreshPrices()}>
          Refresh
          <RefreshCw size={16} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </footer>
    </Card>
  );
}

/** What is wrong with the price of an asset, in one or two words. */
function usePriceProblem(): (a: Asset) => string | null {
  const { data, portfolio, byId } = usePortfolio();
  return (a) => {
    if (portfolio!.assets.get(a.id)?.missingPrice) return 'no price';
    const quote = data!.quotes.get(byId.instrument(a.instrumentId)?.apiSymbol ?? '');
    return quote?.stale ? 'old price' : quote?.manual ? 'manual price' : null;
  };
}

function AssetRow({ asset: a }: { asset: Asset }) {
  const { portfolio, rulesOf, typeOf, byId } = usePortfolio();
  const { base } = useSurface();
  const problem = usePriceProblem()(a);
  const v = portfolio!.assets.get(a.id)!;
  const type = typeOf(a);
  return (
    <Link to={`${base}/assets/${a.id}`} className="line line--link">
      <RowContent
        start={<AssetTile code={type?.code} liability={v.category === 'liability'} />}
        name={a.payload.name}
        value={<Money value={v.currentValue * v.sign} flash={false} />}
        note={
          problem ? (
            <span className="warning">
              <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" /> {problem}
            </span>
          ) : (
            [type?.name, byId.account(a.accountId)?.name, !v.includeInTotal && 'not in total'].filter(Boolean).join(' · ')
          )
        }
        valueNote={rulesOf(a)?.results.includes('result') && v.invested > 0 && <ResultBadge value={v.result} percent={v.resultPct} />}
      />
    </Link>
  );
}

function AssetTable({ groups, sections, chosen }: { groups: { id: string; name: string; accountId: string | null }[]; sections: { category: Category; assets: Asset[]; sum: number }[]; chosen: Chosen | null }) {
  const { portfolio, rulesOf, typeOf, byId } = usePortfolio();
  const { base } = useSurface();
  const { privacy } = usePreferences();
  const money = useMoney();
  const navigate = useNavigate();
  const problemOf = usePriceProblem();
  const p = portfolio!;
  // Beside the list choosing is not a new screen; without room for that it is.
  const beside = chosen != null;
  // The name is a link and opens by itself; the rest of the row does it from here.
  const open = (e: React.MouseEvent, to: string) => (e.target as Element).closest('a') || navigate(to, { replace: beside });
  const firstId = groups[0]?.id ?? sections[0]?.assets[0]?.id;
  const tabIndex = (id: string) => ((chosen?.id ?? firstId) === id ? 0 : -1);
  // The list is one stop for Tab; inside it the arrows move the choice, or only the focus where the asset is not beside it.
  const onKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const links = [...e.currentTarget.querySelectorAll<HTMLAnchorElement>('a')];
    const i = links.indexOf(e.target as HTMLAnchorElement);
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: links.length - 1 }[e.key];
    if (i < 0 || next == null) return;
    e.preventDefault();
    links[next]?.focus();
    if (beside) links[next]?.click();
  };
  return (
    <table className="asset-table" onKeyDown={onKeyDown}>
      <thead>
        <tr>
          <th scope="col">Asset</th>
          <th scope="col" className="asset-table__account">
            Account
          </th>
          <th scope="col" className="asset-table__extra">
            Quantity
          </th>
          <th scope="col" className="asset-table__extra">
            Price
          </th>
          <th scope="col">Value</th>
          <th scope="col">Result</th>
        </tr>
      </thead>
      <tbody>
        {groups.length > 0 && (
          <tr className="asset-table__section">
            <td colSpan={6}>Groups</td>
          </tr>
        )}
        {groups.map((g) => {
          const gv = p.groups.get(g.id)!;
          const to = `${base}/groups/${g.id}`;
          return (
            <tr key={g.id} className="asset-table__row" aria-selected={beside ? chosen.id === g.id : undefined} onClick={(e) => open(e, to)}>
              <td>
                <Link to={to} replace={beside} tabIndex={tabIndex(g.id)} className="asset-table__name">
                  <ChartPie size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span>{g.name}</span>
                </Link>
              </td>
              <td className="asset-table__account">{byId.account(g.accountId)?.name}</td>
              <td className="asset-table__extra" />
              <td className="asset-table__extra" />
              <td className="asset-table__value">{money(gv.value)}</td>
              <td className={gv.result < 0 ? 'negative' : 'positive'}>{gv.invested > 0 && money(gv.result, 'EUR', { sign: true })}</td>
            </tr>
          );
        })}
      </tbody>
      {sections.map((s) => (
        <tbody key={s.category}>
          <tr className="asset-table__section">
            <td>{CATEGORY_NAMES[s.category]}</td>
            <td className="asset-table__account" />
            <td className="asset-table__extra" />
            <td className="asset-table__extra" />
            <td>{money(s.sum)}</td>
            <td />
          </tr>
          {s.assets.map((a) => {
            const v = p.assets.get(a.id)!;
            const Icon = typeIcon(typeOf(a)?.code);
            const problem = problemOf(a);
            const to = `${base}/assets/${a.id}`;
            const result = rulesOf(a)?.results.includes('result') && v.invested > 0;
            return (
              <tr key={a.id} className="asset-table__row" aria-selected={beside ? chosen.id === a.id : undefined} onClick={(e) => open(e, to)}>
                <td>
                  <Link to={to} replace={beside} tabIndex={tabIndex(a.id)} className={`asset-table__name${s.category === 'liability' ? ' asset-table__name--negative' : ''}`}>
                    <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                    <span title={a.payload.name}>{a.payload.name}</span>
                    {problem && (
                      <span className="warning" title={problem}>
                        <TriangleAlert size={15} strokeWidth={2} role="img" aria-label={problem} />
                      </span>
                    )}
                  </Link>
                </td>
                <td className="asset-table__account">{byId.account(a.accountId)?.name}</td>
                <td className="asset-table__extra">{v.quantity != null && (privacy ? MASK : formatQuantity(v.quantity))}</td>
                <td className="asset-table__extra">{v.unitPrice != null && money(v.unitPrice, v.priceCurrency ?? 'EUR')}</td>
                <td className="asset-table__value">{money(v.currentValue * v.sign)}</td>
                <td className={v.result < 0 ? 'negative' : 'positive'}>{result && money(v.result, 'EUR', { sign: true })}</td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}
