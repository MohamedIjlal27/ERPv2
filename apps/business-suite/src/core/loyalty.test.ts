import { describe, expect, it } from 'vitest';
import { balanceOf, earnPoints, expiring, redeemValue, tierFor, type LedgerRow } from './loyalty';

const r = (id: string, kind: LedgerRow['kind'], points: number, at: string): LedgerRow => ({ id, kind, points, created_at: at });
describe('loyalty', () => {
  it('earns by spend with a tier multiplier and picks the highest tier reached', () => {
    expect(earnPoints(5000, 1, 10000)).toBe(50); expect(earnPoints(5000, 1, 20000)).toBe(100); expect(earnPoints(99, 1, 10000)).toBe(0);
    const t = [{ id: 'a', name: 'Silver', min_points: 100, multiplier_bp: 10000 }, { id: 'b', name: 'Gold', min_points: 500, multiplier_bp: 20000 }]; expect(tierFor(t, 50)).toBeNull(); expect(tierFor(t, 100)!.name).toBe('Silver'); expect(tierFor(t, 900)!.name).toBe('Gold');
  });
  it('expires only old points that were not used, oldest used first, never more than the balance', () => {
    const now = new Date('2027-12-12T00:00:00Z'); const rows = [r('1', 'earn', 100, '2026-01-01T00:00:00Z'), r('2', 'earn', 50, '2027-11-01T00:00:00Z'), r('3', 'redeem', -30, '2027-11-05T00:00:00Z')];
    expect(expiring(rows, 12, now)).toBe(70); expect(balanceOf(rows)).toBe(120); expect(expiring([...rows, r('4', 'expire', -70, '2027-12-01T00:00:00Z')], 12, now)).toBe(0); expect(redeemValue(200, 500)).toBe(1000);
  });
});
