import { expect } from 'vitest';
import type { DataApi } from './types';

/** Points, tiers, packages, wallet and permissions; run against every data layer. */
export async function loyaltyScenario(api: DataApi, as: (who: 'admin' | 'staff') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  const l = api.loyalty; await as('admin');
  await l.saveSetting({ enabled: true, points_per_aed: 1, points_per_visit: 10, fils_per_100_points: 500, expiry_months: 12 });
  expect(await code(l.saveSetting({ enabled: true, points_per_aed: 5000, points_per_visit: 0, fils_per_100_points: 500, expiry_months: 12 }))).toBe('INVALID_INPUT');
  const tn = `Gold ${Date.now() % 100000}`; await l.saveTier(null, { name: tn, min_points: 100, multiplier_bp: 20000 }); expect(await code(l.saveTier(null, { name: tn.toLowerCase(), min_points: 5, multiplier_bp: 10000 }))).toBe('DUPLICATE_NAME');
  await as('staff');
  const c = await api.create('contact', { first_name: 'Loyal', last_name: `Scenario${Date.now() % 100000}` });
  expect(await l.earn(c, 5000, false, 'S-1')).toBe(50); expect(await code(l.earn(c, 5000, false, 'S-1'))).toBe('ALREADY_EARNED'); expect(await l.earn(c, 5000, false, 'S-2')).toBe(50);
  expect(await l.earn(c, 5000, false, 'S-3')).toBe(100); expect((await l.summary(c)).tier).toBe(tn);
  expect(await code(l.redeem(c, 150))).toBe('INVALID_INPUT'); expect(await l.redeem(c, 100)).toBe(500); expect(await code(l.redeem(c, 5000))).toBe('INSUFFICIENT_POINTS');
  expect(await code(l.adjust(c, 10, 'x'))).toBe('FORBIDDEN'); expect(await code(l.expire())).toBe('FORBIDDEN');
  expect(await code(l.saveSetting({ enabled: true, points_per_aed: 1, points_per_visit: 0, fils_per_100_points: 500, expiry_months: 12 }))).toBe('FORBIDDEN');
  await as('admin'); const e = (await l.ledger(c)).find((x) => x.ref === 'S-3')!; await l.reverse(e.id, 'refund'); expect(await code(l.reverse(e.id, ''))).toBe('ALREADY_REVERSED'); expect((await l.summary(c)).points).toBe(0);
  const pk = await l.savePackage(null, { name: `Pack ${Date.now() % 100000}`, sessions: 2, price_fils: 50000, valid_days: 365, active: true }); const cp = await l.sell(c, pk);
  expect(await l.usePackage(cp)).toBe(1); expect(await l.usePackage(cp)).toBe(0); expect(await code(l.usePackage(cp))).toBe('NO_SESSIONS_LEFT');
  expect(await l.walletAdd(c, 10000, 'topup', '')).toBe(10000); expect(await code(l.walletAdd(c, 20000, 'spend', ''))).toBe('INSUFFICIENT_CREDIT'); expect((await l.summary(c)).wallet_fils).toBe(10000);
  const pl = await l.savePlan(null, { name: `Club ${Date.now() % 100000}`, monthly_fils: 9900, discount_bp: 1000, bonus_points: 50, active: true }); const m = await l.join(c, pl); expect(await code(l.join(c, pl))).toBe('ALREADY_MEMBER'); expect((await l.summary(c)).points).toBe(50);
  await l.cancelMembership(m); expect((await l.memberships(c)).find((x) => x.id === m)!.status).toBe('cancelled');
}
