import { describe, expect, it } from 'vitest';
import { consumption, portionsLeft, stockStatus } from './stock';

describe('stock rules', () => {
  const hummus = [{ stockItemId: 'chickpeas', qty: 150 }, { stockItemId: 'tahini', qty: 30 }];
  it('portions left is limited by the scarcest ingredient', () => {
    expect(portionsLeft(hummus, { chickpeas: 1000, tahini: 100 })).toBe(3);
    expect(portionsLeft(hummus, { chickpeas: 100, tahini: 1000 })).toBe(0);
    expect(portionsLeft([], {})).toBe(Infinity);
  });
  it('consumption multiplies by quantity and merges repeated ingredients', () => {
    expect(consumption([...hummus, { stockItemId: 'tahini', qty: 5 }], 2)).toEqual({ chickpeas: 300, tahini: 70 });
  });
  it('status against the reorder level', () => {
    expect(stockStatus(0, 10)).toBe('out');
    expect(stockStatus(10, 10)).toBe('low');
    expect(stockStatus(11, 10)).toBe('ok');
  });
});
