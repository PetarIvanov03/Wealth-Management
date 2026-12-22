import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import { RATE_KINDS, type Entry, type EntryType } from '../data/types';
import { CURRENCIES, ENTRY_TYPE_LABELS, entryFieldMeta, entryToValues, newEntryDefaults, RATE_KIND_LABELS, suggestTotalEur, validateEntry, type FormErrors, type FormValues } from '../domain/forms';
import { allowedEntryTypes } from '../domain/rules';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { Button, Input, Select } from '../ui/components';
import { currencySymbol, formatDate, formatMoney, formatQuantity } from '../ui/format';
import { Overlay } from '../ui/Overlay';
import { useToast } from '../ui/Toast';
import { ENTRY_TYPE_ICONS, typeIcon } from './shared';

/**
 * Add / edit entry (ui-design.md §4.10): pick the asset (unless given), the entry
 * type (only the types the asset's rules allow), then the fields generated from
 * the rules. The draft lives only in this component and is discarded on close.
 */
export function EntrySheet({ open, onClose, assetId, entry }: { open: boolean; onClose: () => void; assetId?: string; entry?: Entry }) {
  const { data, rulesOf, typeOf, byId, reload } = usePortfolio();
  const ds = useDataSource();
  const toast = useToast();
  const [chosenAsset, setChosenAsset] = useState<string | undefined>(assetId);
  const [type, setType] = useState<EntryType | null>(entry?.entryType ?? null);
  const [date, setDate] = useState(entry?.entryDate ?? formatDate(new Date()));
  const [values, setValues] = useState<FormValues>(entry ? entryToValues(entry) : {});
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  // A fresh draft every time the sheet opens.
  useEffect(() => {
    if (!open) return;
    setChosenAsset(assetId);
    setType(entry?.entryType ?? null);
    setDate(entry?.entryDate ?? formatDate(new Date()));
    setValues(entry ? entryToValues(entry) : {});
    setErrors({});
    setSearch('');
  }, [open, assetId, entry]);

  const asset = chosenAsset ? byId.asset(chosenAsset) : undefined;
  const rules = asset ? rulesOf(asset) : null;
  const allowed = rules ? allowedEntryTypes(rules) : [];
  const ins = asset ? byId.instrument(asset.instrumentId) : undefined;

  // Pick the only allowed type automatically.
  useEffect(() => {
    if (open && !type && allowed.length === 1) setType(allowed[0]!);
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
    setValues((prev) => ({ ...prev, [k]: v }));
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
      return;
    }
    setSaving(true);
    try {
      const value = { ...result.entry, assetId: asset.id };
      if (entry) await ds.entries.update(entry.id, value);
      else await ds.entries.create(value);
      await reload();
      toast.show({ message: entry ? 'Entry updated' : 'Entry added', tone: 'success' });
      onClose();
    } catch (e) {
      toast.show({ message: e instanceof Error ? e.message : 'Could not save', tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const assets = useMemo(
    () => (data?.assets ?? []).filter((a) => !a.isArchived && a.payload.name.toLowerCase().includes(search.trim().toLowerCase())),
    [data, search],
  );

  const title = entry ? `Edit ${ENTRY_TYPE_LABELS[entry.entryType].toLowerCase()}` : 'Add entry';

  return (
    <Overlay
      open={open}
      onClose={onClose}
      title={title}
      footer={
        asset && type ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={() => void save()}>
              Save
            </Button>
          </>
        ) : undefined
      }
    >
      {!asset ? (
        <>
          <label className="input search">
            <Search size={18} strokeWidth={1.75} aria-hidden="true" />
            <input type="search" placeholder="Search assets" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search assets" autoFocus />
          </label>
          <ul className="pick-list" aria-label="Choose an asset">
            {assets.map((a) => {
              const Icon = typeIcon(typeOf(a)?.code);
              return (
                <li key={a.id}>
                  <button type="button" className="pick-item" onClick={() => setChosenAsset(a.id)}>
                    <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                    <span>{a.payload.name}</span>
                    <span className="muted">{typeOf(a)?.name}</span>
                  </button>
                </li>
              );
            })}
            {assets.length === 0 && <li className="muted">No matching assets.</li>}
          </ul>
        </>
      ) : (
        <>
          <div className="sheet-asset">
            <span className="muted">Asset</span>
            <strong>{asset.payload.name}</strong>
            {!assetId && !entry && (
              <Button compact variant="ghost" onClick={() => (setChosenAsset(undefined), setType(null), setValues({}))}>
                Change
              </Button>
            )}
          </div>
          {!entry && allowed.length > 1 && (
            <div className="type-grid" role="radiogroup" aria-label="Entry type">
              {allowed.map((t) => {
                const Icon = ENTRY_TYPE_ICONS[t];
                return (
                  <button key={t} type="button" role="radio" aria-checked={type === t} className={`type-pill${type === t ? ' type-pill--active' : ''}`} onClick={() => (setType(t), setErrors({}))}>
                    <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                    {ENTRY_TYPE_LABELS[t]}
                  </button>
                );
              })}
            </div>
          )}
          {errors.entryType && <p className="field__error">{errors.entryType}</p>}
          {type && rules && (
            <div className="form-grid">
              <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} error={errors.date} required />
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
