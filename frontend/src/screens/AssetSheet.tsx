import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { useDataSource } from '../data/DataSourceContext';
import type { Asset, AssetType } from '../data/types';
import { ASSET_TYPE_DESCRIPTIONS } from '../domain/assetTypeDefinitions';
import { assetFieldDefault, CURRENCIES, validateAssetFields, type FormErrors, type FormValues } from '../domain/forms';
import { parseRules, type AssetTypeRules } from '../domain/rules';
import { Button, Input, Select, Switch } from '../ui/components';
import { Overlay } from '../ui/Overlay';
import { useToast } from '../ui/Toast';
import { typeIcon, useSurface } from './shared';

const NEW = '__new__';

/** Add asset (type cards, then fields generated from the rules) or edit an existing one. */
export function AssetSheet({ open, onClose, asset }: { open: boolean; onClose: () => void; asset?: Asset }) {
  const { data, reload, typeOf } = usePortfolio();
  const ds = useDataSource();
  const toast = useToast();
  const navigate = useNavigate();
  const { base } = useSurface();
  const [type, setType] = useState<AssetType | null>(null);
  const [values, setValues] = useState<FormValues>({});
  const [accountId, setAccountId] = useState('');
  const [instrumentId, setInstrumentId] = useState('');
  const [ins, setIns] = useState<FormValues>({ currency: 'EUR' });
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);

  // Only when the sheet opens: typeOf changes when prices arrive, and that must not clear what is typed.
  const typeOfRef = useRef(typeOf);
  typeOfRef.current = typeOf;
  useEffect(() => {
    if (!open) return;
    const t = asset ? typeOfRef.current(asset) : null;
    setType(t);
    setValues(asset ? Object.fromEntries(Object.entries(asset.payload).map(([k, v]) => [k, v == null ? '' : String(v)])) : {});
    setAccountId(asset?.accountId ?? '');
    setInstrumentId(asset?.instrumentId ?? '');
    setIns({ currency: 'EUR' });
    setErrors({});
  }, [open, asset]);

  let rules: AssetTypeRules | null = null;
  try {
    rules = type ? parseRules(type.rules, type.code) : null;
  } catch {
    rules = null;
  }

  const choose = (t: AssetType) => {
    setType(t);
    const r = parseRules(t.rules, t.code);
    setValues(Object.fromEntries(r.assetFields.map((f) => [f.key, assetFieldDefault(f)])));
  };

  const save = async () => {
    if (!type || !rules || !data) return;
    const res = validateAssetFields(rules, values);
    const errs: FormErrors = res.ok ? {} : { ...res.errors };
    if (rules.needsInstrument && !instrumentId) errs.instrument = 'Choose an instrument';
    if (rules.needsInstrument && instrumentId === NEW) {
      for (const k of ['symbol', 'apiSymbol', 'name']) if (!ins[k]?.trim()) errs[`ins.${k}`] = 'Required';
    }
    if (!res.ok || Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    setSaving(true);
    try {
      let insId: string | null = rules.needsInstrument ? instrumentId : null;
      if (insId === NEW) {
        const created = await ds.instruments.create({
          symbol: ins.symbol!.trim().toUpperCase(),
          exchange: ins.exchange?.trim() || null,
          apiSymbol: ins.apiSymbol!.trim().toUpperCase(),
          isin: ins.isin?.trim() || null,
          name: ins.name!.trim(),
          currency: ins.currency ?? 'EUR',
          priceSource: rules.priceSource ?? 'manual',
        });
        insId = created.id;
      }
      const value = {
        assetTypeId: type.id,
        accountId: accountId || null,
        instrumentId: insId,
        isArchived: asset?.isArchived ?? false,
        sortOrder: asset?.sortOrder ?? Math.max(0, ...data.assets.map((a) => a.sortOrder)) + 1,
        payload: res.payload,
      };
      const saved = asset ? await ds.assets.update(asset.id, value) : await ds.assets.create(value);
      await reload();
      toast.show({ message: asset ? 'Asset updated' : 'Asset added', tone: 'success' });
      onClose();
      if (!asset) navigate(`${base}/assets/${saved.id}`);
    } catch (e) {
      toast.show({ message: e instanceof Error ? e.message : 'Could not save', tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const set = (k: string, v: string) => setValues((p) => ({ ...p, [k]: v }));

  return (
    <Overlay
      open={open}
      onClose={onClose}
      title={asset ? 'Edit asset' : type ? `New ${type.name.toLowerCase()}` : 'Add asset'}
      footer={
        type ? (
          <>
            {!asset && (
              <Button variant="ghost" onClick={() => setType(null)}>
                Back
              </Button>
            )}
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={() => void save()}>
              Save
            </Button>
          </>
        ) : undefined
      }
    >
      {!type ? (
        <div className="type-cards" role="list">
          {[...(data?.assetTypes ?? [])]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((t) => {
              const Icon = typeIcon(t.code);
              return (
                <button key={t.id} type="button" role="listitem" className="type-card" onClick={() => choose(t)}>
                  <Icon size={24} strokeWidth={1.75} aria-hidden="true" />
                  <span className="type-card__name">{t.name}</span>
                  <span className="type-card__desc">{ASSET_TYPE_DESCRIPTIONS[t.code] ?? ''}</span>
                </button>
              );
            })}
        </div>
      ) : !rules ? (
        <p className="field__error">This asset type's rules are invalid.</p>
      ) : (
        <div className="form-grid">
          {rules.assetFields.map((f) =>
            f.type === 'boolean' ? (
              <Switch key={f.key} checked={values[f.key] === 'true'} onChange={(on) => set(f.key, String(on))} label={f.label} />
            ) : (
              <Input
                key={f.key}
                className={f.type === 'text' ? 'form-grid__wide' : undefined}
                label={f.label + (f.required ? '' : ' (optional)')}
                hint={f.help}
                error={errors[f.key]}
                value={values[f.key] ?? ''}
                numeric={f.type !== 'text'}
                prefix={f.type === 'percent' ? '%' : f.type === 'grams' ? 'g' : undefined}
                inputMode={f.type === 'text' ? undefined : 'decimal'}
                autoFocus={f.key === 'name'}
                onChange={(e) => set(f.key, e.target.value)}
              />
            ),
          )}
          <Select label="Account (optional)" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">—</option>
            {data!.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
          {rules.needsInstrument && (
            <Select label="Instrument" value={instrumentId} error={errors.instrument} onChange={(e) => setInstrumentId(e.target.value)}>
              <option value="">Choose…</option>
              {data!.instruments.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.apiSymbol} · {i.name}
                </option>
              ))}
              <option value={NEW}>New instrument…</option>
            </Select>
          )}
          {rules.needsInstrument && instrumentId === NEW && (
            <fieldset className="form-grid form-grid__wide sub-form">
              <legend className="label">New instrument</legend>
              <Input label="Ticker" value={ins.symbol ?? ''} error={errors['ins.symbol']} onChange={(e) => setIns({ ...ins, symbol: e.target.value })} />
              <Input label="Exchange (optional)" value={ins.exchange ?? ''} onChange={(e) => setIns({ ...ins, exchange: e.target.value })} />
              <Input label="API symbol" hint="e.g. ABCD.XETRA" value={ins.apiSymbol ?? ''} error={errors['ins.apiSymbol']} onChange={(e) => setIns({ ...ins, apiSymbol: e.target.value })} />
              <Select label="Quote currency" value={ins.currency ?? 'EUR'} onChange={(e) => setIns({ ...ins, currency: e.target.value })}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
              <Input className="form-grid__wide" label="Name" value={ins.name ?? ''} error={errors['ins.name']} onChange={(e) => setIns({ ...ins, name: e.target.value })} />
            </fieldset>
          )}
        </div>
      )}
    </Overlay>
  );
}
