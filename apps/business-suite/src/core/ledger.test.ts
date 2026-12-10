import { describe, expect, it } from 'vitest';
import type { LedgerAccount } from '@/data/booksTypes';
import { balanceSheetOf, checkPostings, orderPaidPosting, profitAndLossOf, receiptPosting, refundPosting, supplierPaymentPosting, trialBalanceOf, vatSummaryOf, type Entry, type Posting } from './ledger';

const A = (code: string, key: string, type: LedgerAccount['type']): LedgerAccount => ({ id: key, code, name_en: key, name_ar: '', type, system_key: key, active: true });
const accounts = [A('1000', 'cash', 'asset'), A('1010', 'bank', 'asset'), A('1300', 'inventory', 'asset'), A('1400', 'vat_input', 'asset'), A('2000', 'payable', 'liability'), A('2100', 'vat_output', 'liability'), A('3000', 'equity', 'equity'), A('4000', 'sales', 'income'), A('4900', 'sales_returns', 'income'), A('5000', 'cogs', 'expense')];
const entry = (n: string, date: string, ps: Posting[]): Entry => ({ id: n, number: n, date, memo: '', source: 'x', lines: ps.filter((p) => (p.debit_fils ?? 0) + (p.credit_fils ?? 0) > 0).map((p) => ({ account_id: p.key!, debit_fils: p.debit_fils ?? 0, credit_fils: p.credit_fils ?? 0, memo: '' })) });
describe('posting rules (same numbers as the database tests)', () => {
  it('a paid online order: bank in, sales and VAT out, cost of sales', () => {
    const p = orderPaidPosting({ total_fils: 12600, net_fils: 12000, vat_fils: 600, cod: false }, 6000); expect(checkPostings(p).ok).toBe(true);
    expect(p.find((x) => x.key === 'bank')!.debit_fils).toBe(12600); expect(p.find((x) => x.key === 'vat_output')!.credit_fils).toBe(600); expect(orderPaidPosting({ total_fils: 1, net_fils: 1, vat_fils: 0, cod: true }, 0)[0]!.key).toBe('cash');
  });
  it('a refund splits net and VAT in the order\'s proportion and balances', () => { const p = refundPosting(6300, { total_fils: 12600, net_fils: 12000 }); expect(p).toEqual([{ key: 'sales_returns', debit_fils: 6000 }, { key: 'vat_output', debit_fils: 300 }, { key: 'bank', credit_fils: 6300 }]); expect(checkPostings(p).ok).toBe(true); });
  it('goods received and a supplier payment', () => { expect(receiptPosting(50000, 2500).find((x) => x.key === 'payable')!.credit_fils).toBe(52500); expect(checkPostings(receiptPosting(50000, 2500)).ok).toBe(true); expect(supplierPaymentPosting(100, 'cash')[1]!.key).toBe('cash'); expect(supplierPaymentPosting(100, 'cheque')[1]!.key).toBe('bank'); });
  it('postings are checked: zero lines dropped, both sides refused, unbalanced refused', () => {
    expect(checkPostings([{ key: 'a', debit_fils: 5 }, { key: 'b', credit_fils: 5 }, { key: 'c', debit_fils: 0 }]).ok).toBe(true);
    expect(checkPostings([{ key: 'a', debit_fils: 5, credit_fils: 5 }, { key: 'b', credit_fils: 0 }])).toMatchObject({ ok: false, code: 'INVALID_INPUT' }); expect(checkPostings([{ key: 'a', debit_fils: 5 }, { key: 'b', credit_fils: 4 }])).toMatchObject({ ok: false, code: 'UNBALANCED' }); expect(checkPostings([{ key: 'a', debit_fils: 5 }])).toMatchObject({ ok: false });
  });
});
describe('reports', () => {
  const entries = [entry('1', '2027-01-02', [{ key: 'bank', debit_fils: 1_000_000 }, { key: 'equity', credit_fils: 1_000_000 }]), entry('2', '2027-01-05', orderPaidPosting({ total_fils: 12600, net_fils: 12000, vat_fils: 600, cod: false }, 6000)), entry('3', '2027-01-06', receiptPosting(50000, 2500)), entry('4', '2027-02-01', refundPosting(6300, { total_fils: 12600, net_fils: 12000 }))];
  it('trial balance: debits equal credits', () => { const t = trialBalanceOf(accounts, entries, '2027-12-31'); expect(t.reduce((s, r) => s + r.debit_fils, 0)).toBe(t.reduce((s, r) => s + r.credit_fils, 0)); expect(trialBalanceOf(accounts, entries, '2027-01-03').map((r) => r.code)).toEqual(['1010', '3000']); });
  it('profit and loss for a period', () => { const p = profitAndLossOf(accounts, entries, '2027-01-01', '2027-01-31'); expect([p.income_fils, p.expenses_fils, p.profit_fils]).toEqual([12000, 6000, 6000]); expect(profitAndLossOf(accounts, entries, '2027-01-01', '2027-02-28').profit_fils).toBe(0); });
  it('balance sheet balances, with the profit shown as earnings', () => { const b = balanceSheetOf(accounts, entries, '2027-01-31'); expect(b.balanced).toBe(true); expect(b.earnings_fils).toBe(6000); expect(b.liabilities_fils).toBe(600 + 52500); });
  it('VAT: output on sales less returns, input on purchases, net payable', () => { const v = vatSummaryOf(accounts, entries, '2027-01-01', '2027-02-28', 50000); expect([v.output_vat_fils, v.input_vat_fils, v.net_vat_fils, v.sales_fils]).toEqual([300, 2500, -2200, 6000]); });
});
