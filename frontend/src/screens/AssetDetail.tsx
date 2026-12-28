import { ChevronLeft, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import type { Entry } from '../data/types';
import { ENTRY_TYPE_LABELS, rateKindSuffix } from '../domain/forms';
import { sortEntries } from '../domain/valuation';
import { Button, Callout, Card, EmptyState, Fold, PriceChip, Switch } from '../ui/components';
import { formatDateLong, formatPercent, formatQuantity, MASK } from '../ui/format';
import { Change, Hero } from '../ui/Hero';
import { ConfirmDialog } from '../ui/Overlay';
import { useMoney, usePreferences } from '../ui/preferences';
import { useToast } from '../ui/Toast';
import { describeEntry, entrySummary, priceInfo, useSurface } from './shared';

export function AssetDetail({ id }: { id: string }) {
  const { data, portfolio, byId, rulesOf, typeOf, reload } = usePortfolio();
  const surface = useSurface();
  const ds = useDataSource();
  const toast = useToast();
  const money = useMoney();
  const { privacy } = usePreferences();
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Entry | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (!data || !portfolio) return null;
  const asset = byId.asset(id);
  const v = portfolio.assets.get(id);
  const rules = asset ? rulesOf(asset) : null;
  if (!asset || !v || !rules) return <NotFound what="Asset" />;

  const type = typeOf(asset);
  const ins = byId.instrument(asset.instrumentId);
  const label = ins?.symbol ?? asset.payload.name;
  const entries = sortEntries(data.entries.filter((e) => e.assetId === asset.id)).reverse();
  const groups = data.groupMembers.filter((m) => m.assetId === asset.id).flatMap((m) => data.groups.find((g) => g.id === m.groupId) ?? []);
  const valuations = rules.valuation === 'manual_valuation' || rules.valuation === 'liability' ? entries.filter((e) => e.entryType === 'valuation').reverse() : [];
  const quantity = (n: number | null, kind?: 'grams' | 'fx') => (privacy ? MASK : formatQuantity(n ?? 0, kind));

  const toggleArchive = async () => {
    await ds.assets.update(asset.id, { ...asset, isArchived: !asset.isArchived });
    await reload();
    toast.show({ message: asset.isArchived ? 'Asset restored' : 'Asset archived', tone: 'success' });
  };
  const include = async (on: boolean) => {
    await ds.assets.update(asset.id, { ...asset, payload: { ...asset.payload, includeInTotal: on } });
    await reload();
  };
  const confirmDelete = async () => {
    setConfirm(false);
    if (!toDelete) return;
    await ds.entries.softDelete(toDelete.id);
    await reload();
    toast.show({ message: 'Entry deleted', tone: 'success' });
  };

  const price = v.unitPrice != null && (
    <>
      {money(v.unitPrice, v.priceCurrency ?? 'EUR')}
      {rules.valuation === 'quantity_x_price_discount' && '/g'}
    </>
  );
  const facts: ([string, React.ReactNode] | false)[] = [
    ['Type', type?.name],
    asset.accountId != null && ['Account', byId.account(asset.accountId)?.name],
    asset.isArchived && ['Archived', 'yes'],
    rules.valuation === 'quantity_x_price' && ['Quantity', quantity(v.quantity)],
    rules.valuation === 'quantity_x_price_discount' && ['Weight', `${quantity(v.quantity)} × ${formatQuantity(v.gramsPerUnit ?? 0, 'grams')} g = ${quantity(v.totalGrams, 'grams')} g`],
    ins != null && [rules.valuation === 'quantity_x_price_discount' ? 'Spot price' : 'Price', price || 'none'],
    ins != null && ['Price from', <PriceChip info={priceInfo(data.quotes.get(ins.apiSymbol))} />],
    v.priceCurrency != null && v.priceCurrency !== 'EUR' && v.fxRate != null && [`1 ${v.priceCurrency}`, `€${formatQuantity(v.fxRate, 'fx')}`],
    rules.valuation === 'quantity_x_price_discount' && ['Buyback discount', `${formatPercent(v.discountPct ?? 0)} below spot`],
    rules.valuation === 'interest_accrual' && ['Interest since last sync', money(v.accruedInterest ?? 0, 'EUR', { sign: true })],
    rules.valuation === 'interest_accrual' && ['Current rate', v.currentRatePct == null ? 'not set' : `${formatPercent(v.currentRatePct)} ${rateKindSuffix(v.currentRateKind)}`],
    rules.valuation === 'interest_accrual' && ['Last sync', v.lastValuationDate ? formatDateLong(v.lastValuationDate) : 'never'],
    rules.valuation === 'fixed_amount' && v.lastValuationDate != null && ['Counted', formatDateLong(v.lastValuationDate)],
    (rules.valuation === 'manual_valuation' || rules.valuation === 'liability') && ['Last estimate', v.lastValuationDate ? formatDateLong(v.lastValuationDate) : 'none yet'],
    rules.results.includes('invested') && ['Invested', money(v.invested)],
    rules.results.includes('sold') && ['Sold or received', money(v.sold)],
  ];

  return (
    <div className="page">
      <Hero
        small
        title={asset.payload.name}
        value={v.currentValue * v.sign}
        detail={rules.results.includes('result') && v.invested > 0 && <Change amount={v.result} percent={v.resultPct} />}
        points={valuations.map((e) => ({ label: formatDateLong(e.entryDate), value: e.entryType === 'valuation' ? e.payload.amountEur * v.sign : null }))}
        chartLabel={`Estimates of ${asset.payload.name} over time`}
      >
        {v.missingPrice && <Callout tone="warning">There is no price for {ins?.apiSymbol ?? 'this instrument'}, so its value counts as €0.00.</Callout>}
        {v.formulaError && <Callout tone="danger" title="Formula failed">{v.formulaError}</Callout>}
        <dl className="facts">
          {facts.map(
            (f) =>
              f && (
                <div key={f[0]} className="line">
                  <dt>{f[0]}</dt>
                  <dd className="num">{f[1]}</dd>
                </div>
              ),
          )}
          {groups.map((g) => (
            <div key={g.id} className="line">
              <dt>Group</dt>
              <dd>
                <Link to={`${surface.base}/groups/${g.id}`}>{g.name}</Link>
              </dd>
            </div>
          ))}
        </dl>
        {'includeInTotal' in asset.payload && <Switch row checked={asset.payload.includeInTotal !== false} onChange={(on) => void include(on)} label="Include in total" />}
        {rules.notice && <p className="note">{rules.notice}</p>}
        <div className="actions">
          <Button variant="primary" icon={Plus} onClick={() => surface.openEntry({ assetId: asset.id })}>
            Add entry
          </Button>
          <Button onClick={() => surface.openAsset({ asset })}>Edit</Button>
          <Button onClick={() => void toggleArchive()}>{asset.isArchived ? 'Restore' : 'Archive'}</Button>
        </div>
      </Hero>

      <Card title="Entries" flush>
        {entries.length === 0 && <p className="nothing">No entries yet.</p>}
        <ul className="lines">
          {entries.map((e) => {
            const s = entrySummary(e, money);
            const open = openEntry === e.id;
            return (
              <li key={e.id}>
                <button type="button" className="line line--link" aria-expanded={open} aria-controls={`entry-${e.id}`} onClick={() => setOpenEntry(open ? null : e.id)}>
                  <span className="line__main">
                    <span className="line__name">{ENTRY_TYPE_LABELS[e.entryType]}</span>
                    <span className="line__note line__note--wrap">{[formatDateLong(e.entryDate), s.detail, e.payload.note].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="line__value num">{s.amount != null && money(s.amount)}</span>
                </button>
                <Fold open={open} id={`entry-${e.id}`}>
                  <div className="entry-actions">
                    <Button aria-label={`Edit ${describeEntry(e, label)}`} onClick={() => surface.openEntry({ assetId: asset.id, entry: e })}>
                      Edit
                    </Button>
                    <Button className="negative" aria-label={`Delete ${describeEntry(e, label)}`} onClick={() => (setToDelete(e), setConfirm(true))}>
                      Delete
                    </Button>
                  </div>
                </Fold>
              </li>
            );
          })}
        </ul>
      </Card>

      <ConfirmDialog open={confirm} title={toDelete ? `Delete this ${describeEntry(toDelete, label)}?` : ''} confirmLabel="Delete" danger onCancel={() => setConfirm(false)} onConfirm={() => void confirmDelete()}>
        <p className="muted">It disappears from your list and your totals.{surface.demo ? ' In the demo this is lost on reload.' : ' The previous version stays in the audit log.'}</p>
      </ConfirmDialog>
    </div>
  );
}

export function NotFound({ what }: { what: string }) {
  const { base } = useSurface();
  return (
    <div className="page">
      <Card>
        <EmptyState icon={ChevronLeft} title={`${what} not found`} action={<Link to={`${base}/assets`}>Back to assets</Link>} />
      </Card>
    </div>
  );
}
