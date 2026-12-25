import { RATE_KINDS, type AssetPayload, type Entry, type EntryPayloadMap, type EntryType, type IsoDate, type RateKind } from '../data/types';
import type { AssetField, AssetTypeRules } from './rules';

// Forms are generated from the rules (assetFields, entryTypes) and validated
// here, in the browser: the database only ever sees ciphertext.

export type EntryFieldKind = 'quantity' | 'money' | 'moneyEur' | 'currency' | 'fx' | 'percent' | 'ratio' | 'rateKind' | 'account' | 'text';

export interface EntryFieldMeta {
  label: string;
  kind: EntryFieldKind;
  required: boolean;
  /** Smallest allowed value; `exclusive` means it must be greater. */
  min?: number;
  exclusive?: boolean;
  hint?: string;
}

export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  buy: 'Buy',
  sell: 'Sell',
  deposit: 'Deposit',
  withdraw: 'Withdraw',
  valuation: 'Valuation',
  rate_change: 'Rate change',
  dividend: 'Dividend',
  interest: 'Interest',
  fee: 'Fee',
  split: 'Split',
  transfer_in: 'Transfer in',
  transfer_out: 'Transfer out',
};

export const RATE_KIND_LABELS: Record<RateKind, string> = { apy: 'APY', nominal: 'Nominal' };

/** `2.50% APY`, `2.47% nominal`. A missing kind means nominal. */
export const rateKindSuffix = (kind: RateKind | null | undefined): string => (kind === 'apy' ? 'APY' : 'nominal');

export const CURRENCIES = ['EUR', 'GBP'] as const;

const FIELD_META: Record<string, EntryFieldMeta> = {
  quantity: { label: 'Quantity', kind: 'quantity', required: true, min: 0, exclusive: true },
  unitPrice: { label: 'Unit price', kind: 'money', required: true, min: 0 },
  priceCurrency: { label: 'Price currency', kind: 'currency', required: true },
  fxRateToEur: { label: 'FX rate to EUR', kind: 'fx', required: true, min: 0, exclusive: true, hint: 'EUR for 1 unit of the price currency' },
  totalEur: { label: 'Total (EUR)', kind: 'moneyEur', required: true, min: 0 },
  feesEur: { label: 'Fees (EUR)', kind: 'moneyEur', required: false, min: 0 },
  amountEur: { label: 'Amount (EUR)', kind: 'moneyEur', required: true, min: 0 },
  amountOriginal: { label: 'Amount in original currency', kind: 'money', required: true, min: 0 },
  currency: { label: 'Currency', kind: 'currency', required: true },
  annualRatePct: { label: 'Annual rate', kind: 'percent', required: true, min: 0 },
  rateKind: { label: 'Rate type', kind: 'rateKind', required: true, hint: 'APY already includes compounding' },
  ratio: { label: 'Split ratio', kind: 'ratio', required: true, min: 0, exclusive: true, hint: 'e.g. 2 for a 2-for-1 split' },
  fromAccountId: { label: 'From account', kind: 'account', required: false },
  toAccountId: { label: 'To account', kind: 'account', required: false },
  note: { label: 'Note', kind: 'text', required: false },
};

/** Field metadata, with labels that depend on the entry type. */
export function entryFieldMeta(entryType: EntryType, field: string, rules?: AssetTypeRules): EntryFieldMeta {
  const base = FIELD_META[field] ?? { label: field, kind: 'text', required: false };
  if (field === 'totalEur') {
    return { ...base, label: entryType === 'sell' ? 'Total received (EUR)' : 'Total paid (EUR)', hint: entryType === 'sell' ? 'After fees' : 'Fees included' };
  }
  if (field === 'amountEur' && entryType === 'valuation') {
    const label = rules?.valuation === 'liability' ? 'Outstanding amount (EUR)' : rules?.valuation === 'manual_valuation' ? 'Estimated value (EUR)' : 'Balance (EUR)';
    return { ...base, label, hint: rules?.valuation === 'interest_accrual' ? 'The real balance from the provider (sync point)' : undefined };
  }
  if (field === 'quantity' && rules?.valuation === 'quantity_x_price_discount') return { ...base, label: 'Bars / coins' };
  if (field === 'amountEur' && (entryType === 'transfer_in' || entryType === 'transfer_out')) return { ...base, required: false };
  if (field === 'quantity' && (entryType === 'transfer_in' || entryType === 'transfer_out')) return { ...base, required: false };
  return base;
}

/**
 * One comma or one dot is always the decimal sign: `0,125` is the same as `0.125`. Thousands are read only where they
 * cannot be mistaken: with spaces, with both signs (`1,234.56`, `1.234,56`) or with two commas. Empty → null.
 */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\s/g, '');
  if (t === '') return null;
  let normalised = t;
  if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(t) || /^-?\d{1,3}(,\d{3}){2,}$/.test(t)) normalised = t.replace(/,/g, '');
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(t)) normalised = t.replace(/\./g, '').replace(',', '.');
  else if (!t.includes('.')) normalised = t.replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(normalised)) return NaN;
  return Number(normalised);
}

export type FormValues = Record<string, string>;
export type FormErrors = Record<string, string>;

function checkNumber(meta: EntryFieldMeta, raw: string | undefined): { value?: number; error?: string } {
  const n = parseNumber(raw ?? '');
  if (n == null) return meta.required ? { error: 'Required' } : {};
  if (Number.isNaN(n)) return { error: 'Enter a number' };
  if (meta.min != null && (meta.exclusive ? n <= meta.min : n < meta.min)) {
    return { error: meta.exclusive ? `Must be greater than ${meta.min}` : `Must be at least ${meta.min}` };
  }
  return { value: n };
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** An entry without its asset: what an entry form produces. */
export type EntryDraft = { [K in EntryType]: { entryType: K; entryDate: IsoDate; payload: EntryPayloadMap[K] } }[EntryType];

export type EntryValidation = { ok: true; entry: EntryDraft } | { ok: false; errors: FormErrors };

/** Validates an entry form for one entry type against the type's rules. */
export function validateEntry(rules: AssetTypeRules, entryType: EntryType, date: string, values: FormValues): EntryValidation {
  const errors: FormErrors = {};
  const fields = rules.entryTypes[entryType]?.fields;
  if (!fields) return { ok: false, errors: { entryType: `${ENTRY_TYPE_LABELS[entryType]} is not allowed for this asset type` } };
  if (!isIsoDate(date)) errors.date = 'Enter a date as YYYY-MM-DD';

  const payload: Record<string, unknown> = {};
  for (const f of fields) {
    const meta = entryFieldMeta(entryType, f, rules);
    const raw = values[f] ?? '';
    switch (meta.kind) {
      case 'text':
        payload[f] = raw.trim();
        break;
      case 'currency':
        if (!/^[A-Z]{3}$/.test(raw)) errors[f] = 'Choose a currency';
        else payload[f] = raw;
        break;
      case 'rateKind':
        if (!(RATE_KINDS as readonly string[]).includes(raw)) errors[f] = 'Choose APY or nominal';
        else payload[f] = raw;
        break;
      case 'account':
        payload[f] = raw || null;
        break;
      default: {
        const r = checkNumber(meta, raw);
        if (r.error) errors[f] = r.error;
        else if (r.value != null) payload[f] = r.value;
      }
    }
  }
  // Defaults for optional numbers that the payload type requires.
  if (fields.includes('feesEur') && payload.feesEur == null) payload.feesEur = 0;
  if ((entryType === 'transfer_in' || entryType === 'transfer_out') && payload.quantity == null && payload.amountEur == null) {
    errors[fields.includes('quantity') ? 'quantity' : 'amountEur'] = 'Enter a quantity or an amount';
  }
  if (payload.note == null) payload.note = '';

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, entry: { entryType, entryDate: date as IsoDate, payload } as unknown as EntryDraft };
}

/** Starting values of a new entry that do not depend on the asset. */
export function newEntryDefaults(entryType: EntryType): FormValues {
  return entryType === 'rate_change' ? { rateKind: 'apy' } : {};
}

/** Form values from an existing entry (for editing). A rate without a kind is nominal. */
export function entryToValues({ entryType, payload }: Pick<Entry, 'entryType' | 'payload'>): FormValues {
  const out: FormValues = entryType === 'rate_change' ? { rateKind: 'nominal' } : {};
  for (const [k, v] of Object.entries(payload as object)) out[k] = v == null ? '' : String(v);
  return out;
}

/** Suggested EUR total for a trade: quantity × unit price × FX + fees (buy) or − fees (sell). */
export function suggestTotalEur(entryType: EntryType, values: FormValues): number | null {
  const q = parseNumber(values.quantity ?? '');
  const p = parseNumber(values.unitPrice ?? '');
  const fx = values.priceCurrency === 'EUR' ? 1 : parseNumber(values.fxRateToEur ?? '');
  const fees = parseNumber(values.feesEur ?? '') ?? 0;
  if (q == null || p == null || fx == null || [q, p, fx, fees].some(Number.isNaN)) return null;
  const gross = q * p * fx;
  return entryType === 'sell' ? gross - fees : gross + fees;
}

// ----- Asset forms -----

export type AssetValidation = { ok: true; payload: AssetPayload } | { ok: false; errors: FormErrors };

export function assetFieldDefault(f: AssetField): string {
  if (f.default == null) return f.type === 'boolean' ? 'false' : '';
  return String(f.default);
}

export function validateAssetFields(rules: AssetTypeRules, values: FormValues): AssetValidation {
  const errors: FormErrors = {};
  const payload: Record<string, unknown> = {};
  for (const f of rules.assetFields) {
    const raw = (values[f.key] ?? '').trim();
    if (f.type === 'text') {
      if (f.required && !raw) errors[f.key] = 'Required';
      else payload[f.key] = raw;
      continue;
    }
    if (f.type === 'boolean') {
      payload[f.key] = raw === 'true';
      continue;
    }
    const n = parseNumber(raw);
    if (n == null) {
      if (f.required) errors[f.key] = 'Required';
      continue;
    }
    if (Number.isNaN(n)) errors[f.key] = 'Enter a number';
    else if (f.min != null && n < f.min) errors[f.key] = `Must be at least ${f.min}`;
    else if (f.max != null && n > f.max) errors[f.key] = `Must be at most ${f.max}`;
    else payload[f.key] = n;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, payload: payload as AssetPayload };
}
