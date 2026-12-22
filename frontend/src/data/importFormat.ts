import { z } from 'zod';
import { RATE_KINDS } from './types';

// The Import format: plain JSON with accounts, instruments, assets, entries and
// groups (groups carry their members). Every object has a local `key`;
// references use keys and are mapped to new ids on import. Same format for the
// demo (sample-data/demo.json) and for real data. No price section.
//
// This schema checks structure and references. Type-specific checks (allowed
// entry types per asset type, required asset fields) are done against the
// asset type rules by the rules engine.

const key = z.string().min(1);
const ref = key.nullable().optional();
const isoDate = z.iso.date();
const currency = z.string().regex(/^[A-Z]{3}$/, 'Expected a 3-letter currency code');
const num = z.number().finite();
const note = z.string().default('');

export const importAccountSchema = z.object({
  key,
  name: z.string().min(1),
  kind: z.string().min(1),
});

export const importInstrumentSchema = z.object({
  key,
  symbol: z.string().min(1),
  exchange: z.string().nullable().default(null),
  apiSymbol: z.string().min(1),
  isin: z.string().nullable().default(null),
  name: z.string().min(1),
  currency,
  priceSource: z.string().min(1),
});

/** Asset fields beyond these (e.g. gramsPerUnit) are kept and checked against the type's assetFields. */
export const importAssetSchema = z.looseObject({
  key,
  type: z.string().min(1),
  account: ref,
  instrument: ref,
  name: z.string().min(1),
  note,
  isArchived: z.boolean().default(false),
});

const entryBase = { key, asset: key, date: isoDate, note };

const trade = {
  ...entryBase,
  quantity: num.positive(),
  unitPrice: num.nonnegative(),
  priceCurrency: currency,
  fxRateToEur: num.positive().default(1),
  totalEur: num.nonnegative(),
  feesEur: num.nonnegative().default(0),
};
const amount = { ...entryBase, amountEur: num };
const income = {
  ...entryBase,
  amountEur: num,
  amountOriginal: num,
  currency,
};
const transfer = {
  ...entryBase,
  quantity: num.positive().optional(),
  amountEur: num.positive().optional(),
};

export const importEntrySchema = z.discriminatedUnion('type', [
  z.object({ ...trade, type: z.literal('buy') }),
  z.object({ ...trade, type: z.literal('sell') }),
  z.object({ ...amount, type: z.literal('deposit') }),
  z.object({ ...amount, type: z.literal('withdraw') }),
  z.object({ ...amount, type: z.literal('valuation') }),
  z.object({ ...amount, type: z.literal('fee') }),
  z.object({ ...entryBase, type: z.literal('rate_change'), annualRatePct: num, rateKind: z.enum(RATE_KINDS).optional() }),
  z.object({ ...income, type: z.literal('dividend') }),
  z.object({ ...income, type: z.literal('interest') }),
  z.object({ ...entryBase, type: z.literal('split'), ratio: num.positive() }),
  z.object({ ...transfer, type: z.literal('transfer_in'), fromAccount: ref }),
  z.object({ ...transfer, type: z.literal('transfer_out'), toAccount: ref }),
]);

export const importGroupSchema = z.object({
  key,
  kind: z.string().min(1),
  account: ref,
  name: z.string().min(1),
  members: z
    .array(
      z.object({
        asset: key,
        targetWeightPct: num.min(0).max(100).nullable().default(null),
      }),
    )
    .default([]),
});

export const IMPORT_FORMAT = 'wealth-management-import';

export const importFileSchema = z
  .object({
    format: z.literal(IMPORT_FORMAT),
    version: z.literal(1),
    note: z.string().optional(),
    accounts: z.array(importAccountSchema).default([]),
    instruments: z.array(importInstrumentSchema).default([]),
    assets: z.array(importAssetSchema).default([]),
    entries: z.array(importEntrySchema).default([]),
    groups: z.array(importGroupSchema).default([]),
  })
  .superRefine((data, ctx) => {
    const keysOf = (name: 'accounts' | 'instruments' | 'assets' | 'entries' | 'groups') => {
      const seen = new Set<string>();
      data[name].forEach((item, i) => {
        if (seen.has(item.key)) {
          ctx.addIssue({ code: 'custom', path: [name, i, 'key'], message: `Duplicate key "${item.key}"` });
        }
        seen.add(item.key);
      });
      return seen;
    };
    const accounts = keysOf('accounts');
    const instruments = keysOf('instruments');
    const assets = keysOf('assets');
    keysOf('entries');
    keysOf('groups');

    const check = (keys: Set<string>, value: string | null | undefined, path: (string | number)[], what: string) => {
      if (value != null && !keys.has(value)) {
        ctx.addIssue({ code: 'custom', path, message: `Unknown ${what} "${value}"` });
      }
    };

    data.assets.forEach((a, i) => {
      check(accounts, a.account, ['assets', i, 'account'], 'account');
      check(instruments, a.instrument, ['assets', i, 'instrument'], 'instrument');
    });
    data.entries.forEach((e, i) => {
      check(assets, e.asset, ['entries', i, 'asset'], 'asset');
      if (e.type === 'transfer_in') check(accounts, e.fromAccount, ['entries', i, 'fromAccount'], 'account');
      if (e.type === 'transfer_out') check(accounts, e.toAccount, ['entries', i, 'toAccount'], 'account');
      if ((e.type === 'transfer_in' || e.type === 'transfer_out') && e.quantity == null && e.amountEur == null) {
        ctx.addIssue({ code: 'custom', path: ['entries', i], message: 'A transfer needs quantity or amountEur' });
      }
    });
    data.groups.forEach((g, i) => {
      check(accounts, g.account, ['groups', i, 'account'], 'account');
      const members = new Set<string>();
      g.members.forEach((m, j) => {
        check(assets, m.asset, ['groups', i, 'members', j, 'asset'], 'asset');
        if (members.has(m.asset)) {
          ctx.addIssue({ code: 'custom', path: ['groups', i, 'members', j, 'asset'], message: `Asset "${m.asset}" listed twice` });
        }
        members.add(m.asset);
      });
    });
  });

export type ImportFile = z.output<typeof importFileSchema>;
export type ImportEntry = z.output<typeof importEntrySchema>;
export type ImportAsset = z.output<typeof importAssetSchema>;

export interface ImportIssue {
  /** JSON path, e.g. `entries[3].asset`. */
  path: string;
  message: string;
}

export function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((out, part) => {
    if (typeof part === 'number') return `${out}[${part}]`;
    const s = String(part);
    return out ? `${out}.${s}` : s;
  }, '');
}

export type ParseImportResult = { ok: true; data: ImportFile } | { ok: false; issues: ImportIssue[] };

/** Parses and checks an Import file (already JSON-parsed). */
export function parseImportFile(input: unknown): ParseImportResult {
  const result = importFileSchema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({ path: formatPath(issue.path), message: issue.message })),
  };
}
