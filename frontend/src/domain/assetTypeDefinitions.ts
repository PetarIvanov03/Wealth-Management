import type { NewAssetType } from '../data/types';

// Asset types are defined in code and upserted into asset_types by code.
// Generic codes only, never provider names. The rules documents are filled in
// by the rules engine (valuation step); until then they are empty placeholders.
export const ASSET_TYPE_DEFINITIONS: NewAssetType[] = [
  { code: 'etf', name: 'ETF', sortOrder: 10, rules: {} },
  { code: 'gold', name: 'Gold', sortOrder: 20, rules: {} },
  { code: 'cash', name: 'Cash', sortOrder: 30, rules: {} },
  { code: 'savings_account', name: 'Savings account', sortOrder: 40, rules: {} },
  { code: 'vehicle', name: 'Vehicle', sortOrder: 50, rules: {} },
  { code: 'liability', name: 'Liability', sortOrder: 60, rules: {} },
];
