import { z } from 'zod';
import { CATEGORIES, ENTRY_TYPES, type EntryPayloadMap, type EntryType } from '../data/types';
import { compileExpression, ExpressionError } from './expression';

// The rules document of an asset type (asset_types.rules, db-schema.md).
// Plain jsonb, validated here before use and before saving.

export const VALUATION_METHODS = [
  'fixed_amount',
  'quantity_x_price',
  'quantity_x_price_discount',
  'manual_valuation',
  'interest_accrual',
  'liability',
] as const;
export type ValuationMethod = (typeof VALUATION_METHODS)[number];

export const RESULT_KEYS = ['invested', 'sold', 'currentValue', 'result'] as const;
export type ResultKey = (typeof RESULT_KEYS)[number];

export const ASSET_FIELD_TYPES = ['text', 'number', 'grams', 'percent', 'boolean'] as const;
export type AssetFieldType = (typeof ASSET_FIELD_TYPES)[number];

/** Payload keys allowed per entry type (db-schema.md "Encrypted payload contents"). */
export const ENTRY_PAYLOAD_KEYS: { readonly [K in EntryType]: readonly (keyof EntryPayloadMap[K] & string)[] } = {
  buy: ['quantity', 'unitPrice', 'priceCurrency', 'fxRateToEur', 'totalEur', 'feesEur', 'note'],
  sell: ['quantity', 'unitPrice', 'priceCurrency', 'fxRateToEur', 'totalEur', 'feesEur', 'note'],
  deposit: ['amountEur', 'note'],
  withdraw: ['amountEur', 'note'],
  valuation: ['amountEur', 'note'],
  fee: ['amountEur', 'note'],
  rate_change: ['annualRatePct', 'rateKind', 'note'],
  dividend: ['amountEur', 'amountOriginal', 'currency', 'note'],
  interest: ['amountEur', 'amountOriginal', 'currency', 'note'],
  split: ['ratio', 'note'],
  transfer_in: ['quantity', 'amountEur', 'fromAccountId', 'note'],
  transfer_out: ['quantity', 'amountEur', 'toAccountId', 'note'],
};

const fieldKey = z.string().regex(/^[a-z][A-Za-z0-9]*$/, 'Field keys are camelCase');

export const assetFieldSchema = z
  .object({
    key: fieldKey,
    label: z.string().min(1),
    type: z.enum(ASSET_FIELD_TYPES),
    required: z.boolean().default(false),
    default: z.union([z.string(), z.number(), z.boolean()]).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    help: z.string().optional(),
  })
  .superRefine((f, ctx) => {
    if (f.min != null && f.max != null && f.min > f.max) ctx.addIssue({ code: 'custom', path: ['min'], message: 'min is greater than max' });
  });
export type AssetField = z.output<typeof assetFieldSchema>;

const entryTypeRuleSchema = z.object({ fields: z.array(z.string()).min(1) });

export const rulesSchema = z
  .object({
    valuation: z.enum(VALUATION_METHODS),
    formula: z.string().min(1).nullable().default(null),
    category: z.enum(CATEGORIES),
    sign: z.union([z.literal(1), z.literal(-1)]),
    needsInstrument: z.boolean(),
    priceSource: z.string().min(1).nullable(),
    assetFields: z.array(assetFieldSchema).min(1),
    entryTypes: z.partialRecord(z.enum(ENTRY_TYPES), entryTypeRuleSchema),
    results: z.array(z.enum(RESULT_KEYS)).min(1),
    notice: z.string().min(1).nullable().default(null),
  })
  .superRefine((r, ctx) => {
    const keys = r.assetFields.map((f) => f.key);
    if (!keys.includes('name')) ctx.addIssue({ code: 'custom', path: ['assetFields'], message: 'assetFields must include "name"' });
    keys.forEach((k, i) => {
      if (keys.indexOf(k) !== i) ctx.addIssue({ code: 'custom', path: ['assetFields', i, 'key'], message: `Duplicate field "${k}"` });
    });

    const entryTypes = Object.keys(r.entryTypes) as EntryType[];
    if (entryTypes.length === 0) ctx.addIssue({ code: 'custom', path: ['entryTypes'], message: 'At least one entry type is required' });
    for (const t of entryTypes) {
      const allowed = ENTRY_PAYLOAD_KEYS[t] as readonly string[];
      r.entryTypes[t]!.fields.forEach((f, i) => {
        if (!allowed.includes(f)) ctx.addIssue({ code: 'custom', path: ['entryTypes', t, 'fields', i], message: `"${f}" is not a field of ${t}` });
      });
    }

    const needsQuantity = r.valuation === 'quantity_x_price' || r.valuation === 'quantity_x_price_discount';
    if (needsQuantity && !r.needsInstrument) ctx.addIssue({ code: 'custom', path: ['needsInstrument'], message: `${r.valuation} needs an instrument` });
    if (r.needsInstrument && !r.priceSource) ctx.addIssue({ code: 'custom', path: ['priceSource'], message: 'A market-priced type needs a priceSource' });
    if (r.valuation === 'quantity_x_price_discount') {
      for (const k of ['gramsPerUnit', 'discountPct']) {
        if (!keys.includes(k)) ctx.addIssue({ code: 'custom', path: ['assetFields'], message: `quantity_x_price_discount needs the "${k}" field` });
      }
    }
    if (r.valuation === 'liability' && r.sign !== -1) ctx.addIssue({ code: 'custom', path: ['sign'], message: 'A liability has sign -1' });
    if (r.category === 'liability' && r.sign !== -1) ctx.addIssue({ code: 'custom', path: ['sign'], message: 'The liability category has sign -1' });

    if (r.formula) {
      try {
        compileExpression(r.formula);
      } catch (e) {
        ctx.addIssue({ code: 'custom', path: ['formula'], message: e instanceof ExpressionError ? e.message : 'Invalid formula' });
      }
    }
  });

export type AssetTypeRules = z.output<typeof rulesSchema>;

export class RulesError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'RulesError';
  }
}

/** Parses an asset type's rules document; throws RulesError with the first issue. */
export function parseRules(rules: unknown, code = 'asset type'): AssetTypeRules {
  const result = rulesSchema.safeParse(rules);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  throw new RulesError(`Invalid rules for ${code}: ${issue.path.join('.')}: ${issue.message}`, code);
}

export function allowedEntryTypes(rules: AssetTypeRules): EntryType[] {
  return ENTRY_TYPES.filter((t) => rules.entryTypes[t] != null);
}
