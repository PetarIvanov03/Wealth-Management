import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useDataSource } from '../data/DataSourceContext';
import type { Account, Asset, AssetType, Entry, FxRate, Group, GroupMember, Id, Instrument, Quote, Snapshot } from '../data/types';
import { computePortfolio, isCompleteForSnapshot, toSnapshotPayload, type Portfolio } from '../domain/portfolio';
import type { AssetTypeRules } from '../domain/rules';
import type { MarketData } from '../domain/valuation';
import { formatDate } from '../ui/format';

export interface PortfolioData {
  accounts: Account[];
  assetTypes: AssetType[];
  instruments: Instrument[];
  assets: Asset[];
  entries: Entry[];
  groups: Group[];
  groupMembers: GroupMember[];
  snapshots: Snapshot[];
  quotes: Map<string, Quote>;
  fx: Map<string, FxRate>;
  pricesFetchedAt: string | null;
}

interface PortfolioState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  data: PortfolioData | null;
  portfolio: Portfolio | null;
  refreshing: boolean;
  /** Re-reads everything after a change (entries, assets…). */
  reload(): Promise<void>;
  /** Fetches prices again. */
  refreshPrices(): Promise<void>;
  rulesOf(asset: Asset): AssetTypeRules | null;
  typeOf(asset: Asset): AssetType | null;
  byId: {
    asset(id: Id): Asset | undefined;
    account(id: Id | null): Account | undefined;
    instrument(id: Id | null): Instrument | undefined;
  };
}

const Ctx = createContext<PortfolioState | null>(null);

function marketOf(quotes: Map<string, Quote>, fx: Map<string, FxRate>): MarketData {
  return {
    getPrice: (s) => {
      const q = quotes.get(s);
      return q ? { price: q.price, currency: q.currency } : null;
    },
    fxToEur: (c) => (c === 'EUR' ? 1 : (fx.get(c)?.rate ?? null)),
  };
}

/** Loads all data through the data source and computes the portfolio in the browser. */
/**
 * `autoSnapshot`: create this month's snapshot after the first load if there is none
 * (the real app, on the first unlock of a month). Snapshots never change afterwards.
 */
export function PortfolioProvider({ children, today, autoSnapshot = false, onSnapshotError }: { children: ReactNode; today?: string; autoSnapshot?: boolean; onSnapshotError?: (message: string) => void }) {
  const ds = useDataSource();
  const [data, setData] = useState<PortfolioData | null>(null);
  const [status, setStatus] = useState<PortfolioState['status']>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const fetchPrices = useCallback(
    async (instruments: Instrument[], assets: Asset[]) => {
      const used = new Set(assets.map((a) => a.instrumentId).filter(Boolean));
      const symbols = instruments.filter((i) => used.has(i.id)).map((i) => i.apiSymbol);
      const currencies = [...new Set(instruments.map((i) => i.currency).filter((c) => c !== 'EUR'))];
      const [quotes, rates] = await Promise.all([ds.quotes.getQuotes(symbols), Promise.all(currencies.map((c) => ds.quotes.getFx(c, 'EUR')))]);
      return {
        quotes: new Map(quotes.map((q) => [q.apiSymbol, q])),
        fx: new Map(rates.filter((r): r is FxRate => r != null).map((r) => [r.base, r])),
        pricesFetchedAt: new Date().toISOString(),
      };
    },
    [ds],
  );

  const reload = useCallback(async () => {
    try {
      const [accounts, assetTypes, instruments, assets, entries, groups, groupMembers, snapshots] = await Promise.all([
        ds.accounts.list(),
        ds.assetTypes.list(),
        ds.instruments.list(),
        ds.assets.list(),
        ds.entries.list(),
        ds.groups.list(),
        ds.groupMembers.list(),
        ds.snapshots.list(),
      ]);
      const prices = await fetchPrices(instruments, assets);
      if (!alive.current) return;
      setData({ accounts, assetTypes, instruments, assets, entries, groups, groupMembers, snapshots, ...prices });
      setStatus('ready');
      setError(null);
    } catch (e) {
      if (!alive.current) return;
      setError(e instanceof Error ? e.message : String(e));
      setStatus('error');
    }
  }, [ds, fetchPrices]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const refreshPrices = useCallback(async () => {
    if (!data) return;
    setRefreshing(true);
    try {
      const [prices] = await Promise.all([fetchPrices(data.instruments, data.assets), new Promise((r) => setTimeout(r, 450))]);
      if (alive.current) setData((d) => (d ? { ...d, ...prices } : d));
    } finally {
      if (alive.current) setRefreshing(false);
    }
  }, [data, fetchPrices]);

  const asOf = today ?? formatDate(new Date());
  const portfolio = useMemo(
    () =>
      data
        ? computePortfolio({
            assets: data.assets,
            assetTypes: data.assetTypes,
            entries: data.entries,
            instruments: data.instruments,
            groups: data.groups,
            groupMembers: data.groupMembers,
            market: marketOf(data.quotes, data.fx),
            asOf,
          })
        : null,
    [data, asOf],
  );

  // Missing prices are waited for, also within this opening. An account that opens empty is left for the next one: its
  // owner is about to add the first assets, and a snapshot after the first of them would be wrong for the whole month.
  const snapshotDone = useRef(false);
  useEffect(() => {
    if (!autoSnapshot || snapshotDone.current || !data || !portfolio || status !== 'ready') return;
    const month = `${asOf.slice(0, 7)}-01`;
    if (data.assets.length === 0 || data.snapshots.some((s) => s.snapshotMonth === month)) {
      snapshotDone.current = true;
      return;
    }
    if (!isCompleteForSnapshot(portfolio)) return;
    snapshotDone.current = true;
    ds.snapshots
      .create({ snapshotMonth: month, payload: toSnapshotPayload(portfolio) })
      .then((created) => alive.current && setData((d) => (d ? { ...d, snapshots: [...d.snapshots, created] } : d)))
      .catch((e: unknown) => onSnapshotError?.(`The monthly snapshot could not be saved: ${e instanceof Error ? e.message : String(e)}`));
  }, [autoSnapshot, data, portfolio, status, asOf, ds, onSnapshotError]);

  const value = useMemo<PortfolioState>(() => {
    const assetMap = new Map(data?.assets.map((a) => [a.id, a]));
    const accountMap = new Map(data?.accounts.map((a) => [a.id, a]));
    const instrumentMap = new Map(data?.instruments.map((i) => [i.id, i]));
    const typeMap = new Map(data?.assetTypes.map((t) => [t.id, t]));
    return {
      status,
      error,
      data,
      portfolio,
      refreshing,
      reload,
      refreshPrices,
      rulesOf: (a) => portfolio?.rulesByType.get(a.assetTypeId) ?? null,
      typeOf: (a) => typeMap.get(a.assetTypeId) ?? null,
      byId: {
        asset: (id) => assetMap.get(id),
        account: (id) => (id ? accountMap.get(id) : undefined),
        instrument: (id) => (id ? instrumentMap.get(id) : undefined),
      },
    };
  }, [status, error, data, portfolio, refreshing, reload, refreshPrices]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePortfolio(): PortfolioState {
  const v = useContext(Ctx);
  if (!v) throw new Error('usePortfolio must be used inside a PortfolioProvider');
  return v;
}
