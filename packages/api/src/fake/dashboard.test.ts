import { describe, expect, it } from 'vitest';
import { fakeDashboard as d } from './dashboard';
import { resetDb } from './store';

describe('fake dashboard enforces roles and money rules', () => {
  it('cashier cannot refund; manager can, capped and idempotent', async () => {
    resetDb();
    await d.signIn('st-cash');
    const [p] = (await d.listPayments({ range: '30d' })).filter((r) => r.status === 'captured');
    expect(p).toBeDefined();
    await expect(d.refund(p!.id, 100, 'test', 'k1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await d.signIn('st-mgr');
    await expect(d.refund(p!.id, p!.amountMinor + 1, 'too much', 'k2')).rejects.toMatchObject({ code: 'EXCEEDS_REMAINING' });
    const r1 = await d.refund(p!.id, 1000, 'Dish sent back', 'k3');
    const r2 = await d.refund(p!.id, 1000, 'Dish sent back', 'k3');
    expect(r2.id).toBe(r1.id);
    const detail = await d.getPayment(p!.id);
    expect(detail.refundedMinor).toBe(1000);
    expect(detail.status).toBe('part_refunded');
    expect((await d.audit())[0]?.action).toBe('refund.create');
  });
  it('waiter sees only own payments and own tips', async () => {
    resetDb();
    await d.signIn('st-maya');
    const rows = await d.listPayments({ range: '30d' });
    expect(rows.every((r) => r.staffName === 'Maya')).toBe(true);
    const tips = await d.tips('30d');
    expect(tips.every((t) => t.name === 'Maya')).toBe(true);
    await expect(d.overview('7d')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('manager cannot create an owner; reconciliation flags the mismatch day', async () => {
    resetDb();
    await d.signIn('st-mgr');
    await expect(d.inviteStaff('X', '+971500000999', 'owner')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const days = await d.reconciliation('30d');
    expect(days.some((x) => x.status === 'mismatch')).toBe(true);
    expect(days.find((x) => x.status === 'open')).toBeDefined();
  });
  it('settings validation rejects bad input', async () => {
    resetDb();
    await d.signIn('st-owner');
    await expect(d.saveSettings({ tipPresetsBp: [1000, 1000, 2000], serviceChargeBp: 1000, minPaymentMinor: 500, reviewThreshold: 4, reviewUrl: null })).rejects.toMatchObject({ code: 'BELOW_MINIMUM' });
  });
});
