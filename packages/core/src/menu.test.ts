import { describe, expect, it } from 'vitest';
import { canMoveOrder, priceLine, type PricedItem } from './menu';

const shakshuka: PricedItem = {
  id: 'i', priceMinor: 4200, available: true,
  groups: [
    { id: 'bread', min: 1, max: 1, modifiers: [{ id: 'sour', priceDeltaMinor: 0, available: true }, { id: 'gf', priceDeltaMinor: 500, available: true }] },
    { id: 'extra', min: 0, max: 2, modifiers: [{ id: 'feta', priceDeltaMinor: 600, available: true }, { id: 'avo', priceDeltaMinor: 900, available: false }, { id: 'sujuk', priceDeltaMinor: 1100, available: true }] },
  ],
};

describe('menu pricing', () => {
  it('prices base + modifiers × qty', () => {
    expect(priceLine(shakshuka, ['gf', 'feta'], 2)).toEqual({ ok: true, unitMinor: 5300, totalMinor: 10600 });
  });
  it('enforces required groups, max picks, availability and qty', () => {
    const r = priceLine(shakshuka, ['feta', 'sujuk', 'avo'], 0);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const codes = r.errors.map((e) => e.code).sort();
      expect(codes).toEqual(['BAD_QTY', 'GROUP_MAX', 'GROUP_MIN', 'MODIFIER_UNAVAILABLE']);
    }
    expect(priceLine({ ...shakshuka, available: false }, ['sour'], 1).ok).toBe(false);
    expect(priceLine(shakshuka, ['sour', 'nope'], 1).ok).toBe(false);
  });
  it('follows the order state machine', () => {
    expect(canMoveOrder('placed', 'accepted')).toBe(true);
    expect(canMoveOrder('served', 'rejected')).toBe(false);
    expect(canMoveOrder('preparing', 'rejected')).toBe(false);
  });
});
