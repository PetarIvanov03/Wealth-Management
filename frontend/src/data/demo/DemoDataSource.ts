import { DataSourceError, type AssetTypeRepo, type DataSource, type ManualPriceRepo, type QuoteService, type Repo, type SnapshotRepo } from '../DataSource';
import { importIntoDataSource } from '../importer';
import { parseImportFile } from '../importFormat';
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
  Quote,
  Snapshot,
} from '../types';
import { DEMO_FX, DEMO_PRICES, DEMO_SOURCE } from './demoPrices';

const newId = (): Id => crypto.randomUUID();
const clone = <T>(value: T): T => structuredClone(value);

/** In-memory table: list returns copies, so callers never mutate the store. */
class MemoryRepo<T extends { id: Id }, New> implements Repo<T, New> {
  private rows: T[] = [];
  constructor(private readonly table: string) {}

  async list(): Promise<T[]> {
    return this.rows.map(clone);
  }
  async create(value: New): Promise<T> {
    const row = { ...clone(value), id: newId() } as unknown as T;
    this.rows.push(row);
    return clone(row);
  }
  async update(id: Id, value: New): Promise<T> {
    const i = this.rows.findIndex((r) => r.id === id);
    if (i < 0) throw new DataSourceError(`No row ${id} in ${this.table}`, 'P0001');
    const row = { ...clone(value), id } as unknown as T;
    this.rows[i] = row;
    return clone(row);
  }
  async softDelete(id: Id): Promise<void> {
    const i = this.rows.findIndex((r) => r.id === id);
    if (i < 0) throw new DataSourceError(`No row ${id} in ${this.table}`, 'P0001');
    this.rows.splice(i, 1);
  }
}

/**
 * Demo data source: everything in memory, changes lost on reload. Never calls
 * Supabase or any price API. Prices are the constants in demoPrices.ts.
 */
export class DemoDataSource implements DataSource {
  readonly kind = 'demo' as const;
  readonly accounts = new MemoryRepo<Account, NewAccount>('accounts');
  readonly instruments = new MemoryRepo<Instrument, NewInstrument>('instruments');
  readonly assets = new MemoryRepo<Asset, NewAsset>('assets');
  readonly entries = new MemoryRepo<Entry, NewEntry>('entries');
  readonly groups = new MemoryRepo<Group, NewGroup>('groups');
  readonly groupMembers = new MemoryRepo<GroupMember, NewGroupMember>('group_members');

  private assetTypeRows: AssetType[] = [];
  readonly assetTypes: AssetTypeRepo = {
    list: async () => this.assetTypeRows.map(clone),
    upsertByCode: async (types: NewAssetType[]) => {
      for (const t of types) {
        const existing = this.assetTypeRows.find((r) => r.code === t.code);
        if (existing) Object.assign(existing, clone(t));
        else this.assetTypeRows.push({ ...clone(t), id: newId() });
      }
      return this.assetTypeRows.map(clone);
    },
  };

  private snapshotRows: Snapshot[] = [];
  readonly snapshots: SnapshotRepo = {
    list: async () => [...this.snapshotRows].sort((a, b) => a.snapshotMonth.localeCompare(b.snapshotMonth)).map(clone),
    create: async (value) => {
      if (this.snapshotRows.some((s) => s.snapshotMonth === value.snapshotMonth)) {
        throw new DataSourceError(`Snapshot for ${value.snapshotMonth} already exists`, '23505');
      }
      const row = { ...clone(value), id: newId() };
      this.snapshotRows.push(row);
      return clone(row);
    },
  };

  private manualPriceRows = new Map<string, ManualPrice>();
  readonly manualPrices: ManualPriceRepo = {
    list: async () => [...this.manualPriceRows.values()].map(clone),
    upsert: async (value) => {
      const row: ManualPrice = { ...value, updatedAt: new Date().toISOString() };
      this.manualPriceRows.set(value.apiSymbol, row);
      return clone(row);
    },
    remove: async (apiSymbol) => {
      this.manualPriceRows.delete(apiSymbol);
    },
  };

  /** When the demo was loaded: the "time" of every demo price. */
  private readonly loadedAt = new Date().toISOString();

  readonly quotes: QuoteService = {
    getQuotes: async (apiSymbols) => {
      const out: Quote[] = [];
      for (const s of apiSymbols) {
        const manual = this.manualPriceRows.get(s);
        if (manual) {
          out.push({ apiSymbol: s, price: manual.price, currency: manual.currency, source: 'manual', priceTime: manual.updatedAt, fetchedAt: manual.updatedAt, stale: false, manual: true });
          continue;
        }
        const p = DEMO_PRICES[s];
        if (p) out.push({ apiSymbol: s, price: p.price, currency: p.currency, source: DEMO_SOURCE, priceTime: this.loadedAt, fetchedAt: this.loadedAt, stale: false, manual: false });
      }
      return out;
    },
    getFx: async (base, quote): Promise<FxRate | null> => {
      if (base === quote) return { base, quote, rate: 1, rateDate: null, source: DEMO_SOURCE, fetchedAt: this.loadedAt };
      const rate = DEMO_FX[`${base}/${quote}`];
      return rate == null ? null : { base, quote, rate, rateDate: this.loadedAt.slice(0, 10), source: DEMO_SOURCE, fetchedAt: this.loadedAt };
    },
  };

  /**
   * Builds a demo data source from an Import file (sample-data/demo.json):
   * upserts the asset types from code, then imports through the same path as real data.
   */
  static async fromImport(json: unknown, assetTypes: NewAssetType[]): Promise<DemoDataSource> {
    const parsed = parseImportFile(json);
    if (!parsed.ok) {
      const first = parsed.issues[0];
      throw new DataSourceError(`Invalid demo data: ${first?.path}: ${first?.message}`);
    }
    const ds = new DemoDataSource();
    await ds.assetTypes.upsertByCode(assetTypes);
    await importIntoDataSource(ds, parsed.data);
    return ds;
  }
}
