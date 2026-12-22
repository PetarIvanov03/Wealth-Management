// Domain types used by the app. Values here are always plain (decrypted).
// SupabaseDataSource maps them to/from database rows (and, from the encryption
// step on, encrypts/decrypts the payload columns). DemoDataSource keeps them in memory.

export type Id = string;
/** ISO date `YYYY-MM-DD`. */
export type IsoDate = string;
/** ISO timestamp. */
export type IsoDateTime = string;

export const CATEGORIES = ['investment', 'cash', 'other', 'liability'] as const;
export type Category = (typeof CATEGORIES)[number];

export const ENTRY_TYPES = [
  'buy',
  'sell',
  'deposit',
  'withdraw',
  'valuation',
  'rate_change',
  'dividend',
  'interest',
  'fee',
  'split',
  'transfer_in',
  'transfer_out',
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export interface Account {
  id: Id;
  name: string;
  /** broker, dealer, bank, physical, other… (validated in code, not in the database). */
  kind: string;
}
export type NewAccount = Omit<Account, 'id'>;

export interface Instrument {
  id: Id;
  symbol: string;
  exchange: string | null;
  /** e.g. `WRLD.XETRA`, `XAU`. Key of price_cache and manual_prices. */
  apiSymbol: string;
  isin: string | null;
  name: string;
  /** Quote currency after normalisation (GBX → GBP). */
  currency: string;
  /** Official-base price source (eodhd, metalcharts). */
  priceSource: string;
}
export type NewInstrument = Omit<Instrument, 'id'>;

export interface AssetType {
  id: Id;
  /** Generic code: etf, gold, cash, savings_account, vehicle, liability. */
  code: string;
  name: string;
  /** Rules document (jsonb). Parsed and validated by the rules engine. */
  rules: unknown;
  sortOrder: number;
}
export type NewAssetType = Omit<AssetType, 'id'>;

/** Encrypted at rest: the asset's name plus the per-asset fields from the type's assetFields. */
export interface AssetPayload {
  name: string;
  note?: string;
  [field: string]: unknown;
}

export interface Asset {
  id: Id;
  assetTypeId: Id;
  accountId: Id | null;
  instrumentId: Id | null;
  isArchived: boolean;
  sortOrder: number;
  payload: AssetPayload;
}
export type NewAsset = Omit<Asset, 'id'>;

// ----- Entry payloads (encrypted at rest) -----

export interface TradePayload {
  quantity: number;
  unitPrice: number;
  priceCurrency: string;
  fxRateToEur: number;
  /** EUR actually paid (buy) or received (sell), fees included. */
  totalEur: number;
  feesEur: number;
  note: string;
}
export interface AmountPayload {
  amountEur: number;
  note: string;
}
export const RATE_KINDS = ['apy', 'nominal'] as const;
export type RateKind = (typeof RATE_KINDS)[number];
export interface RateChangePayload {
  annualRatePct: number;
  /** Missing (entries made before the field existed) means `nominal`. */
  rateKind?: RateKind;
  note: string;
}
export interface IncomePayload {
  amountEur: number;
  amountOriginal: number;
  currency: string;
  note: string;
}
export interface SplitPayload {
  /** e.g. 2 = 2-for-1. */
  ratio: number;
  note: string;
}
export interface TransferInPayload {
  quantity?: number;
  amountEur?: number;
  fromAccountId: Id | null;
  note: string;
}
export interface TransferOutPayload {
  quantity?: number;
  amountEur?: number;
  toAccountId: Id | null;
  note: string;
}

export interface EntryPayloadMap {
  buy: TradePayload;
  sell: TradePayload;
  deposit: AmountPayload;
  withdraw: AmountPayload;
  valuation: AmountPayload;
  fee: AmountPayload;
  rate_change: RateChangePayload;
  dividend: IncomePayload;
  interest: IncomePayload;
  split: SplitPayload;
  transfer_in: TransferInPayload;
  transfer_out: TransferOutPayload;
}

interface EntryBase {
  id: Id;
  assetId: Id;
  entryDate: IsoDate;
}

/** Discriminated by entryType, so `entry.payload` is typed after a check on `entry.entryType`. */
export type Entry = {
  [K in EntryType]: EntryBase & { entryType: K; payload: EntryPayloadMap[K] };
}[EntryType];

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewEntry = DistributiveOmit<Entry, 'id'>;

export interface Group {
  id: Id;
  /** pie, custom… (validated in code). */
  kind: string;
  accountId: Id | null;
  name: string;
}
export type NewGroup = Omit<Group, 'id'>;

export interface GroupMember {
  id: Id;
  groupId: Id;
  assetId: Id;
  targetWeightPct: number | null;
}
export type NewGroupMember = Omit<GroupMember, 'id'>;

export interface SnapshotPayload {
  netWorth: number;
  investments: number;
  cash: number;
  other: number;
  liabilities: number;
  byCategory: Partial<Record<Category, number>>;
  byAsset: Record<Id, number>;
}

export interface Snapshot {
  id: Id;
  /** Always the 1st of the month. */
  snapshotMonth: IsoDate;
  payload: SnapshotPayload;
}
export type NewSnapshot = Omit<Snapshot, 'id'>;

export interface ManualPrice {
  apiSymbol: string;
  price: number;
  currency: string;
  updatedAt: IsoDateTime;
}
export type NewManualPrice = Omit<ManualPrice, 'updatedAt'>;

/** A market price as the app sees it, always with its source and time. */
export interface Quote {
  apiSymbol: string;
  price: number;
  /** After normalisation (GBX → GBP). Gold is EUR per gram. */
  currency: string;
  /** yahoo, eodhd, metalcharts, manual, Demo… */
  source: string;
  /** Quote time as reported by the source (null if unknown). */
  priceTime: IsoDateTime | null;
  fetchedAt: IsoDateTime;
  /** True when served from an expired cache entry. */
  stale: boolean;
  /** True when it comes from manual_prices. */
  manual: boolean;
}

export interface FxRate {
  base: string;
  quote: string;
  rate: number;
  rateDate: IsoDate | null;
  source: string;
  fetchedAt: IsoDateTime;
}
