import { describe, expect, it } from 'vitest';
import { fakeDashboard } from './dashboard';
import { fakeOrders as o } from './orders';
import { read, reserve, resetDb, tx } from './store';

describe('fake orders', () => {
  it('prices on the server, joins the table bill, is idempotent and notifies', async () => {
    resetDb();
    const before = read((db) => { const b = db.bills[db.openBillByTable['table-12']!]!; return { version: b.version, n: b.items.length }; });
    const order = await o.placeOrder('table-12', [{ menuItemId: 'i-shakshuka', qty: 2, modifierIds: ['m-gf', 'm-feta'] }], 'later', 'K1');
    const again = await o.placeOrder('table-12', [{ menuItemId: 'i-shakshuka', qty: 2, modifierIds: ['m-gf', 'm-feta'] }], 'later', 'K1');
    expect(again.id).toBe(order.id);
    expect(order.totalMinor).toBe(2 * (4200 + 500 + 600));
    const after = read((db) => db.bills[db.openBillByTable['table-12']!]!);
    expect(after.version).toBe(before.version + 1);
    expect(after.items.length).toBe(before.n + 1);
    expect(read((db) => db.notifications[0]?.type)).toBe('order');
  });
  it('rejects unavailable items and missing required modifiers', async () => {
    resetDb();
    await expect(o.placeOrder('table-5', [{ menuItemId: 'i-kibbeh', qty: 1, modifierIds: [] }], 'later', 'K2')).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
    await expect(o.placeOrder('table-5', [{ menuItemId: 'i-shakshuka', qty: 1, modifierIds: [] }], 'later', 'K3')).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
  });
  it('opens a bill on a free table; rejecting voids unpaid lines and flags paid ones', async () => {
    resetDb();
    const ord = await o.placeOrder('table-5', [{ menuItemId: 'i-hummus', qty: 1, modifierIds: [] }, { menuItemId: 'i-karak', qty: 2, modifierIds: [] }], 'now', 'K4');
    // guest pays for the hummus line only
    await tx((db) => {
      const bill = db.bills[db.openBillByTable['table-5']!]!;
      reserve(db, { billId: bill.id, billVersion: bill.version, mode: 'items', shareMinor: 2800, tipMinor: 0, idempotencyKey: 'P', items: [{ itemId: ord.billLineIds[0]!, qty: 1, amountMinor: 2800 }] });
    });
    await fakeDashboard.signIn('st-mgr');
    await o.setOrderStatus(ord.id, 'rejected');
    const g = await o.getOrder(ord.id);
    expect(g.status).toBe('rejected');
    expect(g.refundNeeded).toBe(true);
    const bill = read((db) => db.bills[db.openBillByTable['table-5']!]!);
    expect(bill.items.find((i) => i.id === ord.billLineIds[1])?.voided).toBe(true);
    await expect(o.setOrderStatus(ord.id, 'accepted')).rejects.toMatchObject({ code: 'BILL_NOT_PAYABLE' });
  });
});
