import type { DataSource } from './DataSource';
import { IMPORT_FORMAT } from './importFormat';
import type { Entry, Id } from './types';

// Plain export: the user's data in the Import format (readable, re-importable).
// Produced only in the user's own browser. Keys are short and stable per export.

export async function exportPlain(ds: DataSource): Promise<Record<string, unknown>> {
  const [accounts, instruments, assetTypes, assets, entries, groups, members] = await Promise.all([
    ds.accounts.list(),
    ds.instruments.list(),
    ds.assetTypes.list(),
    ds.assets.list(),
    ds.entries.list(),
    ds.groups.list(),
    ds.groupMembers.list(),
  ]);
  const keyOf = (prefix: string, ids: Id[]) => new Map(ids.map((id, i) => [id, `${prefix}${i + 1}`]));
  const accKey = keyOf('acc-', accounts.map((a) => a.id));
  const insKey = keyOf('ins-', instruments.map((i) => i.id));
  const assetKey = keyOf('asset-', assets.map((a) => a.id));
  const typeCode = new Map(assetTypes.map((t) => [t.id, t.code]));
  const k = (m: Map<Id, string>, id: Id | null | undefined) => (id ? (m.get(id) ?? null) : null);

  const entryOut = (e: Entry, i: number) => {
    const base = { key: `e-${i + 1}`, asset: assetKey.get(e.assetId), type: e.entryType, date: e.entryDate };
    if (e.entryType === 'transfer_in') {
      const { fromAccountId, ...rest } = e.payload;
      return { ...base, ...rest, fromAccount: k(accKey, fromAccountId) };
    }
    if (e.entryType === 'transfer_out') {
      const { toAccountId, ...rest } = e.payload;
      return { ...base, ...rest, toAccount: k(accKey, toAccountId) };
    }
    return { ...base, ...e.payload };
  };

  return {
    format: IMPORT_FORMAT,
    version: 1,
    note: `Plain export, ${new Date().toISOString().slice(0, 10)}. Readable by anyone who has this file.`,
    accounts: accounts.map((a) => ({ key: accKey.get(a.id), name: a.name, kind: a.kind })),
    instruments: instruments.map((i) => ({ key: insKey.get(i.id), symbol: i.symbol, exchange: i.exchange, apiSymbol: i.apiSymbol, isin: i.isin, name: i.name, currency: i.currency, priceSource: i.priceSource })),
    assets: assets.map((a) => ({
      ...a.payload,
      key: assetKey.get(a.id),
      type: typeCode.get(a.assetTypeId),
      account: k(accKey, a.accountId),
      instrument: k(insKey, a.instrumentId),
      isArchived: a.isArchived,
    })),
    entries: entries.filter((e) => assetKey.has(e.assetId)).map(entryOut),
    groups: groups.map((g, i) => ({
      key: `g-${i + 1}`,
      kind: g.kind,
      account: k(accKey, g.accountId),
      name: g.name,
      members: members.filter((m) => m.groupId === g.id && assetKey.has(m.assetId)).map((m) => ({ asset: assetKey.get(m.assetId), targetWeightPct: m.targetWeightPct })),
    })),
  };
}
