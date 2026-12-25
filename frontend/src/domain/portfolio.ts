import type { Asset, AssetType, Category, Entry, Group, GroupMember, Id, Instrument, IsoDate, SnapshotPayload } from '../data/types';
import { parseRules, RulesError, type AssetTypeRules } from './rules';
import { valueAsset, type AssetValuation, type MarketData } from './valuation';

// Totals over all assets (computed in the browser; the server only has ciphertext).

export interface Totals {
  /** Σ current value × sign over assets with includeInTotal. */
  netWorth: number;
  investments: number;
  cash: number;
  other: number;
  /** Outstanding amount, positive (subtracted in netWorth). */
  liabilities: number;
  byCategory: Record<Category, number>;
  /** Results over assets whose type shows a result (investments, savings), with includeInTotal. */
  invested: number;
  sold: number;
  currentValue: number;
  result: number;
  resultPct: number | null;
}

export interface GroupMemberValuation {
  memberId: Id;
  assetId: Id;
  value: number;
  /** Share of the group's value, 0–100. */
  weightPct: number;
  targetPct: number | null;
  /** weight − target, in percentage points. */
  deviationPp: number | null;
}

export interface GroupValuation {
  groupId: Id;
  value: number;
  invested: number;
  sold: number;
  result: number;
  resultPct: number | null;
  members: GroupMemberValuation[];
}

export interface Portfolio {
  asOf: IsoDate;
  assets: Map<Id, AssetValuation>;
  rulesByType: Map<Id, AssetTypeRules>;
  totals: Totals;
  groups: Map<Id, GroupValuation>;
  /** Assets with units but no price. */
  missingPrices: Id[];
  /** Asset types whose rules failed validation (their assets are skipped). */
  invalidTypes: { assetTypeId: Id; message: string }[];
}

export interface PortfolioInput {
  assets: Asset[];
  assetTypes: AssetType[];
  entries: Entry[];
  instruments: Instrument[];
  groups?: Group[];
  groupMembers?: GroupMember[];
  market: MarketData;
  asOf: IsoDate;
}

const pct = (result: number, invested: number) => (invested > 0 ? (result / invested) * 100 : null);

export function computePortfolio(input: PortfolioInput): Portfolio {
  const rulesByType = new Map<Id, AssetTypeRules>();
  const invalidTypes: Portfolio['invalidTypes'] = [];
  for (const t of input.assetTypes) {
    try {
      rulesByType.set(t.id, parseRules(t.rules, t.code));
    } catch (e) {
      invalidTypes.push({ assetTypeId: t.id, message: e instanceof RulesError ? e.message : String(e) });
    }
  }
  const instruments = new Map(input.instruments.map((i) => [i.id, i]));
  const entriesByAsset = new Map<Id, Entry[]>();
  for (const e of input.entries) {
    const list = entriesByAsset.get(e.assetId);
    if (list) list.push(e);
    else entriesByAsset.set(e.assetId, [e]);
  }

  const assets = new Map<Id, AssetValuation>();
  for (const asset of input.assets) {
    const rules = rulesByType.get(asset.assetTypeId);
    if (!rules) continue;
    assets.set(
      asset.id,
      valueAsset({
        asset,
        rules,
        entries: entriesByAsset.get(asset.id) ?? [],
        instrument: asset.instrumentId ? (instruments.get(asset.instrumentId) ?? null) : null,
        market: input.market,
        asOf: input.asOf,
      }),
    );
  }

  const byCategory: Record<Category, number> = { investment: 0, cash: 0, other: 0, liability: 0 };
  let netWorth = 0;
  let invested = 0;
  let sold = 0;
  let currentValue = 0;
  for (const v of assets.values()) {
    if (!v.includeInTotal) continue;
    byCategory[v.category] += v.currentValue;
    netWorth += v.currentValue * v.sign;
    const rules = rulesByType.get(input.assets.find((a) => a.id === v.assetId)!.assetTypeId)!;
    if (rules.results.includes('result')) {
      invested += v.invested;
      sold += v.sold;
      currentValue += v.currentValue;
    }
  }
  const result = currentValue + sold - invested;

  const groups = new Map<Id, GroupValuation>();
  for (const g of input.groups ?? []) {
    const members = (input.groupMembers ?? []).filter((m) => m.groupId === g.id && assets.has(m.assetId));
    const value = members.reduce((s, m) => s + assets.get(m.assetId)!.currentValue, 0);
    let gInvested = 0;
    let gSold = 0;
    const memberVals: GroupMemberValuation[] = members.map((m) => {
      const a = assets.get(m.assetId)!;
      gInvested += a.invested;
      gSold += a.sold;
      const weightPct = value > 0 ? (a.currentValue / value) * 100 : 0;
      return {
        memberId: m.id,
        assetId: m.assetId,
        value: a.currentValue,
        weightPct,
        targetPct: m.targetWeightPct,
        deviationPp: m.targetWeightPct == null ? null : weightPct - m.targetWeightPct,
      };
    });
    const gResult = value + gSold - gInvested;
    groups.set(g.id, { groupId: g.id, value, invested: gInvested, sold: gSold, result: gResult, resultPct: pct(gResult, gInvested), members: memberVals });
  }

  return {
    asOf: input.asOf,
    assets,
    rulesByType,
    totals: {
      netWorth,
      investments: byCategory.investment,
      cash: byCategory.cash,
      other: byCategory.other,
      liabilities: byCategory.liability,
      byCategory,
      invested,
      sold,
      currentValue,
      result,
      resultPct: pct(result, invested),
    },
    groups,
    missingPrices: [...assets.values()].filter((v) => v.missingPrice).map((v) => v.assetId),
    invalidTypes,
  };
}

/**
 * A snapshot can never be corrected, so it is taken only from a complete picture: there are assets, every type can be
 * read and nothing waits for a price.
 */
export function isCompleteForSnapshot(p: Portfolio): boolean {
  return p.assets.size > 0 && p.missingPrices.length === 0 && p.invalidTypes.length === 0;
}

/** The monthly snapshot (final totals only; encrypted at rest; never changed afterwards). */
export function toSnapshotPayload(p: Portfolio): SnapshotPayload {
  const byAsset: Record<Id, number> = {};
  for (const v of p.assets.values()) if (v.includeInTotal) byAsset[v.assetId] = v.currentValue * v.sign;
  return {
    netWorth: p.totals.netWorth,
    investments: p.totals.investments,
    cash: p.totals.cash,
    other: p.totals.other,
    liabilities: p.totals.liabilities,
    byCategory: { ...p.totals.byCategory },
    byAsset,
  };
}

/** A MarketData over plain maps: prices by apiSymbol and EUR per currency unit. */
export function marketFrom(prices: Record<string, { price: number; currency: string }>, fxToEur: Record<string, number>): MarketData {
  return {
    getPrice: (s) => prices[s] ?? null,
    fxToEur: (c) => (c === 'EUR' ? 1 : (fxToEur[c] ?? null)),
  };
}
