import { describe, expect, it } from 'vitest';
import { DEMO_GAP_MONTHS, generateDemoSnapshots } from './demoSnapshots';
import { loadDemo } from './loadDemo';

describe('generateDemoSnapshots', () => {
  it('creates one snapshot per month with gaps, the current month at today', async () => {
    const ds = await loadDemo();
    const n = await generateDemoSnapshots(ds, '2026-12-20');
    const snaps = await ds.snapshots.list();
    // Jan–Dec 2026 (first entry 2026-01-01) minus the gap months
    expect(n).toBe(12 - DEMO_GAP_MONTHS.length);
    expect(snaps.map((s) => s.snapshotMonth)).not.toContain('2026-03-01');
    expect(snaps.at(-1)!.snapshotMonth).toBe('2026-12-01');
    for (const s of snaps) expect(Number.isFinite(s.payload.netWorth)).toBe(true);
  });
});

describe('loadDemo(today)', () => {
  it('moves the dates by whole months, so the demo always ends in the current month', async () => {
    const plain = (await (await loadDemo()).entries.list()).map((e) => e.entryDate);
    expect((await (await loadDemo('2026-12-25')).entries.list()).map((e) => e.entryDate)).toEqual(plain);

    const moved = (await (await loadDemo('2028-02-01')).entries.list()).map((e) => e.entryDate);
    expect(moved).toHaveLength(plain.length);
    expect([...moved].sort().at(-1)).toBe('2028-02-01');
    expect([...moved].sort()[0]).toBe('2027-03-01');
    expect(moved.map((d) => d.slice(8))).toEqual(plain.map((d) => d.slice(8)));
  });

  it('always has a year of history', async () => {
    const ds = await loadDemo('2027-01-03');
    await generateDemoSnapshots(ds, '2027-01-03');
    const months = (await ds.snapshots.list()).map((s) => s.snapshotMonth);
    expect(months[0]).toBe('2026-02-01');
    expect(months.at(-1)).toBe('2027-01-01');
  });
});
