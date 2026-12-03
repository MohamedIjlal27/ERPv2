import { describe, expect, it } from 'vitest';
import {
  cashVariance, changeDue, countTotal, discountAction, expectedCash, lineDiscountMinor, lineNetMinor, orderDiscountMinor,
  posAllowed, posCan, quickTenders, routeLines, ticketUrgency,
} from './pos';

describe('POS line maths', () => {
  const l = { unitMinor: 4200, qty: 2, discount: null, state: 'new' as const };
  it('discounts never exceed the line; void lines count zero', () => {
    expect(lineNetMinor(l)).toBe(8400);
    expect(lineDiscountMinor({ ...l, discount: { kind: 'pct', value: 1000, reason: 'regular' } })).toBe(840);
    expect(lineDiscountMinor({ ...l, discount: { kind: 'amount', value: 99_999, reason: 'x' } })).toBe(8400);
    expect(lineNetMinor({ ...l, discount: { kind: 'comp', value: 0, reason: 'burnt' } })).toBe(0);
    expect(lineNetMinor({ ...l, state: 'void' })).toBe(0);
    expect(orderDiscountMinor(10_000, { kind: 'pct', value: 1500 })).toBe(1500);
    expect(orderDiscountMinor(10_000, { kind: 'amount', value: 20_000 })).toBe(10_000);
  });
});

describe('POS approvals', () => {
  it('waiters void unsent lines alone, sent lines need a manager', () => {
    expect(posCan('waiter', 'line.void_unsent')).toBe(true);
    expect(posCan('waiter', 'line.void_sent')).toBe(false);
    expect(posAllowed('waiter', 'line.void_sent', 'manager')).toBe(true);
    expect(posAllowed('waiter', 'line.void_sent', 'cashier')).toBe(false);
  });
  it('discounts over 10%, fixed amounts and comps are large', () => {
    expect(discountAction({ kind: 'pct', value: 1000 })).toBe('discount.small');
    expect(discountAction({ kind: 'pct', value: 1500 })).toBe('discount.large');
    expect(discountAction({ kind: 'amount', value: 500 })).toBe('discount.large');
    expect(discountAction({ kind: 'comp', value: 0 })).toBe('discount.large');
    expect(posCan('cashier', 'discount.small')).toBe(true);
    expect(posCan('cashier', 'discount.large')).toBe(false);
  });
});

describe('kitchen routing', () => {
  const lines = [
    { id: 'a', station: 'kitchen' as const, course: 1, state: 'new' as const },
    { id: 'b', station: 'bar' as const, course: 1, state: 'new' as const },
    { id: 'c', station: 'kitchen' as const, course: 2, state: 'new' as const },
    { id: 'd', station: 'kitchen' as const, course: 1, state: 'sent' as const },
    { id: 'e', station: 'none' as const, course: 1, state: 'new' as const },
  ];
  it('splits by station, holds later courses until fired, skips sent and stationless lines', () => {
    expect(routeLines(lines, [])).toEqual([
      { station: 'bar', course: 1, lineIds: ['b'] },
      { station: 'kitchen', course: 1, lineIds: ['a'] },
    ]);
    expect(routeLines(lines, [2]).map((t) => t.lineIds)).toEqual([['b'], ['a'], ['c']]);
  });
  it('urgency by age', () => {
    expect(ticketUrgency(5 * 60_000)).toBe('ok');
    expect(ticketUrgency(9 * 60_000)).toBe('soon');
    expect(ticketUrgency(13 * 60_000)).toBe('late');
  });
});

describe('cash', () => {
  it('change and quick tenders', () => {
    expect(changeDue(7150, 10_000)).toBe(2850);
    expect(changeDue(7150, 5000)).toBeNull();
    expect(quickTenders(7150)).toEqual([7150, 7500, 8000, 10_000, 20_000]);
  });
  it('expected cash, variance and the counting sheet', () => {
    const moves = [
      { kind: 'float' as const, amountMinor: 50_000 }, { kind: 'sale' as const, amountMinor: 7150 },
      { kind: 'paid_out' as const, amountMinor: 2000 }, { kind: 'refund' as const, amountMinor: 1000 }, { kind: 'paid_in' as const, amountMinor: 500 },
    ];
    expect(expectedCash(moves)).toBe(54_650);
    expect(cashVariance(moves, 54_600)).toBe(-50);
    expect(countTotal({ '50000': 1, '2000': 2, '50': 3, '25': 1, bogus: 9 })).toBe(54_175);
  });
});
