import { describe, expect, it } from 'vitest';
import { parseBankCsv } from './bank';

describe('parseBankCsv', () => {
  it('reads one signed amount column, thousands separators and several date styles', () => {
    const r = parseBankCsv('Date,Description,Amount,Reference\n2026-12-01,Transfer in,"1,500.50",T1\n02/12/2026,Rent,-1200.00,\n03-12-2026,Fee,(25.00),');
    expect(r.errors).toEqual([]); expect(r.rows.map((x) => [x.date, x.amount_fils, x.reference])).toEqual([['2026-12-01', 150_050, 'T1'], ['2026-12-02', -120_000, ''], ['2026-12-03', -2_500, '']]);
  });
  it('reads separate paid-out and paid-in columns and semicolons', () => {
    const r = parseBankCsv('Date;Details;Debit;Credit\n2026-12-01;Supplier;300.00;\n2026-12-02;Customer;;450.00'); expect(r.rows.map((x) => x.amount_fils)).toEqual([-30_000, 45_000]);
  });
  it('reports bad rows by line and does not guess', () => {
    const r = parseBankCsv('Date,Description,Amount\n2026-13-40,x,5\n2026-12-01,y,abc\n2026-12-01,z,0\n2026-12-01,ok,5'); expect(r.errors).toEqual([{ line: 2, reason: 'date' }, { line: 3, reason: 'amount' }, { line: 4, reason: 'amount' }]); expect(r.rows).toHaveLength(1);
    expect(parseBankCsv('Foo,Bar\n1,2').errors[0]!.reason).toBe('columns'); expect(parseBankCsv('').errors[0]!.reason).toBe('no_rows');
  });
});
