import { Inbox } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import { RATE_KINDS, type Asset, type Entry, type EntryType } from '../data/types';
import { CURRENCIES, ENTRY_TYPE_LABELS, entryFieldMeta, entryToValues, newEntryDefaults, parseNumber, RATE_KIND_LABELS, suggestTotalEur, validateEntry, type FormErrors, type FormValues } from '../domain/forms';
import { allowedEntryTypes } from '../domain/rules';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { Button, EmptyState, focusFirstError, Input, SaveButton, SAVED_MS, Select, type SaveState } from '../ui/components';
import { currencySymbol, formatDate, formatDateLong, formatMoney, formatPercent, formatQuantity } from '../ui/format';
import { Overlay } from '../ui/Overlay';
import { useToast } from '../ui/Toast';
import { useSurface } from './shared';
import { useDraft, type SheetState } from './useDraft';

/**
 * Add / edit entry (ui-design.md §4.8): the asset, the entry type (only the types
 * the asset's rules allow), then the fields generated from the rules. The draft lives only in this component: closing by mistake
 * can be taken back for a few seconds, a lock discards it.
 */
export function EntrySheet({ open, resumed, onClose, onReopen, assetId, entry }: SheetState & { onClose: () => void; onReopen: () => void; assetId?: string; entry?: Entry }) {
  const { data, rulesOf, byId, reload } = usePortfolio();
  const { openAsset } = useSurface();
  const ds = useDataSource();
  const toast = useToast();
  const draft = useDraft(onClose, onReopen);
  const [chosenAsset, setChosenAsset] = useState<string | undefined>(assetId);
  const [type, setType] = useState<EntryType | null>(entry?.entryType ?? null);
  const [date, setDate] = useState(entry?.entryDate ?? formatDate(new Date()));
  const [values, setValues] = useState<FormValues>(entry ? entryToValues(entry) : {});
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState<SaveState>('idle');

  const assets = useMemo(() => {
    const order = new Map((data?.assetTypes ?? []).map((t) => [t.id, t.sortOrder]));
    return (data?.assets ?? []).filter((a) => !a.isArchived).sort((a, b) => (order.get(a.assetTypeId) ?? 0) - (order.get(b.assetTypeId) ?? 0) || a.sortOrder - b.sortOrder);
  }, [data]);

  // A fresh draft every time the sheet opens: for the asset on the screen, or for the one that had an entry last.
  const latest = useRef({ data, assets });
  latest.current = { data, assets };
  useEffect(() => {
    if (!open || resumed) return;
    const known = new Set(latest.current.assets.map((a) => a.id));
    const last = (latest.current.data?.entries ?? []).reduce<Entry | null>((l, e) => (known.has(e.assetId) && (!l || e.entryDate >= l.entryDate) ? e : l), null);
    setChosenAsset(assetId ?? last?.assetId ?? latest.current.assets[0]?.id);
    setType(entry?.entryType ?? null);
    setDate(entry?.entryDate ?? formatDate(new Date()));
    setValues(entry ? entryToValues(entry) : {});
    setErrors({});
    setSaving('idle');
    draft.clean();
  }, [open, resumed, assetId, entry, draft]);

  const asset = chosenAsset ? byId.asset(chosenAsset) : undefined;
  const rules = asset ? rulesOf(asset) : null;
  const allowed = rules ? allowedEntryTypes(rules) : [];
  const ins = asset ? byId.instrument(asset.instrumentId) : undefined;

  // Start with the most common type.
  useEffect(() => {
    if (open && !type && allowed.length > 0) setType(allowed[0]!);
  }, [open, type, allowed]);

  // Defaults for a new entry; for a trade, the instrument's currency and today's FX rate.
  useEffect(() => {
    if (!open || entry || !type) return;
    setValues((v) => ({ ...newEntryDefaults(type), ...v }));
    if (!ins || !data) return;
    if (type === 'buy' || type === 'sell') {
      setValues((v) => ({
        priceCurrency: v.priceCurrency ?? ins.currency,
        fxRateToEur: v.fxRateToEur ?? (ins.currency === 'EUR' ? '1' : String(data.fx.get(ins.currency)?.rate ?? '')),
        ...v,
      }));
    }
    if (type === 'dividend' || type === 'interest') setValues((v) => ({ currency: v.currency ?? 'EUR', ...v }));
  }, [open, entry, type, ins, data]);

  const fields = (type && rules?.entryTypes[type]?.fields) ?? [];
  const suggestion = type === 'buy' || type === 'sell' ? suggestTotalEur(type, values) : null;

  const set = (k: string, v: string) => {
    draft.touch();
    setValues((prev) => ({ ...prev, [k]: v }));
    setErrors(({ [k]: _fixed, ...rest }) => rest);
    if (errors[k]) setErrors(({ [k]: _drop, ...rest }) => rest);
  };

  const save = async () => {
    if (!asset || !rules || !type) return;
    const v = { ...values };
    if ((type === 'dividend' || type === 'interest') && v.currency === 'EUR') v.amountOriginal = v.amountEur ?? '';
    if ((type === 'buy' || type === 'sell') && v.priceCurrency === 'EUR') v.fxRateToEur = '1';
    const result = validateEntry(rules, type, date, v);
    if (!result.ok) {
      setErrors(result.errors);
      return focusFirstError();
    }
    setSaving('saving');
    draft.clean();
    try {
      const value = { ...result.entry, assetId: asset.id };
      if (entry) await ds.entries.update(entry.id, value);
      else await ds.entries.create(value);
      await reload();
      setSaving('done');
      window.setTimeout(onClose, SAVED_MS);
    } catch (e) {
      setSaving('idle');
      draft.touch();
      toast.show({ message: e instanceof Error ? e.message : 'Could not save', tone: 'danger' });
    }
  };

  // The amount in big digits while it is typed.
  const typed = (k: string) => {
    const n = parseNumber(values[k] ?? '');
    return n == null || Number.isNaN(n) ? null : n;
  };
  const amount =
    type === 'rate_change'
      ? formatPercent(typed('annualRatePct') ?? 0)
      : type === 'split'
        ? `${formatQuantity(typed('ratio') ?? 0)}-for-1`
        : (type === 'transfer_in' || type === 'transfer_out') && rules?.entryTypes[type]?.fields.includes('quantity')
          ? `${formatQuantity(typed('quantity') ?? 0)} units`
          : formatMoney((type === 'buy' || type === 'sell' ? (typed('totalEur') ?? suggestion) : typed('amountEur')) ?? 0);

  const title = entry ? `Edit ${ENTRY_TYPE_LABELS[entry.entryType].toLowerCase()}` : 'Add entry';

  return (
    <Overlay
      open={open}
      onClose={draft.close}
      title={title}
      footer={asset && type ? <SaveButton state={saving} onClick={() => void save()} /> : undefined}
    >
      {!asset ? (
        <EmptyState
          icon={Inbox}
          title="No assets yet"
          action={
            <Button variant="primary" onClick={() => (onClose(), openAsset())}>
              Add your first asset
            </Button>
          }
        >
          An entry belongs to an asset.
        </EmptyState>
      ) : (
        <>
          {!entry && assets.length > 1 && <AssetChips assets={assets} chosen={asset.id} onChoose={(id) => (setChosenAsset(id), setType(null), setValues({}), setErrors({}))} />}
          <div className="entry-amount">
            {type && <span>{ENTRY_TYPE_LABELS[type]}</span>}
            <strong className="num">{amount}</strong>
            <span>
              {asset.payload.name} · {date === formatDate(new Date()) ? 'today' : date ? formatDateLong(date) : 'no date'}
            </span>
          </div>
          {!entry && allowed.length > 1 && (
            <div className="choices" role="radiogroup" aria-label="Entry type">
              {allowed.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => (setType(t), setErrors({}))}>
                  {ENTRY_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          )}
          {errors.entryType && <p className="field__error">{errors.entryType}</p>}
          {type && rules && (
            <div className="form-grid">
              <Input label="Date" type="date" value={date} onChange={(e) => (draft.touch(), setDate(e.target.value))} error={errors.date} required />
              {fields.map((f) => {
                const meta = entryFieldMeta(type, f, rules);
                if (f === 'fxRateToEur' && values.priceCurrency === 'EUR') return null;
                if (f === 'amountOriginal' && values.currency === 'EUR') return null;
                const common = { label: meta.label + (meta.required ? '' : ' (optional)'), hint: meta.hint, error: errors[f], value: values[f] ?? '' };
                switch (meta.kind) {
                  case 'currency':
                    return (
                      <Select key={f} {...common} onChange={(e) => set(f, e.target.value)}>
                        <option value="">Choose…</option>
                        {CURRENCIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </Select>
                    );
                  case 'rateKind':
                    return (
                      <Select key={f} {...common} onChange={(e) => set(f, e.target.value)}>
                        {RATE_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {RATE_KIND_LABELS[k]}
                          </option>
                        ))}
                      </Select>
                    );
                  case 'account':
                    return (
                      <Select key={f} {...common} onChange={(e) => set(f, e.target.value)}>
                        <option value="">—</option>
                        {data!.accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </Select>
                    );
                  case 'text':
                    return <Input key={f} {...common} className="form-grid__wide" onChange={(e) => set(f, e.target.value)} />;
                  default: {
                    const prefix =
                      meta.kind === 'moneyEur' ? '€' : meta.kind === 'money' ? currencySymbol((f === 'amountOriginal' ? values.currency : values.priceCurrency) || 'EUR').trim() : meta.kind === 'percent' ? '%' : undefined;
                    return (
                      <div key={f} className="field-wrap">
                        <Input {...common} numeric prefix={prefix} inputMode="decimal" autoComplete="off" onChange={(e) => set(f, e.target.value)} />
                        {f === 'totalEur' && suggestion != null && (
                          <div className="suggest">
                            ≈ <AnimatedNumber value={suggestion} format={(n) => formatMoney(n)} flash={false} />
                            <Button compact variant="ghost" onClick={() => set('totalEur', suggestion.toFixed(2))}>
                              Use
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  }
                }
              })}
            </div>
          )}
          {type && ins && (type === 'buy' || type === 'sell') && (
            <p className="muted form-note">
              {ins.apiSymbol} is quoted in {ins.currency}
              {ins.currency !== 'EUR' && data!.fx.get(ins.currency) ? `; today ${formatQuantity(data!.fx.get(ins.currency)!.rate, 'fx')} EUR per ${ins.currency}` : ''}.
            </p>
          )}
        </>
      )}
    </Overlay>
  );
}

/** One row of assets to choose from. It scrolls to the chosen one. */
function AssetChips({ assets, chosen, onChoose }: { assets: Asset[]; chosen: string; onChoose: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    const item = row?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (row && item) row.scrollLeft = item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2;
    // Only when the sheet opens: later the chosen one is under the finger.
  }, []);
  return (
    <div ref={ref} className="choices choices--row" role="radiogroup" aria-label="Asset">
      {assets.map((a) => (
        <button key={a.id} type="button" role="radio" aria-checked={a.id === chosen} onClick={() => onChoose(a.id)}>
          {a.payload.name}
        </button>
      ))}
    </div>
  );
}
