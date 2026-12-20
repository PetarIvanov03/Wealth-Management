import { describe, expect, it } from 'vitest';
import { ASSET_TYPE_DEFINITIONS, ASSET_TYPE_RULES } from './assetTypeDefinitions';
import { allowedEntryTypes, parseRules, rulesSchema, RulesError } from './rules';

const valid = () => structuredClone(ASSET_TYPE_RULES.etf!) as Record<string, unknown>;
const issues = (r: unknown) => {
  const res = rulesSchema.safeParse(r);
  return res.success ? [] : res.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('asset type definitions', () => {
  it('all six types are valid and use generic codes', () => {
    expect(ASSET_TYPE_DEFINITIONS.map((t) => t.code)).toEqual(['etf', 'gold', 'cash', 'savings_account', 'vehicle', 'liability']);
    for (const t of ASSET_TYPE_DEFINITIONS) expect(issues(t.rules), t.code).toEqual([]);
  });
  it('maps each type to its valuation method and category', () => {
    const m = Object.fromEntries(ASSET_TYPE_DEFINITIONS.map((t) => [t.code, parseRules(t.rules)]));
    expect(m.etf).toMatchObject({ valuation: 'quantity_x_price', category: 'investment', sign: 1, needsInstrument: true, priceSource: 'eodhd' });
    expect(m.gold).toMatchObject({ valuation: 'quantity_x_price_discount', category: 'investment', priceSource: 'metalcharts' });
    expect(m.cash).toMatchObject({ valuation: 'fixed_amount', category: 'cash', needsInstrument: false });
    expect(m.savings_account).toMatchObject({ valuation: 'interest_accrual', category: 'cash' });
    expect(m.savings_account!.notice).toMatch(/Approximate amount/);
    expect(m.vehicle).toMatchObject({ valuation: 'manual_valuation', category: 'other' });
    expect(m.liability).toMatchObject({ valuation: 'liability', category: 'liability', sign: -1 });
  });
  it('lists allowed entry types in a stable order', () => {
    expect(allowedEntryTypes(ASSET_TYPE_RULES.savings_account!)).toEqual(['deposit', 'withdraw', 'valuation', 'rate_change', 'interest']);
    expect(allowedEntryTypes(ASSET_TYPE_RULES.vehicle!)).toEqual(['valuation']);
  });
  it('applies defaults for formula and notice', () => {
    const r = valid();
    delete r.formula;
    delete r.notice;
    expect(parseRules(r)).toMatchObject({ formula: null, notice: null });
  });
});

describe('rules validation', () => {
  it('rejects an unknown valuation method', () => {
    expect(issues({ ...valid(), valuation: 'guess' })[0]).toMatch(/^valuation:/);
  });
  it('rejects a field that does not belong to the entry type', () => {
    expect(issues({ ...valid(), entryTypes: { deposit: { fields: ['quantity'] } } })).toContain('entryTypes.deposit.fields.0: "quantity" is not a field of deposit');
  });
  it('rejects an unknown entry type', () => {
    expect(issues({ ...valid(), entryTypes: { gift: { fields: ['note'] } } }).length).toBeGreaterThan(0);
  });
  it('requires a name field and unique keys', () => {
    expect(issues({ ...valid(), assetFields: [{ key: 'note', label: 'Note', type: 'text' }] })).toContain('assetFields: assetFields must include "name"');
    const dup = [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'name', label: 'Again', type: 'text' },
    ];
    expect(issues({ ...valid(), assetFields: dup })).toContain('assetFields.1.key: Duplicate field "name"');
  });
  it('checks method requirements', () => {
    expect(issues({ ...valid(), needsInstrument: false })).toContain('needsInstrument: quantity_x_price needs an instrument');
    expect(issues({ ...valid(), priceSource: null })).toContain('priceSource: A market-priced type needs a priceSource');
    expect(issues({ ...structuredClone(ASSET_TYPE_RULES.gold!), assetFields: [{ key: 'name', label: 'Name', type: 'text' }] })).toContain(
      'assetFields: quantity_x_price_discount needs the "gramsPerUnit" field',
    );
    expect(issues({ ...structuredClone(ASSET_TYPE_RULES.liability!), sign: 1 })).toContain('sign: A liability has sign -1');
  });
  it('compiles the formula without running it', () => {
    expect(issues({ ...valid(), formula: 'quantity * price * fx' })).toEqual([]);
    expect(issues({ ...valid(), formula: 'quantity *' })[0]).toMatch(/^formula: Unexpected end/);
    expect(issues({ ...valid(), formula: 'eval(1)' })[0]).toBe('formula: Unknown function "eval"');
  });
  it('parseRules throws a RulesError naming the type', () => {
    expect(() => parseRules({}, 'etf')).toThrow(RulesError);
    expect(() => parseRules({}, 'etf')).toThrow(/Invalid rules for etf/);
  });
});
