import { Archive, ArchiveRestore, ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import type { Entry } from '../data/types';
import { rateKindSuffix } from '../domain/forms';
import { sortEntries, type AssetValuation } from '../domain/valuation';
import type { AssetTypeRules, ResultKey } from '../domain/rules';
import { Money } from '../ui/AnimatedNumber';
import { LineChart } from '../ui/charts';
import { Button, Callout, Card, Chip, EmptyState, PriceChip, StatTile, Switch } from '../ui/components';
import { formatDateLong, formatMoney, formatMonth, formatPercent, formatQuantity } from '../ui/format';
import { ConfirmDialog } from '../ui/Overlay';
import { useMoney } from '../ui/preferences';
import { useToast } from '../ui/Toast';
import { describeEntry, entrySummary, EntryTypeChip, priceInfo, typeIcon, useSurface } from './shared';

const RESULT_LABELS: Record<ResultKey, string> = { invested: 'Invested', sold: 'Sold / received', currentValue: 'Current value', result: 'Result' };

export function AssetDetail() {
  const { id } = useParams();
  const { data, portfolio, byId, rulesOf, typeOf, reload } = usePortfolio();
  const surface = useSurface();
  const ds = useDataSource();
  const toast = useToast();
  const money = useMoney();
  const [toDelete, setToDelete] = useState<Entry | null>(null);
  if (!data || !portfolio) return null;
  const asset = id ? byId.asset(id) : undefined;
  const v = asset ? portfolio.assets.get(asset.id) : undefined;
  const rules = asset ? rulesOf(asset) : null;
  if (!asset || !v || !rules) {
    return (
      <Card>
        <EmptyState icon={ChevronLeft} title="Asset not found" action={<Link to={`${surface.base}/assets`}>Back to assets</Link>} />
      </Card>
    );
  }
  const type = typeOf(asset);
  const Icon = typeIcon(type?.code);
  const ins = byId.instrument(asset.instrumentId);
  const entries = sortEntries(data.entries.filter((e) => e.assetId === asset.id)).reverse();
  const groups = data.groupMembers.filter((m) => m.assetId === asset.id).map((m) => data.groups.find((g) => g.id === m.groupId)).filter(Boolean);

  const toggleArchive = async () => {
    await ds.assets.update(asset.id, { ...asset, isArchived: !asset.isArchived });
    await reload();
    toast.show({ message: asset.isArchived ? 'Asset restored' : 'Asset archived', tone: 'success' });
  };
  const confirmDelete = async () => {
    if (!toDelete) return;
    const e = toDelete;
    setToDelete(null);
    await ds.entries.softDelete(e.id);
    await reload();
    toast.show({ message: 'Entry deleted', tone: 'success' });
  };

  // Group entries by month, newest first.
  const months = new Map<string, Entry[]>();
  for (const e of entries) {
    const k = `${e.entryDate.slice(0, 7)}-01`;
    months.set(k, [...(months.get(k) ?? []), e]);
  }

  return (
    <div className="page asset-detail">
      <Link to={`${surface.base}/assets`} className="back-link">
        <ChevronLeft size={18} strokeWidth={1.75} aria-hidden="true" /> Assets
      </Link>
      <section className="card detail-head">
        <div className="detail-head__title">
          <span className="asset-row__icon" aria-hidden="true">
            <Icon size={22} strokeWidth={1.75} />
          </span>
          <div>
            <h1 className="page-title">{asset.payload.name}</h1>
            <div className="row muted">
              <Chip>{type?.name}</Chip>
              {byId.account(asset.accountId)?.name}
              {asset.isArchived && <Chip>Archived</Chip>}
              {groups.map((g) => (
                <Link key={g!.id} to={`${surface.base}/groups/${g!.id}`} className="chip chip--accent">
                  {g!.name}
                </Link>
              ))}
            </div>
          </div>
        </div>
        <div className={`detail-head__value num${v.sign === -1 ? ' negative' : ''}`}>
          <Money value={v.sign === -1 ? -v.currentValue : v.currentValue} />
        </div>
        {rules.results.length > 1 && (
          <dl className="result-row">
            {rules.results.map((k) => (
              <div key={k}>
                <dt>{RESULT_LABELS[k]}</dt>
                <dd className={`num${k === 'result' ? (v.result > 0.005 ? ' positive' : v.result < -0.005 ? ' negative' : '') : ''}`}>
                  <Money value={v[k]} sign={k === 'result'} flash={false} />
                  {k === 'result' && v.resultPct != null && <span className="muted"> ({formatPercent(v.resultPct, { sign: true })})</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <div className="row">
          <Button variant="primary" icon={Plus} onClick={() => surface.openEntry({ assetId: asset.id })}>
            Add entry
          </Button>
          <Button icon={Pencil} onClick={() => surface.openAsset({ asset })}>
            Edit asset
          </Button>
          <Button variant="ghost" icon={asset.isArchived ? ArchiveRestore : Archive} onClick={() => void toggleArchive()}>
            {asset.isArchived ? 'Restore' : 'Archive'}
          </Button>
        </div>
      </section>

      {rules.notice && <Callout tone="info">{rules.notice}</Callout>}
      {v.missingPrice && (
        <Callout tone="warning" title="No price">
          There is no price for {ins?.apiSymbol ?? 'this instrument'}, so its value counts as €0.00.
        </Callout>
      )}
      {v.formulaError && <Callout tone="danger" title="Formula failed">{v.formulaError}</Callout>}

      <MethodPanel v={v} rules={rules} priceChip={ins ? <PriceChip info={priceInfo(data.quotes.get(ins.apiSymbol))} /> : null} instrumentLabel={ins?.apiSymbol} />

      {rules.valuation === 'manual_valuation' && (
        <Card title="Valuation history" action={'includeInTotal' in asset.payload && <IncludeSwitch />}>
          <ValuationChart entries={entries} />
        </Card>
      )}
      {rules.valuation === 'liability' && (
        <Card title="Outstanding over time">
          <ValuationChart entries={entries} />
        </Card>
      )}

      <section className="entries" aria-labelledby="entries-title">
        <h2 id="entries-title" className="label">
          Entries
        </h2>
        {entries.length === 0 ? (
          <Card>
            <EmptyState icon={Plus} title="No entries yet" action={<Button variant="primary" onClick={() => surface.openEntry({ assetId: asset.id })}>Add entry</Button>} />
          </Card>
        ) : (
          [...months].map(([month, list]) => (
            <div key={month} className="entry-month">
              <h3 className="entry-month__title">{formatMonth(month)}</h3>
              <ul className="card entry-rows">
                {list.map((e, i) => {
                  const s = entrySummary(e, money);
                  return (
                    <li key={e.id} className="entry-row stagger" style={{ '--i': Math.min(i, 10) } as React.CSSProperties}>
                      <span className="entry-row__date num">{e.entryDate}</span>
                      <EntryTypeChip type={e.entryType} />
                      <span className="entry-row__detail">
                        {s.detail}
                        {e.payload.note && <span className="muted"> · {e.payload.note}</span>}
                      </span>
                      <span className="entry-row__amount num">{s.amount != null ? money(s.amount) : ''}</span>
                      <span className="entry-row__actions">
                        <Button compact iconOnly variant="ghost" icon={Pencil} aria-label={`Edit ${describeEntry(e, ins?.symbol ?? asset.payload.name)}`} onClick={() => surface.openEntry({ assetId: asset.id, entry: e })} />
                        <Button compact iconOnly variant="ghost" icon={Trash2} aria-label={`Delete ${describeEntry(e, ins?.symbol ?? asset.payload.name)}`} onClick={() => setToDelete(e)} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </section>

      <ConfirmDialog
        open={toDelete != null}
        title={toDelete ? `Delete this ${describeEntry(toDelete, ins?.symbol ?? asset.payload.name)}?` : ''}
        confirmLabel="Delete"
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={() => void confirmDelete()}
      >
        <p className="muted">It disappears from your list and your totals.{surface.demo ? ' In the demo this is lost on reload.' : ' The previous version stays in the audit log.'}</p>
      </ConfirmDialog>
    </div>
  );

  function IncludeSwitch() {
    return (
      <Switch
        checked={asset!.payload.includeInTotal !== false}
        onChange={async (on) => {
          await ds.assets.update(asset!.id, { ...asset!, payload: { ...asset!.payload, includeInTotal: on } });
          await reload();
        }}
        label="Include in total"
      />
    );
  }
}

function MethodPanel({ v, rules, priceChip, instrumentLabel }: { v: AssetValuation; rules: AssetTypeRules; priceChip: React.ReactNode; instrumentLabel?: string }) {
  const tiles: React.ReactNode[] = [];
  const m = (n: number, c = 'EUR') => formatMoney(n, c);
  switch (rules.valuation) {
    case 'quantity_x_price':
      tiles.push(<StatTile key="q" label="Quantity" value={v.quantity ?? 0} format={(n) => formatQuantity(n)} sensitive caption={instrumentLabel} />);
      tiles.push(
        <StatTile key="p" label="Price" value={v.unitPrice ?? 0} format={(n) => m(n, v.priceCurrency ?? 'EUR')} sensitive={false} caption={priceChip} />,
      );
      if (v.priceCurrency && v.priceCurrency !== 'EUR') {
        tiles.push(<StatTile key="fx" label={`FX ${v.priceCurrency} → EUR`} value={v.fxRate ?? 0} format={(n) => formatQuantity(n, 'fx')} sensitive={false} caption={v.unitPrice != null && v.fxRate != null ? `${m(v.unitPrice, v.priceCurrency)} = ${m(v.unitPrice * v.fxRate)}` : undefined} />);
      }
      break;
    case 'quantity_x_price_discount':
      tiles.push(<StatTile key="g" label="Total grams" value={v.totalGrams ?? 0} format={(n) => `${formatQuantity(n, 'grams')} g`} caption={`${formatQuantity(v.quantity ?? 0)} × ${formatQuantity(v.gramsPerUnit ?? 0, 'grams')} g`} />);
      tiles.push(<StatTile key="s" label="Spot price" value={v.unitPrice ?? 0} format={(n) => `${m(n, v.priceCurrency ?? 'EUR')}/g`} sensitive={false} caption={priceChip} />);
      tiles.push(<StatTile key="d" label="Buyback discount" value={v.discountPct ?? 0} format={(n) => formatPercent(n)} sensitive={false} caption="below spot" />);
      break;
    case 'fixed_amount':
      tiles.push(<StatTile key="a" label="Amount" value={v.currentValue} format={(n) => m(n)} caption={v.lastValuationDate ? `Counted ${formatDateLong(v.lastValuationDate)}` : 'From deposits and withdrawals'} />);
      break;
    case 'interest_accrual':
      tiles.push(<StatTile key="a" label="Amount now" value={v.currentValue} format={(n) => m(n)} caption="estimated" />);
      tiles.push(<StatTile key="i" label="Accrued interest" value={v.accruedInterest ?? 0} format={(n) => formatMoney(n, 'EUR', { sign: true })} tone="positive" caption="since the last sync" />);
      tiles.push(<StatTile key="r" label="Current rate" value={v.currentRatePct ?? 0} format={(n) => (v.currentRatePct == null ? formatPercent(n) : `${formatPercent(n)} ${rateKindSuffix(v.currentRateKind)}`)} sensitive={false} caption={v.currentRatePct == null ? 'No rate set' : 'a year, accrued daily'} />);
      tiles.push(<StatTile key="s" label="Last sync" value={0} format={() => (v.lastValuationDate ? formatDateLong(v.lastValuationDate) : 'Never')} sensitive={false} caption="balance from the provider" />);
      break;
    case 'manual_valuation':
    case 'liability':
      tiles.push(
        <StatTile
          key="v"
          label={rules.valuation === 'liability' ? 'Outstanding' : 'Latest estimate'}
          value={v.currentValue}
          format={(n) => m(n)}
          caption={v.lastValuationDate ? formatDateLong(v.lastValuationDate) : 'No valuation yet'}
        />,
      );
      break;
  }
  return <div className="method-panel">{tiles}</div>;
}

function ValuationChart({ entries }: { entries: Entry[] }) {
  const points = sortEntries(entries.filter((e) => e.entryType === 'valuation'));
  if (points.length === 0) return <p className="muted">No valuations yet.</p>;
  return (
    <LineChart
      height={180}
      labels={points.map((e) => e.entryDate)}
      series={[{ key: 'v', label: 'Value', color: 'var(--cat-other)', values: points.map((e) => (e.entryType === 'valuation' ? e.payload.amountEur : null)) }]}
      ariaLabel="Valuations over time"
      formatLabel={(d) => d.slice(0, 7)}
      formatValue={(n) => formatMoney(n)}
    />
  );
}
