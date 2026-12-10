import { describe, expect, it } from 'vitest';
import { inventoryCsv, planStockImport, type StockRow } from './inventoryCsv';

const rows: StockRow[] = [{ variant_id: 'v1', sku: 'HB-1KG', product: 'House blend', on_hand: 24, reserved: 3, low_stock_at: 3 }, { variant_id: 'v2', sku: 'MUG-WH', product: 'Mug, "white"', on_hand: 30, reserved: 0, low_stock_at: 5 }];
describe('inventory csv', () => {
  it('exports quoted cells', () => { const c = inventoryCsv(rows); expect(c).toContain('sku,product,on_hand,reserved,low_stock_at'); expect(c).toContain('"Mug, ""white"""'); });
  it('plans changes and reports problems without applying anything', () => {
    const p = planStockImport('sku,on_hand\nhb-1kg,30\nMUG-WH,30\nNOPE,5\nHB-1KG,1\nMUG-WH,-2\n', rows);
    expect(p.changes).toEqual([{ variant_id: 'v1', sku: 'HB-1KG', from: 24, to: 30, delta: 6 }]); expect(p.unchanged).toBe(1);
    expect(p.problems).toEqual([{ line: 4, problem: 'unknown_sku' }, { line: 5, problem: 'duplicate' }, { line: 6, problem: 'duplicate' }]);
  });
  it('a bad number and a missing column', () => {
    expect(planStockImport('sku,on_hand\nHB-1KG,abc\n', rows).problems).toEqual([{ line: 2, problem: 'bad_number' }]);
    expect(planStockImport('name,qty\nx,1\n', rows).changes).toEqual([]);
  });
});
