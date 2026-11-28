import { describe, expect, it } from 'vitest';
import { PayError } from '@app/core';
import { applyItems, capture, recordEvent, reserve, seedDb } from './store';

/** Same scenarios as replica/db-tests/10_money_smoke.sql, against the fake. */
describe('fake store mirrors the SQL money rules', () => {
  const setup = () => {
    const db = seedDb();
    const billId = db.openBillByTable['table-12']!;
    return { db, bill: db.bills[billId]! };
  };

  it('reserves, replays idempotently, refuses overpay and stale versions', () => {
    const { db, bill } = setup();
    const total = bill.totalMinor;
    const a = reserve(db, { billId: bill.id, billVersion: 1, mode: 'custom', shareMinor: total - 10_000, tipMinor: 0, idempotencyKey: 'A' });
    const again = reserve(db, { billId: bill.id, billVersion: 1, mode: 'custom', shareMinor: total - 10_000, tipMinor: 0, idempotencyKey: 'A' });
    expect(again.id).toBe(a.id);
    expect(bill.reservedMinor).toBe(total - 10_000);
    expect(() => reserve(db, { billId: bill.id, billVersion: 1, mode: 'full', shareMinor: total, tipMinor: 0, idempotencyKey: 'B1' }))
      .toThrowError(PayError);
    try {
      reserve(db, { billId: bill.id, billVersion: 0, mode: 'custom', shareMinor: 1000, tipMinor: 0, idempotencyKey: 'B2' });
    } catch (e) {
      expect((e as PayError).code).toBe('BILL_CHANGED');
    }
  });

  it('a POS edit sheds the newest reservation and a duplicate capture is a no-op', () => {
    const { db, bill } = setup();
    const a = reserve(db, { billId: bill.id, billVersion: 1, mode: 'custom', shareMinor: 20_000, tipMinor: 2_000, idempotencyKey: 'A' });
    const left = bill.totalMinor - 20_000;
    const b = reserve(db, { billId: bill.id, billVersion: 1, mode: 'custom', shareMinor: left, tipMinor: 0, idempotencyKey: 'B' });
    // void the lemonades -> total drops, B (newest) must go
    applyItems(db, bill, bill.items.map((i) => (i.id === 'l3' ? { ...i, voided: true } : i)));
    expect(bill.version).toBe(2);
    expect(db.attempts[b.id]!.status).toBe('cancelled');
    expect(db.attempts[b.id]!.failureCode).toBe('BILL_CHANGED');
    expect(db.attempts[a.id]!.status).toBe('reserved');
    a.status = 'pending';
    if (recordEvent(db, 'evt_A')) capture(db, db.attempts[a.id]!, 'apple_pay');
    if (recordEvent(db, 'evt_A')) capture(db, db.attempts[a.id]!, 'apple_pay');
    expect(bill.paidMinor).toBe(20_000);
    expect(bill.reservedMinor).toBe(0);
    expect(bill.status).toBe('part_paid');
  });

  it('item claims cannot be double-paid', () => {
    const { db, bill } = setup();
    reserve(db, { billId: bill.id, billVersion: 1, mode: 'items', shareMinor: 7_480, tipMinor: 0, idempotencyKey: 'A', items: [{ itemId: 'l4', qty: 1, amountMinor: 7_480 }] });
    expect(() => reserve(db, { billId: bill.id, billVersion: 1, mode: 'items', shareMinor: 3_740, tipMinor: 0, idempotencyKey: 'B', items: [{ itemId: 'l4', qty: 0.5, amountMinor: 3_740 }] }))
      .toThrowError(/ITEM_UNAVAILABLE/);
  });

  it('paying the rest marks the bill paid and frees the table', () => {
    const { db, bill } = setup();
    const a = reserve(db, { billId: bill.id, billVersion: 1, mode: 'full', shareMinor: bill.totalMinor, tipMinor: 0, idempotencyKey: 'A' });
    capture(db, db.attempts[a.id]!, 'card');
    expect(bill.status).toBe('paid');
    expect(db.openBillByTable['table-12']).toBeUndefined();
    expect(db.attempts[a.id]!.receiptNo).toMatch(/^HLK-\d{6}$/);
  });
});
