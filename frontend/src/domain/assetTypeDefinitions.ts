import type { NewAssetType } from '../data/types';
import type { AssetField, AssetTypeRules } from './rules';

// Asset types are defined in code and upserted into asset_types by code (never
// imported, never seeded by SQL). Generic codes only, never provider names.
// A new type that fits an existing valuation method needs only a new entry here.

const name: AssetField = { key: 'name', label: 'Name', type: 'text', required: true };
const note: AssetField = { key: 'note', label: 'Note', type: 'text', required: false };

const trade = ['quantity', 'unitPrice', 'priceCurrency', 'fxRateToEur', 'totalEur', 'feesEur', 'note'];
const amount = ['amountEur', 'note'];

export const SAVINGS_NOTICE = "Approximate amount — the provider's interest timing and rounding may differ.";

export const ASSET_TYPE_RULES: Readonly<Record<string, AssetTypeRules>> = {
  etf: {
    valuation: 'quantity_x_price',
    formula: null,
    category: 'investment',
    sign: 1,
    needsInstrument: true,
    priceSource: 'eodhd',
    assetFields: [name, note],
    entryTypes: {
      buy: { fields: trade },
      sell: { fields: trade },
      dividend: { fields: ['amountEur', 'amountOriginal', 'currency', 'note'] },
      fee: { fields: amount },
      split: { fields: ['ratio', 'note'] },
      transfer_in: { fields: ['quantity', 'fromAccountId', 'note'] },
      transfer_out: { fields: ['quantity', 'toAccountId', 'note'] },
    },
    results: ['invested', 'sold', 'currentValue', 'result'],
    notice: null,
  },
  gold: {
    valuation: 'quantity_x_price_discount',
    formula: null,
    category: 'investment',
    sign: 1,
    needsInstrument: true,
    priceSource: 'metalcharts',
    assetFields: [
      name,
      { key: 'gramsPerUnit', label: 'Grams per bar', type: 'grams', required: true, min: 0.0001, help: 'Weight of one bar or coin in grams' },
      {
        key: 'discountPct',
        label: 'Buyback discount',
        type: 'percent',
        required: true,
        default: 0,
        min: 0,
        max: 100,
        help: "How much below spot the dealer buys it back (e.g. 6 for 6 %)",
      },
      note,
    ],
    entryTypes: {
      buy: { fields: trade },
      sell: { fields: trade },
      fee: { fields: amount },
      transfer_in: { fields: ['quantity', 'fromAccountId', 'note'] },
      transfer_out: { fields: ['quantity', 'toAccountId', 'note'] },
    },
    results: ['invested', 'sold', 'currentValue', 'result'],
    notice: null,
  },
  cash: {
    valuation: 'fixed_amount',
    formula: null,
    category: 'cash',
    sign: 1,
    needsInstrument: false,
    priceSource: null,
    assetFields: [name, note],
    entryTypes: {
      valuation: { fields: amount },
      deposit: { fields: amount },
      withdraw: { fields: amount },
    },
    results: ['currentValue'],
    notice: null,
  },
  savings_account: {
    valuation: 'interest_accrual',
    formula: null,
    category: 'cash',
    sign: 1,
    needsInstrument: false,
    priceSource: null,
    assetFields: [name, note],
    entryTypes: {
      deposit: { fields: amount },
      withdraw: { fields: amount },
      rate_change: { fields: ['annualRatePct', 'rateKind', 'note'] },
      valuation: { fields: amount },
      interest: { fields: ['amountEur', 'amountOriginal', 'currency', 'note'] },
    },
    results: ['invested', 'sold', 'currentValue', 'result'],
    notice: SAVINGS_NOTICE,
  },
  vehicle: {
    valuation: 'manual_valuation',
    formula: null,
    category: 'other',
    sign: 1,
    needsInstrument: false,
    priceSource: null,
    assetFields: [name, { key: 'includeInTotal', label: 'Include in total', type: 'boolean', required: false, default: true }, note],
    entryTypes: { valuation: { fields: amount } },
    results: ['currentValue'],
    notice: null,
  },
  liability: {
    valuation: 'liability',
    formula: null,
    category: 'liability',
    sign: -1,
    needsInstrument: false,
    priceSource: null,
    assetFields: [name, note],
    entryTypes: { valuation: { fields: amount } },
    results: ['currentValue'],
    notice: null,
  },
};

export const ASSET_TYPE_DEFINITIONS: NewAssetType[] = [
  { code: 'etf', name: 'ETF', sortOrder: 10, rules: ASSET_TYPE_RULES.etf },
  { code: 'gold', name: 'Gold', sortOrder: 20, rules: ASSET_TYPE_RULES.gold },
  { code: 'cash', name: 'Cash', sortOrder: 30, rules: ASSET_TYPE_RULES.cash },
  { code: 'savings_account', name: 'Savings account', sortOrder: 40, rules: ASSET_TYPE_RULES.savings_account },
  { code: 'vehicle', name: 'Vehicle', sortOrder: 50, rules: ASSET_TYPE_RULES.vehicle },
  { code: 'liability', name: 'Liability', sortOrder: 60, rules: ASSET_TYPE_RULES.liability },
];

/** One-line description per type, for the "Add asset" type cards. */
export const ASSET_TYPE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  etf: 'Exchange-traded fund: shares × market price',
  gold: 'Bars or coins: grams × spot price, minus the buyback discount',
  cash: 'Physical cash or any fixed amount',
  savings_account: 'Balance with daily interest',
  vehicle: 'Car or other item with a manual market estimate',
  liability: 'Loan or leasing, subtracted from net worth',
};
