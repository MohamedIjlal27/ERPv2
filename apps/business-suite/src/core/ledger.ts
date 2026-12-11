import { roundHalfEven } from './money';
import type { AccountType, BalanceSheet, LedgerAccount, ProfitLoss, Section, TrialRow, VatSummary } from '@/data/booksTypes';

/** One side of an entry, by the account's system key (the chart the app creates) or by id. */
export interface Posting { key?: string; account_id?: string; debit_fils?: number; credit_fils?: number; memo?: string }
export interface Entry { id: string; number: string; date: string; memo: string; source: string; lines: { account_id: string; debit_fils: number; credit_fils: number; memo: string }[] }

/** a paid order: money in, sales and output VAT, and the cost of what was sold when the cost is known. Cash on delivery lands in cash, everything else in the bank. */
export const orderPaidPosting = (o: { total_fils: number; net_fils: number; vat_fils: number; cod: boolean }, costFils: number): Posting[] => [
  { key: o.cod ? 'cash' : 'bank', debit_fils: o.total_fils }, { key: 'sales', credit_fils: o.net_fils }, { key: 'vat_output', credit_fils: o.vat_fils }, { key: 'cogs', debit_fils: costFils }, { key: 'inventory', credit_fils: costFils }];
/** a refund of `amount` (VAT included) on an order: sales returns and output VAT go down, money goes out */
export function refundPosting(amount: number, o: { total_fils: number; net_fils: number }): Posting[] {
  const net = roundHalfEven((amount * o.net_fils) / o.total_fils); return [{ key: 'sales_returns', debit_fils: net }, { key: 'vat_output', debit_fils: amount - net }, { key: 'bank', credit_fils: amount }];
}
export const receiptPosting = (value: number, vat: number): Posting[] => [{ key: 'inventory', debit_fils: value }, { key: 'vat_input', debit_fils: vat }, { key: 'payable', credit_fils: value + vat }];
export const supplierPaymentPosting = (amount: number, method: string): Posting[] => [{ key: 'payable', debit_fils: amount }, { key: method === 'cash' ? 'cash' : 'bank', credit_fils: amount }];

/** the amount for the k-th month (0-based): equal shares of cost minus salvage, the rounding left over in the last month */
export function depreciationAmount(cost: number, salvage: number, life: number, k: number): number {
  const dep = cost - salvage; if (k < 0 || k >= life) return 0; const base = Math.floor(dep / life); return k === life - 1 ? dep - base * (life - 1) : base;
}
export const acquisitionPosting = (cost: number, vat: number, from: string): Posting[] => [{ key: 'fixed_assets', debit_fils: cost }, { key: 'vat_input', debit_fils: vat }, { key: from, credit_fils: cost + vat }];
export const disposalPosting = (cost: number, accumulated: number, proceeds: number, to: string): Posting[] => { const nbv = cost - accumulated; return [{ key: to, debit_fils: proceeds }, { key: 'accum_depr', debit_fils: accumulated }, { key: 'asset_disposal', debit_fils: Math.max(nbv - proceeds, 0) }, { key: 'asset_disposal', credit_fils: Math.max(proceeds - nbv, 0) }, { key: 'fixed_assets', credit_fils: cost }]; };

/** zero lines are dropped; the rest must be debits or credits (not both) and balance */
export function checkPostings(lines: Posting[]): { ok: true; lines: Posting[] } | { ok: false; code: 'INVALID_INPUT' | 'UNBALANCED'; detail: string } {
  const kept = lines.filter((l) => (l.debit_fils ?? 0) !== 0 || (l.credit_fils ?? 0) !== 0); let d = 0, c = 0;
  for (const l of kept) { const dd = l.debit_fils ?? 0, cc = l.credit_fils ?? 0; if (!Number.isInteger(dd) || !Number.isInteger(cc) || dd < 0 || cc < 0 || (dd > 0) === (cc > 0)) return { ok: false, code: 'INVALID_INPUT', detail: 'amount' }; d += dd; c += cc; }
  if (kept.length < 2) return { ok: false, code: 'INVALID_INPUT', detail: 'lines' }; if (d !== c) return { ok: false, code: 'UNBALANCED', detail: String(d - c) };
  return { ok: true, lines: kept };
}

type Bal = { a: LedgerAccount; d: number; c: number };
function balances(accounts: LedgerAccount[], entries: Entry[], from: string | null, to: string): Bal[] {
  const m = new Map<string, Bal>(accounts.map((a) => [a.id, { a, d: 0, c: 0 }]));
  for (const e of entries) if ((!from || e.date >= from) && e.date <= to) for (const l of e.lines) { const b = m.get(l.account_id); if (b) { b.d += l.debit_fils; b.c += l.credit_fils; } }
  return [...m.values()].sort((x, y) => x.a.code.localeCompare(y.a.code));
}
const sec = (b: Bal, amount: number): Section => ({ code: b.a.code, name_en: b.a.name_en, name_ar: b.a.name_ar, amount_fils: amount });
const used = (b: Bal) => b.d + b.c > 0;
export const trialBalanceOf = (accounts: LedgerAccount[], entries: Entry[], asOf: string): TrialRow[] => balances(accounts, entries, null, asOf).filter(used).map((b) => ({ id: b.a.id, code: b.a.code, name_en: b.a.name_en, name_ar: b.a.name_ar, type: b.a.type, debit_fils: b.d, credit_fils: b.c }));
export function profitAndLossOf(accounts: LedgerAccount[], entries: Entry[], from: string, to: string): ProfitLoss {
  const b = balances(accounts, entries, from, to).filter(used); const income = b.filter((x) => x.a.type === 'income').map((x) => sec(x, x.c - x.d)); const expenses = b.filter((x) => x.a.type === 'expense').map((x) => sec(x, x.d - x.c));
  const i = income.reduce((s, x) => s + x.amount_fils, 0), e = expenses.reduce((s, x) => s + x.amount_fils, 0); return { income, expenses, income_fils: i, expenses_fils: e, profit_fils: i - e };
}
export function balanceSheetOf(accounts: LedgerAccount[], entries: Entry[], asOf: string): BalanceSheet {
  const b = balances(accounts, entries, null, asOf).filter(used); const of = (t: AccountType, sign: 1 | -1) => b.filter((x) => x.a.type === t).map((x) => sec(x, sign * (x.d - x.c)));
  const assets = of('asset', 1), liabilities = of('liability', -1), equity = of('equity', -1); const sum = (s: Section[]) => s.reduce((n, x) => n + x.amount_fils, 0);
  const earnings = b.filter((x) => x.a.type === 'income' || x.a.type === 'expense').reduce((n, x) => n + (x.c - x.d), 0);
  return { assets, liabilities, equity, assets_fils: sum(assets), liabilities_fils: sum(liabilities), equity_fils: sum(equity), earnings_fils: earnings, balanced: sum(assets) === sum(liabilities) + sum(equity) + earnings };
}
export function vatSummaryOf(accounts: LedgerAccount[], entries: Entry[], from: string, to: string, purchasesFils: number): VatSummary {
  const key = (k: string) => balances(accounts, entries, from, to).find((x) => x.a.system_key === k) ?? { d: 0, c: 0 };
  const out = key('vat_output'), inn = key('vat_input'), sales = key('sales'), ret = key('sales_returns');
  return { output_vat_fils: out.c - out.d, input_vat_fils: inn.d - inn.c, net_vat_fils: out.c - out.d - (inn.d - inn.c), sales_fils: sales.c - ret.d, purchases_fils: purchasesFils };
}
