import type {
  Account,
  Asset,
  AssetType,
  Entry,
  FxRate,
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
  NewManualPrice,
  NewSnapshot,
  Quote,
  Snapshot,
} from './types';

/**
 * Rows of one user table. `list` returns only the user's own, non-deleted rows.
 * `update` replaces the row's editable fields (forms always send the full value).
 * `softDelete` hides the row for good; nothing is ever hard-deleted.
 */
export interface Repo<T, New> {
  list(): Promise<T[]>;
  create(value: New): Promise<T>;
  update(id: Id, value: New): Promise<T>;
  softDelete(id: Id): Promise<void>;
}

export interface AssetTypeRepo {
  list(): Promise<AssetType[]>;
  /** Creates or updates the given types, matched by `code`. Types come from code, never from import. */
  upsertByCode(types: NewAssetType[]): Promise<AssetType[]>;
}

/** Snapshots are immutable: no update, no delete. */
export interface SnapshotRepo {
  list(): Promise<Snapshot[]>;
  create(value: NewSnapshot): Promise<Snapshot>;
}

export interface ManualPriceRepo {
  list(): Promise<ManualPrice[]>;
  upsert(value: NewManualPrice): Promise<ManualPrice>;
  remove(apiSymbol: string): Promise<void>;
}

export interface QuoteService {
  /** Latest known price per symbol. Symbols with no price at all are left out. */
  getQuotes(apiSymbols: string[]): Promise<Quote[]>;
  getFx(base: string, quote: string): Promise<FxRate | null>;
}

/**
 * The only way the app reads and writes data. Two implementations:
 * SupabaseDataSource (real) and DemoDataSource (in memory). Anything added to
 * one is added to the other.
 */
export interface DataSource {
  readonly kind: 'supabase' | 'demo';
  readonly accounts: Repo<Account, NewAccount>;
  readonly instruments: Repo<Instrument, NewInstrument>;
  readonly assetTypes: AssetTypeRepo;
  readonly assets: Repo<Asset, NewAsset>;
  readonly entries: Repo<Entry, NewEntry>;
  readonly groups: Repo<Group, NewGroup>;
  readonly groupMembers: Repo<GroupMember, NewGroupMember>;
  readonly snapshots: SnapshotRepo;
  readonly manualPrices: ManualPriceRepo;
  readonly quotes: QuoteService;
}

export class DataSourceError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'DataSourceError';
  }
}

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`Not implemented yet: ${what}`);
    this.name = 'NotImplementedError';
  }
}
