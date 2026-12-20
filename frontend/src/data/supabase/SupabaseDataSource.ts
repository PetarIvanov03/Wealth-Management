import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { decryptPayload, encryptPayload } from '../../crypto/crypto';
import {
  DataSourceError,
  type AssetTypeRepo,
  type DataSource,
  type ManualPriceRepo,
  type QuoteService,
  type Repo,
  type SnapshotRepo,
} from '../DataSource';
import type {
  Account,
  Asset,
  AssetType,
  Entry,
  Group,
  GroupMember,
  Id,
  Instrument,
  ManualPrice,
  NewAccount,
  NewAsset,
  NewAssetType,
  NewEntry,
  NewGroup,
  NewGroupMember,
  NewInstrument,
  NewSnapshot,
  Quote,
  Snapshot,
} from '../types';

/** Tables soft_delete accepts (same allowlist as public.soft_delete). */
type SoftDeleteTable = 'accounts' | 'asset_types' | 'instruments' | 'assets' | 'entries' | 'groups' | 'group_members';

type Row = Record<string, unknown>;

function fail(error: PostgrestError): never {
  throw new DataSourceError(error.message, error.code);
}

/**
 * A table without encrypted payload: plain mapping between domain objects and rows.
 * user_id is never sent; the database fills it from auth.uid() and RLS checks it.
 */
class PlainRepo<T extends { id: Id }, New> implements Repo<T, New> {
  constructor(
    private readonly db: SupabaseClient,
    private readonly table: SoftDeleteTable,
    private readonly columns: string,
    private readonly order: string,
    private readonly fromRow: (row: Row) => T,
    private readonly toRow: (value: New) => Row,
  ) {}

  async list(): Promise<T[]> {
    const { data, error } = await this.db.from(this.table).select(this.columns).order(this.order);
    if (error) fail(error);
    return (data as unknown as Row[]).map(this.fromRow);
  }
  async create(value: New): Promise<T> {
    const { data, error } = await this.db.from(this.table).insert(this.toRow(value)).select(this.columns).single();
    if (error) fail(error);
    return this.fromRow(data as unknown as Row);
  }
  async update(id: Id, value: New): Promise<T> {
    const { data, error } = await this.db.from(this.table).update(this.toRow(value)).eq('id', id).select(this.columns).single();
    if (error) fail(error);
    return this.fromRow(data as unknown as Row);
  }
  async softDelete(id: Id): Promise<void> {
    await softDelete(this.db, this.table, id);
  }
}

async function softDelete(db: SupabaseClient, table: SoftDeleteTable, id: Id): Promise<void> {
  const { error } = await db.rpc('soft_delete', { p_table: table, p_id: id });
  if (error) fail(error);
}

/** Where the unlocked DEK lives (memory only). Null while locked. */
export interface KeyHolder {
  current: CryptoKey | null;
}

export class LockedError extends Error {
  constructor() {
    super('Locked: unlock to read or write encrypted data');
    this.name = 'LockedError';
  }
}

/**
 * A table with an encrypted payload column. The payload is encrypted with the
 * DEK before it leaves the browser and decrypted after it comes back; the
 * other columns stay plain (ids, dates, type codes).
 */
class EncryptedRepo<T extends { id: Id; payload: unknown }, New extends { payload: unknown }> implements Repo<T, New> {
  constructor(
    private readonly db: SupabaseClient,
    private readonly table: SoftDeleteTable | 'snapshots',
    private readonly columns: string,
    private readonly order: string,
    private readonly keys: KeyHolder,
    private readonly fromRow: (row: Row, payload: unknown) => T,
    private readonly toRow: (value: New) => Row,
  ) {}

  private dek(): CryptoKey {
    if (!this.keys.current) throw new LockedError();
    return this.keys.current;
  }
  private async decode(row: Row): Promise<T> {
    return this.fromRow(row, await decryptPayload(this.dek(), str(row.payload)));
  }
  private async encode(value: New): Promise<Row> {
    return { ...this.toRow(value), payload: await encryptPayload(this.dek(), value.payload) };
  }

  async list(): Promise<T[]> {
    this.dek();
    const { data, error } = await this.db.from(this.table).select(this.columns).order(this.order);
    if (error) fail(error);
    return Promise.all((data as unknown as Row[]).map((r) => this.decode(r)));
  }
  async create(value: New): Promise<T> {
    const { data, error } = await this.db.from(this.table).insert(await this.encode(value)).select(this.columns).single();
    if (error) fail(error);
    return this.decode(data as unknown as Row);
  }
  async update(id: Id, value: New): Promise<T> {
    const { data, error } = await this.db.from(this.table).update(await this.encode(value)).eq('id', id).select(this.columns).single();
    if (error) fail(error);
    return this.decode(data as unknown as Row);
  }
  async softDelete(id: Id): Promise<void> {
    if (this.table === 'snapshots') throw new DataSourceError('Snapshots are immutable');
    await softDelete(this.db, this.table, id);
  }
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));
const str = (v: unknown): string => String(v);
const strOrNull = (v: unknown): string | null => (v == null ? null : String(v));

/**
 * The real data source, against Supabase (local Docker stack on every branch
 * except main). Requires a signed-in user: RLS scopes every row to auth.uid().
 *
 * Stub status: tables without encrypted payload work; assets, entries and
 * snapshots need the encryption module; quotes need the get-quotes Edge Function.
 */
export class SupabaseDataSource implements DataSource {
  readonly kind = 'supabase' as const;
  readonly accounts: Repo<Account, NewAccount>;
  readonly instruments: Repo<Instrument, NewInstrument>;
  readonly groups: Repo<Group, NewGroup>;
  readonly groupMembers: Repo<GroupMember, NewGroupMember>;
  readonly assets: Repo<Asset, NewAsset>;
  readonly entries: Repo<Entry, NewEntry>;
  readonly assetTypes: AssetTypeRepo;
  readonly snapshots: SnapshotRepo;
  readonly manualPrices: ManualPriceRepo;
  readonly quotes: QuoteService;

  /**
   * @param keys holds the unlocked DEK; payload tables throw LockedError while it is null.
   */
  constructor(
    private readonly db: SupabaseClient,
    keys: KeyHolder = { current: null },
  ) {
    this.assets = new EncryptedRepo<Asset, NewAsset>(
      db,
      'assets',
      'id, asset_type_id, account_id, instrument_id, payload, is_archived, sort_order',
      'sort_order',
      keys,
      (r, payload) => ({
        id: str(r.id),
        assetTypeId: str(r.asset_type_id),
        accountId: strOrNull(r.account_id),
        instrumentId: strOrNull(r.instrument_id),
        isArchived: Boolean(r.is_archived),
        sortOrder: num(r.sort_order),
        payload: payload as Asset['payload'],
      }),
      (v) => ({ asset_type_id: v.assetTypeId, account_id: v.accountId, instrument_id: v.instrumentId, is_archived: v.isArchived, sort_order: v.sortOrder }),
    );
    this.entries = new EncryptedRepo<Entry, NewEntry>(
      db,
      'entries',
      'id, asset_id, entry_type, entry_date, payload',
      'entry_date',
      keys,
      (r, payload) => ({ id: str(r.id), assetId: str(r.asset_id), entryType: str(r.entry_type), entryDate: str(r.entry_date), payload }) as Entry,
      (v) => ({ asset_id: v.assetId, entry_type: v.entryType, entry_date: v.entryDate }),
    );
    const snapshotRepo = new EncryptedRepo<Snapshot, NewSnapshot>(
      db,
      'snapshots',
      'id, snapshot_month, payload',
      'snapshot_month',
      keys,
      (r, payload) => ({ id: str(r.id), snapshotMonth: str(r.snapshot_month), payload: payload as Snapshot['payload'] }),
      (v) => ({ snapshot_month: v.snapshotMonth }),
    );
    this.snapshots = { list: () => snapshotRepo.list(), create: (v) => snapshotRepo.create(v) };
    this.quotes = createQuoteService(db);

    this.accounts = new PlainRepo<Account, NewAccount>(
      db,
      'accounts',
      'id, name, kind',
      'created_at',
      (r) => ({ id: str(r.id), name: str(r.name), kind: str(r.kind) }),
      (v) => ({ name: v.name, kind: v.kind }),
    );
    this.instruments = new PlainRepo<Instrument, NewInstrument>(
      db,
      'instruments',
      'id, symbol, exchange, api_symbol, isin, name, currency, price_source',
      'created_at',
      (r) => ({
        id: str(r.id),
        symbol: str(r.symbol),
        exchange: strOrNull(r.exchange),
        apiSymbol: str(r.api_symbol),
        isin: strOrNull(r.isin),
        name: str(r.name),
        currency: str(r.currency),
        priceSource: str(r.price_source),
      }),
      (v) => ({
        symbol: v.symbol,
        exchange: v.exchange,
        api_symbol: v.apiSymbol,
        isin: v.isin,
        name: v.name,
        currency: v.currency,
        price_source: v.priceSource,
      }),
    );
    this.groups = new PlainRepo<Group, NewGroup>(
      db,
      'groups',
      'id, kind, account_id, name',
      'created_at',
      (r) => ({ id: str(r.id), kind: str(r.kind), accountId: strOrNull(r.account_id), name: str(r.name) }),
      (v) => ({ kind: v.kind, account_id: v.accountId, name: v.name }),
    );
    this.groupMembers = new PlainRepo<GroupMember, NewGroupMember>(
      db,
      'group_members',
      'id, group_id, asset_id, target_weight_pct',
      'id',
      (r) => ({
        id: str(r.id),
        groupId: str(r.group_id),
        assetId: str(r.asset_id),
        targetWeightPct: r.target_weight_pct == null ? null : num(r.target_weight_pct),
      }),
      (v) => ({ group_id: v.groupId, asset_id: v.assetId, target_weight_pct: v.targetWeightPct }),
    );

    const typeFromRow = (r: Row): AssetType => ({
      id: str(r.id),
      code: str(r.code),
      name: str(r.name),
      rules: r.rules,
      sortOrder: num(r.sort_order),
    });
    this.assetTypes = {
      list: async () => {
        const { data, error } = await this.db.from('asset_types').select('id, code, name, rules, sort_order').order('sort_order');
        if (error) fail(error);
        return (data as Row[]).map(typeFromRow);
      },
      upsertByCode: async (types: NewAssetType[]) => {
        const rows = types.map((t) => ({ code: t.code, name: t.name, rules: t.rules, sort_order: t.sortOrder }));
        const { data, error } = await this.db
          .from('asset_types')
          .upsert(rows, { onConflict: 'user_id,code' })
          .select('id, code, name, rules, sort_order');
        if (error) fail(error);
        return (data as Row[]).map(typeFromRow);
      },
    };

    const priceFromRow = (r: Row): ManualPrice => ({
      apiSymbol: str(r.api_symbol),
      price: num(r.price),
      currency: str(r.currency),
      updatedAt: str(r.updated_at),
    });
    this.manualPrices = {
      list: async () => {
        const { data, error } = await this.db.from('manual_prices').select('api_symbol, price, currency, updated_at').order('api_symbol');
        if (error) fail(error);
        return (data as Row[]).map(priceFromRow);
      },
      upsert: async (value) => {
        const { data, error } = await this.db
          .from('manual_prices')
          .upsert(
            { api_symbol: value.apiSymbol, price: value.price, currency: value.currency, updated_at: new Date().toISOString() },
            { onConflict: 'user_id,api_symbol' },
          )
          .select('api_symbol, price, currency, updated_at')
          .single();
        if (error) fail(error);
        return priceFromRow(data as Row);
      },
      remove: async (apiSymbol) => {
        const { error } = await this.db.from('manual_prices').delete().eq('api_symbol', apiSymbol);
        if (error) fail(error);
      },
    };
  }
}

/** Quotes older than this (by fetched_at) are shown as stale when read straight from the cache. */
const STALE_AFTER_MS = 26 * 3600_000;

interface QuotesResponse {
  quotes: { apiSymbol: string; price: number; currency: string; source: string; priceTime: string | null; fetchedAt: string; stale: boolean }[];
  fx: { base: string; quote: string; rate: number; rateDate: string | null; source: string; fetchedAt: string }[];
}

/**
 * Prices through the get-quotes Edge Function (it refreshes the shared cache
 * from the price sources). If the function cannot be reached, the shared cache
 * is read directly and old rows are marked stale. Manual prices fill the gaps last.
 */
function createQuoteService(db: SupabaseClient): QuoteService {
  const fromCache = async (symbols: string[]): Promise<Quote[]> => {
    if (symbols.length === 0) return [];
    const { data, error } = await db.from('price_cache').select('api_symbol, price, currency, price_time, source, fetched_at').in('api_symbol', symbols);
    if (error) fail(error);
    return (data as Row[]).map((r) => ({
      apiSymbol: str(r.api_symbol),
      price: num(r.price),
      currency: str(r.currency),
      source: str(r.source),
      priceTime: strOrNull(r.price_time),
      fetchedAt: str(r.fetched_at),
      stale: Date.now() - new Date(str(r.fetched_at)).getTime() > STALE_AFTER_MS,
      manual: false,
    }));
  };
  const manual = async (symbols: string[]): Promise<Quote[]> => {
    if (symbols.length === 0) return [];
    const { data, error } = await db.from('manual_prices').select('api_symbol, price, currency, updated_at').in('api_symbol', symbols);
    if (error) fail(error);
    return (data as Row[]).map((r) => ({
      apiSymbol: str(r.api_symbol),
      price: num(r.price),
      currency: str(r.currency),
      source: 'manual',
      priceTime: str(r.updated_at),
      fetchedAt: str(r.updated_at),
      stale: false,
      manual: true,
    }));
  };
  const invoke = async (symbols: string[], fx: string[]): Promise<QuotesResponse | null> => {
    try {
      const { data, error } = await db.functions.invoke<QuotesResponse>('get-quotes', { body: { symbols, fx } });
      return error || !data ? null : data;
    } catch {
      return null;
    }
  };

  return {
    async getQuotes(apiSymbols) {
      const symbols = [...new Set(apiSymbols)];
      const live = await invoke(symbols, []);
      const found: Quote[] = live ? live.quotes.map((q) => ({ ...q, manual: false })) : await fromCache(symbols);
      const missing = symbols.filter((s) => !found.some((q) => q.apiSymbol === s));
      return [...found, ...(await manual(missing))];
    },
    async getFx(base, quote) {
      if (base === quote) return { base, quote, rate: 1, rateDate: null, source: 'identity', fetchedAt: new Date().toISOString() };
      const live = await invoke([], [base]);
      const hit = live?.fx.find((f) => f.base === base && f.quote === quote);
      if (hit) return hit;
      const { data, error } = await db.from('fx_cache').select('base, quote, rate, rate_date, fetched_at').eq('base', base).eq('quote', quote).maybeSingle();
      if (error) fail(error);
      if (!data) return null;
      const r = data as Row;
      return { base, quote, rate: num(r.rate), rateDate: strOrNull(r.rate_date), source: 'cache', fetchedAt: str(r.fetched_at) };
    },
  };
}
