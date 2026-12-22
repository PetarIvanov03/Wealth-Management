import type { DataSource } from './DataSource';
import type { ImportEntry, ImportFile } from './importFormat';
import type { AssetPayload, Id, NewEntry } from './types';

export interface ImportResult {
  counts: { accounts: number; instruments: number; assets: number; entries: number; groups: number; groupMembers: number };
  /** Local key → new id, per object type. */
  ids: {
    accounts: Map<string, Id>;
    instruments: Map<string, Id>;
    assets: Map<string, Id>;
    entries: Map<string, Id>;
    groups: Map<string, Id>;
  };
}

export class ImportError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(message);
    this.name = 'ImportError';
  }
}

/**
 * Writes a parsed Import file through the data-source interface, exactly like
 * manual entry. Asset types must already exist (they are upserted from code).
 * Keys are mapped to the new ids in dependency order.
 */
export async function importIntoDataSource(ds: DataSource, data: ImportFile, onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  const total = data.accounts.length + data.instruments.length + data.assets.length + data.entries.length + data.groups.reduce((n, g) => n + 1 + g.members.length, 0);
  let done = 0;
  const tick = () => onProgress?.(++done, total);
  const typeIdByCode = new Map((await ds.assetTypes.list()).map((t) => [t.code, t.id]));
  data.assets.forEach((a, i) => {
    if (!typeIdByCode.has(a.type)) throw new ImportError(`Unknown asset type "${a.type}"`, `assets[${i}].type`);
  });

  const ids: ImportResult['ids'] = {
    accounts: new Map(),
    instruments: new Map(),
    assets: new Map(),
    entries: new Map(),
    groups: new Map(),
  };
  const idOf = (map: Map<string, Id>, k: string | null | undefined): Id | null => (k == null ? null : (map.get(k) ?? null));
  let groupMembers = 0;

  for (const a of data.accounts) {
    ids.accounts.set(a.key, (await ds.accounts.create({ name: a.name, kind: a.kind })).id);
    tick();
  }
  for (const ins of data.instruments) {
    const { key, ...rest } = ins;
    ids.instruments.set(key, (await ds.instruments.create(rest)).id);
    tick();
  }
  for (const [i, a] of data.assets.entries()) {
    const { key, type, account, instrument, isArchived, ...fields } = a;
    const payload: AssetPayload = { ...fields, name: a.name, note: a.note };
    const created = await ds.assets.create({
      assetTypeId: typeIdByCode.get(type)!,
      accountId: idOf(ids.accounts, account),
      instrumentId: idOf(ids.instruments, instrument),
      isArchived,
      sortOrder: i,
      payload,
    });
    ids.assets.set(key, created.id);
    tick();
  }
  for (const e of data.entries) {
    const created = await ds.entries.create(toNewEntry(e, ids.assets.get(e.asset)!, ids.accounts));
    ids.entries.set(e.key, created.id);
    tick();
  }
  for (const g of data.groups) {
    const group = await ds.groups.create({ kind: g.kind, accountId: idOf(ids.accounts, g.account), name: g.name });
    ids.groups.set(g.key, group.id);
    tick();
    for (const m of g.members) {
      await ds.groupMembers.create({ groupId: group.id, assetId: ids.assets.get(m.asset)!, targetWeightPct: m.targetWeightPct });
      groupMembers++;
      tick();
    }
  }

  return {
    counts: {
      accounts: ids.accounts.size,
      instruments: ids.instruments.size,
      assets: ids.assets.size,
      entries: ids.entries.size,
      groups: ids.groups.size,
      groupMembers,
    },
    ids,
  };
}

function toNewEntry(e: ImportEntry, assetId: Id, accounts: Map<string, Id>): NewEntry {
  const base = { assetId, entryDate: e.date };
  switch (e.type) {
    case 'buy':
    case 'sell': {
      const { quantity, unitPrice, priceCurrency, fxRateToEur, totalEur, feesEur, note } = e;
      return { ...base, entryType: e.type, payload: { quantity, unitPrice, priceCurrency, fxRateToEur, totalEur, feesEur, note } };
    }
    case 'deposit':
    case 'withdraw':
    case 'valuation':
    case 'fee':
      return { ...base, entryType: e.type, payload: { amountEur: e.amountEur, note: e.note } };
    case 'rate_change':
      return { ...base, entryType: e.type, payload: { annualRatePct: e.annualRatePct, ...(e.rateKind ? { rateKind: e.rateKind } : {}), note: e.note } };
    case 'dividend':
    case 'interest':
      return {
        ...base,
        entryType: e.type,
        payload: { amountEur: e.amountEur, amountOriginal: e.amountOriginal, currency: e.currency, note: e.note },
      };
    case 'split':
      return { ...base, entryType: e.type, payload: { ratio: e.ratio, note: e.note } };
    case 'transfer_in':
      return {
        ...base,
        entryType: e.type,
        payload: { ...amountOrQuantity(e), fromAccountId: e.fromAccount ? (accounts.get(e.fromAccount) ?? null) : null, note: e.note },
      };
    case 'transfer_out':
      return {
        ...base,
        entryType: e.type,
        payload: { ...amountOrQuantity(e), toAccountId: e.toAccount ? (accounts.get(e.toAccount) ?? null) : null, note: e.note },
      };
  }
}

function amountOrQuantity(e: { quantity?: number | undefined; amountEur?: number | undefined }) {
  return {
    ...(e.quantity != null ? { quantity: e.quantity } : {}),
    ...(e.amountEur != null ? { amountEur: e.amountEur } : {}),
  };
}
