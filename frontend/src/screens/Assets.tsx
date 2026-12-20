import { ChartPie, Inbox, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { CATEGORIES, type Category } from '../data/types';
import { Money } from '../ui/AnimatedNumber';
import { Button, Card, CategoryDot, CATEGORY_LABELS, EmptyState, PriceChip, ResultBadge, SegmentedControl, Switch } from '../ui/components';
import { useMoney } from '../ui/preferences';
import { priceInfo, typeIcon, useSurface } from './shared';

type Filter = 'all' | Category;

export function Assets() {
  const { data, portfolio, rulesOf, typeOf, byId } = usePortfolio();
  const surface = useSurface();
  const navigate = useNavigate();
  const money = useMoney();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [showArchived, setShowArchived] = useState(false);
  if (!data || !portfolio) return null;

  // Names are encrypted server-side, so search and sort happen here, in the browser.
  const q = query.trim().toLowerCase();
  const visible = data.assets
    .filter((a) => showArchived || !a.isArchived)
    .filter((a) => !q || a.payload.name.toLowerCase().includes(q) || (byId.account(a.accountId)?.name.toLowerCase().includes(q) ?? false))
    .sort((a, b) => (typeOf(a)?.sortOrder ?? 0) - (typeOf(b)?.sortOrder ?? 0) || a.sortOrder - b.sortOrder);

  const sections = CATEGORIES.filter((c) => filter === 'all' || filter === c)
    .map((c) => ({ category: c, assets: visible.filter((a) => portfolio.assets.get(a.id)?.category === c) }))
    .filter((s) => s.assets.length > 0);

  return (
    <div className="page assets">
      <header className="page-head">
        <h1 className="page-title">Assets</h1>
        <Button variant="primary" icon={Plus} onClick={() => surface.openAsset()}>
          Add asset
        </Button>
      </header>
      <div className="toolbar">
        <label className="input search">
          <Search size={18} strokeWidth={1.75} aria-hidden="true" />
          <input type="search" placeholder="Search assets" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search assets" />
        </label>
        <SegmentedControl
          size="sm"
          label="Category"
          value={filter}
          onChange={setFilter}
          options={[{ value: 'all' as Filter, label: 'All' }, ...CATEGORIES.map((c) => ({ value: c as Filter, label: CATEGORY_LABELS[c] }))]}
        />
        <Switch checked={showArchived} onChange={setShowArchived} label="Show archived" />
      </div>

      {data.groups.length > 0 && filter === 'all' && !q && (
        <div className="group-links">
          {data.groups.map((g) => {
            const gv = portfolio.groups.get(g.id);
            return (
              <Link key={g.id} to={`${surface.base}/groups/${g.id}`} className="card group-link">
                <ChartPie size={20} strokeWidth={1.75} aria-hidden="true" />
                <span className="group-link__name">{g.name}</span>
                <span className="num">{gv ? money(gv.value) : ''}</span>
              </Link>
            );
          })}
        </div>
      )}

      {sections.length === 0 ? (
        <Card>
          <EmptyState icon={Inbox} title={data.assets.length ? 'No matching assets' : 'No assets yet'} action={!data.assets.length && <Button variant="primary" onClick={() => surface.openAsset()}>Add your first asset</Button>}>
            {data.assets.length ? 'Try another search or filter.' : 'Add your first asset or import your data.'}
          </EmptyState>
        </Card>
      ) : (
        sections.map((s) => {
          const subtotal = s.assets.reduce((sum, a) => sum + (portfolio.assets.get(a.id)?.currentValue ?? 0), 0);
          return (
            <section key={s.category} className="asset-section" aria-labelledby={`sec-${s.category}`}>
              <h2 id={`sec-${s.category}`} className="asset-section__head">
                <CategoryDot category={s.category} />
                <span>{CATEGORY_LABELS[s.category]}</span>
                <span className={`num${s.category === 'liability' ? ' negative' : ''}`}>{money(s.category === 'liability' ? -subtotal : subtotal)}</span>
              </h2>
              <ul className="card asset-rows">
                {s.assets.map((a, i) => {
                  const v = portfolio.assets.get(a.id)!;
                  const rules = rulesOf(a);
                  const type = typeOf(a);
                  const Icon = typeIcon(type?.code);
                  const ins = byId.instrument(a.instrumentId);
                  return (
                    <li key={a.id} className="stagger" style={{ '--i': Math.min(i, 10) } as React.CSSProperties}>
                      <button type="button" className="asset-row" onClick={() => navigate(`${surface.base}/assets/${a.id}`)}>
                        <span className="asset-row__icon" aria-hidden="true">
                          <Icon size={20} strokeWidth={1.75} />
                        </span>
                        <span className="asset-row__main">
                          <span className="asset-row__name">
                            {a.payload.name}
                            {a.isArchived && <span className="chip">Archived</span>}
                          </span>
                          <span className="asset-row__meta">
                            {type?.name}
                            {byId.account(a.accountId) && ` · ${byId.account(a.accountId)!.name}`}
                            {v.includeInTotal ? '' : ' · not in total'}
                          </span>
                        </span>
                        <span className="asset-row__value num">
                          <Money value={v.currentValue * v.sign} flash={false} />
                          {rules?.results.includes('result') && v.invested > 0 && <ResultBadge value={v.result} percent={v.resultPct} size="sm" animate={false} />}
                        </span>
                        {ins && (
                          <span className="asset-row__price">
                            <PriceChip info={priceInfo(data.quotes.get(ins.apiSymbol))} />
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
