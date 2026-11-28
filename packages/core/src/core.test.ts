import { describe, expect, it } from 'vitest';
import {
  canTransition,
  computeTotals,
  customShare,
  equalShare,
  formatMoney,
  fullShare,
  itemsShare,
  mulBp,
  normalizeDigits,
  parseAmountToMinor,
  remainingMinor,
  roundHalfEven,
  spokenMoney,
  statusFor,
  tipOptions,
  vatIncluded,
  type Bill,
  type BillItem,
} from './index';

const item = (id: string, qty: number, unit: number, claimed = 0): BillItem => ({
  id, name: id, qty, unitPriceMinor: unit, lineTotalMinor: qty * unit, modifiers: [], voided: false, claimedQty: claimed,
});

describe('money', () => {
  it('rounds half to even', () => {
    expect([0.5, 1.5, 2.5, 2.4, 2.6, -0.5].map(roundHalfEven)).toEqual([0, 2, 2, 2, 3, 0]);
  });
  it('multiplies basis points', () => {
    expect(mulBp(19470, 1500)).toBe(2920); // 2920.5 -> 2920 (even)
    expect(mulBp(10000, 1000)).toBe(1000);
  });
  it('parses Western and Arabic-Indic amounts', () => {
    expect(parseAmountToMinor('120')).toBe(12000);
    expect(parseAmountToMinor('120.5')).toBe(12050);
    expect(parseAmountToMinor('١٢٠٫٥٠')).toBe(12050);
    expect(parseAmountToMinor('۱۲۰')).toBe(12000);
    expect(parseAmountToMinor('1,200.00')).toBe(120000);
    expect(parseAmountToMinor('12.345')).toBeNull();
    expect(parseAmountToMinor('abc')).toBeNull();
    expect(parseAmountToMinor('')).toBeNull();
    expect(normalizeDigits('٣٤')).toBe('34');
  });
  it('formats AED in both languages with an isolate', () => {
    const en = formatMoney(12050);
    expect(en.startsWith('⁨') && en.endsWith('⁩')).toBe(true);
    expect(en).toContain('120.50');
    expect(en).toContain('AED');
    expect(formatMoney(12050, { locale: 'ar', digits: 'arab', isolate: false })).toMatch(/١٢٠/);
  });
  it('speaks money', () => {
    expect(spokenMoney(12050)).toBe('120 dirhams and 50 fils');
    expect(spokenMoney(100)).toBe('1 dirham');
    expect(spokenMoney(12050, 'ar')).toBe('120 درهم و50 فلس');
  });
});

describe('VAT and totals', () => {
  it('extracts VAT from an inclusive price', () => {
    expect(vatIncluded(10500, 500)).toBe(500);
    expect(vatIncluded(32450, 500)).toBe(1545);
  });
  it('computes inclusive totals with a 10% service charge', () => {
    const t = computeTotals([item('a', 2, 4200), item('b', 1, 14500), item('c', 3, 2200)],
      [{ code: 'service', label: { en: 'Service' }, rateBp: 1000, vatable: true }], { rateBp: 500, pricesIncludeVat: true });
    expect(t.subtotalMinor).toBe(29500);
    expect(t.chargesMinor).toBe(2950);
    expect(t.totalMinor).toBe(32450);
    expect(t.vatMinor).toBe(1545);
  });
  it('adds VAT for exclusive pricing and ignores voided lines', () => {
    const t = computeTotals([item('a', 1, 10000), { ...item('x', 1, 99999), voided: true }], [], { rateBp: 500, pricesIncludeVat: false });
    expect(t.totalMinor).toBe(10500);
    expect(t.vatMinor).toBe(500);
  });
  it('derives status and remaining', () => {
    expect(statusFor(1000, 0)).toBe('open');
    expect(statusFor(1000, 400)).toBe('part_paid');
    expect(statusFor(1000, 1000)).toBe('paid');
    expect(statusFor(1000, 1200)).toBe('needs_attention');
    expect(remainingMinor({ totalMinor: 1000, paidMinor: 300, reservedMinor: 200 })).toBe(500);
  });
});

describe('splits', () => {
  it('full pays what is left', () => {
    expect(fullShare(500)).toEqual({ ok: true, shareMinor: 500 });
    expect(fullShare(0)).toEqual({ ok: false, error: { code: 'NOTHING_TO_PAY' } });
  });
  it('equal split closes the bill exactly over N payers', () => {
    const total = 10001; // 100.01 AED between 3
    let remaining = total;
    const paid: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = equalShare(total, remaining, 3, 1);
      if (!r.ok) throw new Error('unexpected');
      paid.push(r.shareMinor);
      remaining -= r.shareMinor;
    }
    expect(paid).toEqual([3333, 3333, 3335]);
    expect(remaining).toBe(0);
  });
  it('equal split rejects bad input and caps to remaining', () => {
    expect(equalShare(1000, 1000, 2, 3).ok).toBe(false);
    expect(equalShare(1000, 1000, 0, 1).ok).toBe(false);
    expect(equalShare(1000, 300, 2, 1)).toEqual({ ok: true, shareMinor: 300 });
  });
  it('item split carries charges pro rata and closes on the last claim', () => {
    const items = [item('a', 2, 4200), item('b', 1, 14500), item('c', 3, 2200)];
    const t = computeTotals(items, [{ code: 's', label: { en: 's' }, rateBp: 1000, vatable: true }], { rateBp: 500, pricesIncludeVat: true });
    const bill = { items, ...t };
    const a = itemsShare(bill, t.totalMinor, [{ itemId: 'b', qty: 1 }]);
    expect(a.result).toEqual({ ok: true, shareMinor: 15950 }); // 145 + 10%
    // second guest claims everything else
    const after = { ...bill, items: items.map((i) => (i.id === 'b' ? { ...i, claimedQty: 1 } : i)) };
    const b = itemsShare(after, t.totalMinor - 15950, [{ itemId: 'a', qty: 2 }, { itemId: 'c', qty: 3 }]);
    expect(b.result).toEqual({ ok: true, shareMinor: t.totalMinor - 15950 });
  });
  it('item split handles a shared dish and refuses double claims', () => {
    const items = [item('mezze', 1, 9000)];
    const bill = { items, subtotalMinor: 9000, chargesMinor: 0, discountMinor: 0, totalMinor: 9000 };
    const third = itemsShare(bill, 9000, [{ itemId: 'mezze', qty: 1 / 3 }]);
    expect(third.result).toEqual({ ok: true, shareMinor: 3000 });
    const claimed = { ...bill, items: [{ ...items[0]!, claimedQty: 1 }] };
    expect(itemsShare(claimed, 9000, [{ itemId: 'mezze', qty: 0.5 }]).result).toEqual({ ok: false, error: { code: 'ITEM_UNAVAILABLE', itemId: 'mezze' } });
  });
  it('custom amount respects remaining and the minimum', () => {
    expect(customShare(600, 500, 100)).toEqual({ ok: false, error: { code: 'EXCEEDS_REMAINING', maxMinor: 500 } });
    expect(customShare(50, 500, 100)).toEqual({ ok: false, error: { code: 'BELOW_MINIMUM', minMinor: 100 } });
    expect(customShare(30, 30, 100)).toEqual({ ok: true, shareMinor: 30 }); // tiny remainder is payable
  });
});

describe('payments', () => {
  it('follows the attempt state machine', () => {
    expect(canTransition('reserved', 'pending')).toBe(true);
    expect(canTransition('pending', 'captured')).toBe(true);
    expect(canTransition('captured', 'failed')).toBe(false);
    expect(canTransition('expired', 'captured')).toBe(true); // late capture
    expect(canTransition('failed', 'captured')).toBe(false);
  });
  it('computes tip options', () => {
    expect(tipOptions(19470, [1000, 1500, 2000]).map((t) => t.amountMinor)).toEqual([1947, 2920, 3894]);
  });
});

export type _BillUsed = Bill;
