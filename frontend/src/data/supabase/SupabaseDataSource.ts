import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import {
  DataSourceError,
  NotImplementedError,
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

/** Tables with an encrypted payload: wired up in the encryption step. */
class PayloadRepoStub<T, New> implements Repo<T, New> {
  constructor(private readonly table: string) {}
  list(): Promise<T[]> {
    return Promise.reject(new NotImplementedError(`${this.table}.list (needs the encryption module)`));
  }
  create(_value: New): Promise<T> {
    return Promise.reject(new NotImplementedError(`${this.table}.create (needs the encryption module)`));
  }
  update(_id: Id, _value: New): Promise<T> {
    return Promise.reject(new NotImplementedError(`${this.table}.update (needs the encryption module)`));
  }
  softDelete(_id: Id): Promise<void> {
    return Promise.reject(new NotImplementedError(`${this.table}.softDelete (needs the encryption module)`));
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
  readonly assets: Repo<Asset, NewAsset> = new PayloadRepoStub('assets');
  readonly entries: Repo<Entry, NewEntry> = new PayloadRepoStub('entries');
  readonly assetTypes: AssetTypeRepo;
  readonly snapshots: SnapshotRepo = {
    list: () => Promise.reject(new NotImplementedError('snapshots.list (needs the encryption module)')),
    create: () => Promise.reject(new NotImplementedError('snapshots.create (needs the encryption module)')),
  };
  readonly manualPrices: ManualPriceRepo;
  readonly quotes: QuoteService = {
    getQuotes: () => Promise.reject(new NotImplementedError('quotes.getQuotes (needs the get-quotes Edge Function)')),
    getFx: () => Promise.reject(new NotImplementedError('quotes.getFx (needs the get-quotes Edge Function)')),
  };

  constructor(private readonly db: SupabaseClient) {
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
