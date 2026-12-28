import { describe, expect, it } from 'vitest';
import type { Category, Snapshot, SnapshotPayload } from '../data/types';
import { changeSince, monthRange, netWorthHistory } from './history';
import type { Portfolio } from './portfolio';

const snapshot = (month: string, payload: Partial<SnapshotPayload>) =>
  ({ snapshotMonth: month, payload: { netWorth: 0, investments: 0, cash: 0, other: 0, liabilities: 0, byAsset: {}, ...payload } }) as unknown as Snapshot;

const portfolio = (assets: { assetId: string; category: Category; includeInTotal: boolean }[] = []) =>
  ({ asOf: '2027-02-10', assets: new Map(assets.map((a) => [a.assetId, a])), totals: { netWorth: 1500, investments: 1000, cash: 300, other: 400 } }) as unknown as Portfolio;

const saved = [
  snapshot('2026-11-01', { netWorth: 900, investments: 500, cash: 100, other: 400, liabilities: 100, byAsset: { car: 400, loan: -100 } }),
  snapshot('2027-01-01', { netWorth: 1200, investments: 800, cash: 100, other: 400, liabilities: 100, byAsset: { car: 400, loan: -100 } }),
];

describe('netWorthHistory', () => {
  it('has a point for every month, with a gap where there is no snapshot, and ends with now', () => {
    const points = netWorthHistory(saved, portfolio());
    expect(points.map((p) => [p.month, p.netWorth])).toEqual([
      ['2026-11-01', 900],
      ['2026-12-01', null],
      ['2027-01-01', 1200],
      ['2027-02-01', 1500],
    ]);
    expect(points.at(-1)).toMatchObject({ investment: 1000, cash: 300, other: 400 });
  });

  it('uses the value now for this month, also when its snapshot is there', () => {
    const points = netWorthHistory([...saved, snapshot('2027-02-01', { netWorth: 1 })], portfolio());
    expect(points.at(-1)?.netWorth).toBe(1500);
  });

  it('takes out of the past what is left out of the total today', () => {
    const car = netWorthHistory(saved, portfolio([{ assetId: 'car', category: 'other', includeInTotal: false }]));
    expect(car[0]).toMatchObject({ netWorth: 500, other: 0, investment: 500, cash: 100 });
    // A debt is negative in a snapshot, so without it the past was worth more.
    const loan = netWorthHistory(saved, portfolio([{ assetId: 'loan', category: 'liability', includeInTotal: false }]));
    expect(loan[0]?.netWorth).toBe(1000);
  });

  it('keeps the last months only', () => {
    expect(netWorthHistory(saved, portfolio(), 2).map((p) => p.month)).toEqual(['2027-01-01', '2027-02-01']);
    expect(netWorthHistory([], portfolio(), 12)).toHaveLength(1);
  });
});

describe('changeSince', () => {
  const points = netWorthHistory(saved, portfolio());
  it('compares with the last month that has a value', () => {
    expect(changeSince(points, 3)).toEqual({ amount: 300, month: '2027-01-01' });
    expect(changeSince(points, 2)).toEqual({ amount: 300, month: '2026-11-01' });
  });
  it('says nothing for the first month and for a gap', () => {
    expect(changeSince(points, 0)).toBeNull();
    expect(changeSince(points, 1)).toBeNull();
  });
});

describe('monthRange', () => {
  it('goes over the end of a year', () => {
    expect(monthRange('2026-11-01', '2027-02-01')).toEqual(['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01']);
  });
});
