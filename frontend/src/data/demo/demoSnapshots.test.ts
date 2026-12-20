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
