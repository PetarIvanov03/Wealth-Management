import { describe, expect, it } from 'vitest';
import demoJson from '../../../sample-data/demo.json';
import { formatPath, parseImportFile } from './importFormat';

const minimal = () => ({
  format: 'wealth-management-import',
  version: 1,
  accounts: [{ key: 'acc', name: 'Test Broker', kind: 'broker' }],
  instruments: [
    { key: 'ins', symbol: 'TEST', exchange: 'XETRA', apiSymbol: 'TEST.XETRA', isin: null, name: 'Test Fund', currency: 'EUR', priceSource: 'eodhd' },
  ],
  assets: [{ key: 'a1', type: 'etf', account: 'acc', instrument: 'ins', name: 'Test Fund' }],
  entries: [
    { key: 'e1', asset: 'a1', type: 'buy', date: '2026-01-02', quantity: 2, unitPrice: 10, priceCurrency: 'EUR', totalEur: 21 },
  ],
  groups: [{ key: 'g1', kind: 'pie', account: 'acc', name: 'Pie', members: [{ asset: 'a1', targetWeightPct: 100 }] }],
});

describe('parseImportFile', () => {
  it('accepts sample-data/demo.json', () => {
    const result = parseImportFile(demoJson);
    expect(result.ok ? [] : result.issues).toEqual([]);
  });

  it('applies defaults (fees 0, FX 1, empty note, not archived)', () => {
    const result = parseImportFile(minimal());
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const entry = result.data.entries[0]!;
    expect(entry.type).toBe('buy');
    if (entry.type !== 'buy') return;
    expect(entry.feesEur).toBe(0);
    expect(entry.fxRateToEur).toBe(1);
    expect(entry.note).toBe('');
    expect(result.data.assets[0]!.isArchived).toBe(false);
  });

  it('keeps extra asset fields for the type rules', () => {
    const data = minimal();
    Object.assign(data.assets[0]!, { gramsPerUnit: 10, discountPct: 3 });
    const result = parseImportFile(data);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.data.assets[0]).toMatchObject({ gramsPerUnit: 10, discountPct: 3 });
  });

  it('rejects the wrong format marker', () => {
    const result = parseImportFile({ ...minimal(), format: 'something-else' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]!.path).toBe('format');
  });

  it('reports unknown references with their JSON path', () => {
    const data = minimal();
    data.entries[0]!.asset = 'missing';
    data.groups[0]!.members[0]!.asset = 'nope';
    const result = parseImportFile(data);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      { path: 'entries[0].asset', message: 'Unknown asset "missing"' },
      { path: 'groups[0].members[0].asset', message: 'Unknown asset "nope"' },
    ]);
  });

  it('reports duplicate keys', () => {
    const data = minimal();
    data.accounts.push({ key: 'acc', name: 'Other', kind: 'bank' });
    const result = parseImportFile(data);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues).toContainEqual({ path: 'accounts[1].key', message: 'Duplicate key "acc"' });
  });

  it('rejects an unknown entry type and a bad date', () => {
    const data = minimal() as { entries: Record<string, unknown>[] };
    data.entries.push({ key: 'e2', asset: 'a1', type: 'gift', date: '2026-01-02' });
    data.entries.push({ key: 'e3', asset: 'a1', type: 'deposit', date: '02.01.2026', amountEur: 5 });
    const result = parseImportFile(data);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const paths = result.issues.map((i) => i.path);
    expect(paths).toContain('entries[1].type');
    expect(paths).toContain('entries[2].date');
  });

  it('rateKind: optional, apy or nominal, anything else is an error', () => {
    const parse = (extra: Record<string, unknown>) => {
      const data = minimal() as { entries: Record<string, unknown>[] };
      data.entries.push({ key: 'r1', asset: 'a1', type: 'rate_change', date: '2026-01-02', annualRatePct: 2.5, ...extra });
      return parseImportFile(data);
    };
    for (const rateKind of ['apy', 'nominal']) {
      const r = parse({ rateKind });
      expect(r.ok && r.data.entries[1]).toMatchObject({ annualRatePct: 2.5, rateKind });
    }
    const old = parse({});
    expect(old.ok && old.data.entries[1]).toEqual({ key: 'r1', asset: 'a1', type: 'rate_change', date: '2026-01-02', annualRatePct: 2.5, note: '' });
    for (const rateKind of ['APY', 'gross', '', null, 1]) {
      const bad = parse({ rateKind });
      expect(bad.ok ? [] : bad.issues.map((i) => i.path)).toEqual(['entries[1].rateKind']);
    }
  });

  it('requires quantity or amount on a transfer', () => {
    const data = minimal() as { entries: Record<string, unknown>[] };
    data.entries.push({ key: 'e2', asset: 'a1', type: 'transfer_out', date: '2026-01-03', toAccount: 'acc' });
    const result = parseImportFile(data);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues).toContainEqual({ path: 'entries[1]', message: 'A transfer needs quantity or amountEur' });
  });
});

describe('formatPath', () => {
  it('formats keys and indexes', () => {
    expect(formatPath(['groups', 2, 'members', 0, 'asset'])).toBe('groups[2].members[0].asset');
    expect(formatPath([])).toBe('');
  });
});
