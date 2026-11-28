import { describe, expect, it } from 'vitest';
import { fakeApi } from './index';
import { fakeRewards as r } from './rewards';
import { read, resetDb, tx, capture } from './store';

describe('fake rewards', () => {
  it('requires service consent, one trial per phone, cancel keeps benefits to period end', async () => {
    resetDb();
    await expect(r.signUp({ name: 'Lina', phone: '+971500000301', consents: { service: false, marketing: false, analytics: false, partner_sharing: false } })).rejects.toMatchObject({ code: 'BELOW_MINIMUM' });
    const p = await r.signUp({ name: 'Lina', phone: '+971500000301', consents: { service: true, marketing: false, analytics: false, partner_sharing: false } });
    expect(p.isMember).toBe(false);
    const { redirectUrl } = await r.startTrial('/');
    const sid = new URLSearchParams(redirectUrl.split('?')[1]).get('session')!;
    const after = await r.completeCheckout(sid, true);
    expect(after.subscription?.status).toBe('trialing');
    await expect(r.completeCheckout(sid, true)).rejects.toMatchObject({ code: 'NOT_FOUND' }); // single use
    const cancelled = await r.cancelSubscription();
    expect(cancelled.isMember).toBe(true);
    expect(cancelled.subscription?.cancelAtPeriodEnd).toBe(true);
    // same phone again cannot get a second trial
    await r.deleteAccount();
    await r.signUp({ name: 'Lina again', phone: '+971 50 000 0301', consents: { service: true, marketing: false, analytics: false, partner_sharing: false } });
    await expect(r.startTrial('/')).rejects.toMatchObject({ code: 'BILL_NOT_PAYABLE' });
  });
  it('applies the member discount on the server, earns points once, and consent is append-only', async () => {
    resetDb();
    await r.signIn('dn-1');
    const bill = read((db) => db.bills[db.openBillByTable['table-12']!]!);
    const preview = await r.memberDiscount('venue-demo', 10_000);
    expect(preview).toMatchObject({ eligible: true, discountMinor: 2_000 });
    const a = await fakeApi.reserve({ billId: bill.id, billVersion: bill.version, mode: 'custom', shareMinor: 10_000, tipMinor: 1_000, idempotencyKey: 'M1', applyMemberDiscount: true });
    expect(a.discountMinor).toBe(2_000);
    expect(a.amountMinor).toBe(9_000);
    await tx((db) => { capture(db, db.attempts[a.id]!, 'card'); capture(db, db.attempts[a.id]!, 'card'); });
    const me = await r.me();
    expect(me.points).toBe(120 + 100);
    expect(me.savedMinor).toBe(2_000);
    await r.setConsent('marketing', false);
    await r.setConsent('marketing', true);
    expect((await r.consents()).find((c) => c.purpose === 'marketing')?.granted).toBe(true);
    expect(read((db) => db.rewards.consents.filter((c) => c.dinerId === 'dn-1' && c.purpose === 'marketing').length)).toBe(3);
  });
  it('non-members get no discount even if the client asks', async () => {
    resetDb();
    await r.signIn('dn-2');
    const bill = read((db) => db.bills[db.openBillByTable['table-12']!]!);
    const a = await fakeApi.reserve({ billId: bill.id, billVersion: bill.version, mode: 'custom', shareMinor: 10_000, tipMinor: 0, idempotencyKey: 'M2', applyMemberDiscount: true });
    expect(a.discountMinor).toBe(0);
  });
});
