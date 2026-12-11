import { dubaiDate } from '@kit/dates';
import { acquisitionPosting, disposalPosting, balanceSheetOf, checkPostings, orderPaidPosting, profitAndLossOf, receiptPosting, refundPosting, supplierPaymentPosting, trialBalanceOf, vatSummaryOf, type Entry, type Posting } from '@/core/ledger';
import { roundHalfEven } from '@/core/money';
import { ApiError } from '../types';
import type { AccountingApi, AccountType, Bom, BomLine, Campaign, MarketingApi, Project, ProjectsApi, ProjectSummary, ProjectTask, TimeEntry, JournalEntry, ManufacturingApi, ProductionOrder, JournalLine, LedgerAccount, PoInput, PurchaseLine, PurchaseOrder, PurchasingApi, Supplier, SupplierPayment } from '../booksTypes';
import { hrHost, marketingFeed, marketingWithdraw, notifyChange } from './index';
import { assetFeed } from './assets';
import { invoiceFeed } from './invoicing';
import { payrollFeed } from './hr';
import { freeStock, ledgerFeed, moveStock, receiveStock, setVariantCost, shopVariants } from './shop';

const KEY = 'bs:fake:books:v1';
interface Receipt { id: string; order_id: string; at: string; value_fils: number; vat_fils: number }
interface Manual { id: string; at: string; date: string; memo: string; source: 'manual' | 'reversal'; reverses: string | null; lines: { account_id: string; debit_fils: number; credit_fils: number; memo: string }[] }
interface Db { v: 1; seq: number; campaigns: Campaign[]; sends: { campaign_id: string; type: 'lead' | 'contact'; id: string; email: string; token: string; unsub: boolean }[]; projects: Project[]; ptasks: ProjectTask[]; times: TimeEntry[]; boms: Bom[]; bomLines: BomLine[]; prod: ProductionOrder[]; suppliers: Supplier[]; orders: PurchaseOrder[]; lines: PurchaseLine[]; payments: (SupplierPayment & { at: string })[]; receipts: Receipt[]; manual: Manual[]; accounts: LedgerAccount[]; locked: string | null }
const CHART: [string, string, string, string, AccountType, string | null][] = [['1000', 'Cash on hand', 'النقد في الصندوق', 'cash', 'asset', 'cash'], ['1010', 'Bank', 'البنك', 'bank', 'asset', 'bank'], ['1100', 'Accounts receivable', 'الذمم المدينة', 'receivable', 'asset', 'receivable'], ['1300', 'Inventory', 'المخزون', 'inventory', 'asset', 'inventory'],
  ['1400', 'VAT recoverable (input)', 'ضريبة القيمة المضافة المستردة', 'vat_input', 'asset', 'vat_input'], ['2000', 'Accounts payable', 'الذمم الدائنة', 'payable', 'liability', 'payable'], ['2100', 'VAT payable (output)', 'ضريبة القيمة المضافة المستحقة', 'vat_output', 'liability', 'vat_output'],
  ['3000', 'Owner\'s equity', 'حقوق الملاك', 'equity', 'equity', 'equity'], ['3100', 'Retained earnings', 'الأرباح المحتجزة', 'retained', 'equity', 'retained'], ['4000', 'Sales', 'المبيعات', 'sales', 'income', 'sales'], ['4900', 'Sales returns', 'مرتجعات المبيعات', 'sales_returns', 'income', 'sales_returns'],
  ['5000', 'Cost of goods sold', 'تكلفة البضاعة المباعة', 'cogs', 'expense', 'cogs'], ['6000', 'Operating expenses', 'المصروفات التشغيلية', 'opex', 'expense', 'opex'], ['6100', 'Bank charges', 'رسوم بنكية', 'bank_charges', 'expense', null],
  ['2200', 'Salaries payable', 'الرواتب المستحقة', 'salaries_payable', 'liability', 'salaries_payable'], ['2210', 'Employee deductions payable', 'خصومات الموظفين المستحقة', 'deductions_payable', 'liability', 'deductions_payable'], ['6200', 'Salaries and wages', 'الرواتب والأجور', 'salaries', 'expense', 'salaries'],
  ['1500', 'Fixed assets', 'الأصول الثابتة', 'fixed_assets', 'asset', 'fixed_assets'], ['1590', 'Accumulated depreciation', 'مجمع الإهلاك', 'accum_depr', 'asset', 'accum_depr'], ['6400', 'Depreciation expense', 'مصروف الإهلاك', 'depreciation', 'expense', 'depreciation'], ['4800', 'Gain or loss on asset disposal', 'ربح أو خسارة بيع الأصول', 'asset_disposal', 'income', 'asset_disposal']];
const seedDb = (): Db => ({ v: 1, seq: 0, campaigns: [], sends: [], projects: [], ptasks: [], times: [], boms: [], bomLines: [], prod: [], suppliers: [{ id: 'su-1', name: 'Gulf Beans Trading', trn: '100123456700003', email: 'sales@gulfbeans.example', phone: '+97141234567', address: 'Dubai, Al Quoz', payment_days: 45, note: '', active: true, version: 1 }], orders: [], lines: [], payments: [], receipts: [], manual: [],
  accounts: CHART.map(([code, name_en, name_ar, id, type, system_key]) => ({ id: `acc-${id}`, code, name_en, name_ar, type, system_key, active: true })), locked: null });
let db: Db = load();
function load(): Db { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 1) { for (const [code, name_en, name_ar, id, type, system_key] of CHART) if (system_key && !p.accounts.some((a) => a.system_key === system_key)) { let c = Number(code); while (p.accounts.some((a) => a.code === String(c))) c++; p.accounts.push({ id: `acc-${id}`, code: String(c), name_en, name_ar, type, system_key, active: true }); } return p; } } } catch { /* fresh */ } return seedDb(); }
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
export function resetBooks(_now = new Date()) { db = seedDb(); save(); }
const clone = <T,>(x: T): T => structuredClone(x);
const nid = (p: string) => `${p}-${Date.now().toString(36)}${++db.seq}`;
const who = () => hrHost();
const need = (ok: boolean) => { if (!ok) throw new ApiError('FORBIDDEN'); };
const today = () => dubaiDate(new Date());
const vat5 = (n: number) => roundHalfEven((n * 5) / 100);

export const fakePurchasing: PurchasingApi = {
  async me() { const h = who(); return { canRead: h.can('purchasing', 'read'), canCreate: h.can('purchasing', 'create'), canEdit: h.can('purchasing', 'edit'), canReceive: h.can('purchasing', 'receive'), canPay: h.can('purchasing', 'pay') }; },
  async suppliers() { need(who().can('purchasing', 'read')); return clone([...db.suppliers].sort((a, b) => a.name.localeCompare(b.name))); },
  async saveSupplier(id, patch) {
    const h = who(); need(h.can('purchasing', id ? 'edit' : 'create')); const next = { ...(id ? db.suppliers.find((s) => s.id === id) : { name: '', trn: '', email: '', phone: '', address: '', payment_days: 30, note: '', active: true, version: 0 }), ...patch } as Supplier; if (id && !db.suppliers.some((s) => s.id === id)) throw new ApiError('NOT_FOUND');
    if (!next.name.trim() || next.name.length > 120 || (next.trn && !/^\d{15}$/.test(next.trn)) || (next.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next.email)) || (next.phone && !/^\+?[0-9 ()-]{7,20}$/.test(next.phone)) || !Number.isInteger(next.payment_days) || next.payment_days < 0 || next.payment_days > 365) throw new ApiError('INVALID_INPUT', 'values');
    if (db.suppliers.some((s) => s.name.trim().toLowerCase() === next.name.trim().toLowerCase() && s.id !== id)) throw new ApiError('DUPLICATE_NAME');
    next.name = next.name.trim(); next.version += 1; if (!id) { next.id = nid('su'); db.suppliers.push(next); } else Object.assign(db.suppliers.find((s) => s.id === id)!, next); h.audit(id ? 'update' : 'create', 'supplier', next.id); save(); return next.id;
  },
  async orders() { need(who().can('purchasing', 'read')); return clone([...db.orders].sort((a, b) => b.number.localeCompare(a.number))); },
  async lines(orderId) { need(who().can('purchasing', 'read')); return clone(db.lines.filter((l) => l.order_id === orderId)); },
  async payments(orderId) { need(who().can('purchasing', 'read')); return clone(db.payments.filter((p) => p.order_id === orderId).map(({ at: _a, ...p }) => p)); },
  async variants() { need(who().can('purchasing', 'read')); return shopVariants(); },
  async saveOrder(id, input: PoInput, version) {
    const h = who(); need(h.can('purchasing', id ? 'edit' : 'create')); let o = id ? db.orders.find((x) => x.id === id) : undefined; if (id && !o) throw new ApiError('NOT_FOUND');
    if (o && o.status !== 'draft') throw new ApiError('LOCKED'); if (o && version !== undefined && o.version !== version) throw new ApiError('STALE_VERSION');
    const sup = input.supplier_id ?? o?.supplier_id; if (!sup || !db.suppliers.some((s) => s.id === sup && s.active)) throw new ApiError('INVALID_INPUT', 'supplier_id');
    if (input.lines) { if (input.lines.length < 1 || input.lines.length > 100) throw new ApiError('INVALID_INPUT', 'lines'); const vs = shopVariants(); for (const l of input.lines) { if (!vs.some((v) => v.id === l.variant_id)) throw new ApiError('INVALID_INPUT', 'variant_id'); if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 100000 || !Number.isInteger(l.unit_cost_fils) || l.unit_cost_fils < 0 || l.unit_cost_fils > 1_000_000_000) throw new ApiError('INVALID_INPUT', 'lines'); } }
    if (!o) { const year = new Date().getFullYear(); const n = db.orders.filter((x) => x.number.startsWith(`PO-${year}-`)).length + 1; o = { id: nid('po'), number: `PO-${year}-${String(n).padStart(6, '0')}`, supplier_id: sup, status: 'draft', expected_on: null, note: '', subtotal_fils: 0, vat_fils: 0, total_fils: 0, received_value_fils: 0, paid_fils: 0, version: 0, created_at: new Date().toISOString() }; db.orders.push(o); }
    o.supplier_id = sup; if (input.expected_on !== undefined) o.expected_on = input.expected_on; if (input.note !== undefined) o.note = input.note;
    if (input.lines) { db.lines = db.lines.filter((l) => l.order_id !== o!.id); const vs = shopVariants(); let sub = 0; for (const l of input.lines) { const v = vs.find((x) => x.id === l.variant_id)!; db.lines.push({ id: nid('pl'), order_id: o.id, variant_id: v.id, sku: v.sku, name: v.product, qty: l.qty, unit_cost_fils: l.unit_cost_fils, received: 0 }); sub += l.qty * l.unit_cost_fils; } o.subtotal_fils = sub; o.vat_fils = vat5(sub); o.total_fils = sub + o.vat_fils; }
    o.version += 1; h.audit(id ? 'update' : 'create', 'purchase_order', o.id); save(); return o.id;
  },
  async setStatus(id, to, version) {
    need(who().can('purchasing', 'edit')); const o = db.orders.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); if (o.version !== version) throw new ApiError('STALE_VERSION');
    if (!((o.status === 'draft' && (to === 'sent' || to === 'cancelled')) || (o.status === 'sent' && to === 'cancelled'))) throw new ApiError('INVALID_TRANSITION', `${o.status}->${to}`); if (to === 'sent' && !db.lines.some((l) => l.order_id === id)) throw new ApiError('NO_LINES');
    o.status = to; o.version++; save();
  },
  async receive(id, lines) {
    need(who().can('purchasing', 'receive')); const o = db.orders.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); if (o.status !== 'sent' && o.status !== 'partial') throw new ApiError('INVALID_STATE', o.status);
    if (!Array.isArray(lines) || lines.length < 1 || lines.length > 100) throw new ApiError('INVALID_INPUT', 'lines'); let value = 0;
    for (const x of lines) { const l = db.lines.find((y) => y.id === x.line_id && y.order_id === id); if (!l) throw new ApiError('INVALID_INPUT', 'line_id'); if (!Number.isInteger(x.qty) || x.qty < 1 || x.qty > l.qty - l.received) throw new ApiError('INVALID_INPUT', 'qty'); }
    for (const x of lines) { const l = db.lines.find((y) => y.id === x.line_id)!; l.received += x.qty; value += x.qty * l.unit_cost_fils; receiveStock(l.variant_id, x.qty, o.number, l.unit_cost_fils); }
    const vat = vat5(value); db.receipts.push({ id: nid('rc'), order_id: id, at: new Date().toISOString(), value_fils: value, vat_fils: vat }); o.received_value_fils += value + vat; o.status = db.lines.filter((l) => l.order_id === id).every((l) => l.received === l.qty) ? 'received' : 'partial'; o.version++; save();
  },
  async pay(id, amount, method, ref, paidOn) {
    const h = who(); need(h.can('purchasing', 'pay')); const o = db.orders.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); if (o.received_value_fils === 0) throw new ApiError('NOTHING_RECEIVED');
    if (!Number.isInteger(amount) || amount < 1 || amount > o.received_value_fils - o.paid_fils) throw new ApiError('INVALID_AMOUNT', String(o.received_value_fils - o.paid_fils)); if (!['bank', 'cash', 'cheque'].includes(method) || ref.length > 100) throw new ApiError('INVALID_INPUT', 'values');
    db.payments.push({ id: nid('sp'), order_id: id, amount_fils: amount, paid_on: paidOn ?? today(), method, ref, at: new Date().toISOString() }); o.paid_fils += amount; o.version++; h.audit('create', 'supplier_payment', id); save();
  },
};

// ---------------------------------------------------------------- accounting: automatic entries are derived from the shop and purchasing records, so the demo can never disagree with them
const acc = (key: string) => db.accounts.find((a) => a.system_key === key)!.id;
function derive(): (Entry & { at: string; reverses: string | null; kind: JournalEntry['source'] })[] {
  const out: (Entry & { at: string; reverses: string | null; kind: JournalEntry['source'] })[] = []; const feed = ledgerFeed();
  const lines = (ps: Posting[]) => { const c = checkPostings(ps); return (c.ok ? c.lines : []).map((l) => ({ account_id: l.account_id ?? acc(l.key!), debit_fils: l.debit_fils ?? 0, credit_fils: l.credit_fils ?? 0, memo: '' })); };
  for (const o of feed.orders) if (o.payment_status === 'paid' && o.paid_at) out.push({ id: `order:${o.id}`, number: '', date: dubaiDate(new Date(o.paid_at)), memo: `Order ${o.number}`, source: 'order', kind: 'order', at: o.paid_at, reverses: null, lines: lines(orderPaidPosting({ total_fils: o.total_fils, net_fils: o.net_fils, vat_fils: o.vat_fils, cod: o.cod }, o.cost_fils)) });
  for (const o of feed.orders) { let done = 0; for (const e of feed.events.filter((x) => x.order_id === o.id).sort((a, b) => a.at.localeCompare(b.at))) { const amt = e.kind === 'refunded' ? o.total_fils - done : Number(/^(\d+) fils/.exec(e.note)?.[1] ?? 0); if (amt > 0) { done += amt; out.push({ id: `refund:${e.id}`, number: '', date: dubaiDate(new Date(e.at)), memo: `Refund ${o.number}`, source: 'refund', kind: 'refund', at: e.at, reverses: null, lines: lines(refundPosting(amt, o)) }); } } }
  for (const r of db.receipts) out.push({ id: `receipt:${r.id}`, number: '', date: dubaiDate(new Date(r.at)), memo: `Goods received ${db.orders.find((o) => o.id === r.order_id)?.number ?? ''}`, source: 'receipt', kind: 'receipt', at: r.at, reverses: null, lines: lines(receiptPosting(r.value_fils, r.vat_fils)) });
  for (const p of db.payments) out.push({ id: `supplier_payment:${p.id}`, number: '', date: p.paid_on, memo: `Supplier payment ${db.orders.find((o) => o.id === p.order_id)?.number ?? ''}`, source: 'supplier_payment', kind: 'supplier_payment', at: p.at, reverses: null, lines: lines(supplierPaymentPosting(p.amount_fils, p.method)) });
  for (const p of payrollFeed()) {
    const end = new Date(Date.UTC(Number(p.month.slice(0, 4)), Number(p.month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    if (p.gross_fils > 0) out.push({ id: `payroll:${p.id}`, number: '', date: end, memo: `Payroll ${p.month.slice(0, 7)}`, source: 'payroll', kind: 'payroll', at: `${end}T23:59:00.000Z`, reverses: null, lines: lines([{ key: 'salaries', debit_fils: p.gross_fils }, { key: 'salaries_payable', credit_fils: p.gross_fils - p.deductions_fils }, { key: 'deductions_payable', credit_fils: p.deductions_fils }]) });
    if (p.paid_at && p.gross_fils - p.deductions_fils > 0) out.push({ id: `payroll_payment:${p.id}`, number: '', date: dubaiDate(new Date(p.paid_at)), memo: `Salaries paid ${p.month.slice(0, 7)}`, source: 'payroll_payment', kind: 'payroll_payment', at: p.paid_at, reverses: null, lines: lines([{ key: 'salaries_payable', debit_fils: p.gross_fils - p.deductions_fils }, { key: 'bank', credit_fils: p.gross_fils - p.deductions_fils }]) });
  }
  const af = assetFeed();
  for (const p of af.purchases) out.push({ id: `asset_purchase:${p.id}`, number: '', date: p.date, memo: `Asset ${p.number}`, source: 'asset_purchase', kind: 'asset_purchase', at: p.at, reverses: null, lines: lines(acquisitionPosting(p.cost_fils, p.vat_fils, p.from)) });
  for (const d of af.depreciation) out.push({ id: `depreciation:${d.month}`, number: '', date: d.date, memo: `Depreciation ${d.month.slice(0, 7)}`, source: 'depreciation', kind: 'depreciation', at: `${d.date}T23:59:00.000Z`, reverses: null, lines: lines([{ key: 'depreciation', debit_fils: d.total_fils }, { key: 'accum_depr', credit_fils: d.total_fils }]) });
  for (const x of af.disposals) out.push({ id: `asset_disposal:${x.id}`, number: '', date: x.date, memo: `Disposal ${x.number}`, source: 'asset_disposal', kind: 'asset_disposal', at: `${x.date}T12:00:00.000Z`, reverses: null, lines: lines(disposalPosting(x.cost_fils, x.accumulated_fils, x.proceeds_fils, x.to)) });
  const inv = invoiceFeed();
  for (const i of inv.issued) out.push({ id: `invoice:${i.id}`, number: '', date: i.date, memo: `Invoice ${i.number} ${i.customer}`, source: 'invoice', kind: 'invoice', at: `${i.date}T08:00:00.000Z`, reverses: null, lines: lines([{ key: 'receivable', debit_fils: i.total_fils }, { key: 'sales', credit_fils: i.subtotal_fils }, { key: 'vat_output', credit_fils: i.vat_fils }]) });
  for (const p of inv.payments) out.push({ id: `invoice_payment:${p.id}`, number: '', date: p.date, memo: `Receipt ${p.number}`, source: 'invoice_payment', kind: 'invoice_payment', at: p.at, reverses: null, lines: lines([{ key: p.method === 'cash' ? 'cash' : 'bank', debit_fils: p.amount_fils }, { key: 'receivable', credit_fils: p.amount_fils }]) });
  for (const c of inv.credits) out.push({ id: `credit_note:${c.id}`, number: '', date: c.date, memo: `Credit note ${c.number}`, source: 'credit_note', kind: 'credit_note', at: `${c.date}T09:00:00.000Z`, reverses: null, lines: lines([{ key: 'sales', debit_fils: c.net_fils }, { key: 'vat_output', debit_fils: c.vat_fils }, { key: 'receivable', credit_fils: c.total_fils }]) });
  for (const v of inv.voided) out.push({ id: `invoice_void:${v.id}`, number: '', date: v.date, memo: `Void ${v.number}`, source: 'reversal', kind: 'reversal', at: `${v.date}T20:00:00.000Z`, reverses: `invoice:${v.id}`, lines: lines([{ key: 'receivable', credit_fils: v.total_fils }, { key: 'sales', debit_fils: v.subtotal_fils }, { key: 'vat_output', debit_fils: v.vat_fils }]) });
  for (const m of db.manual) out.push({ id: m.id, number: '', date: m.date, memo: m.memo, source: m.source, kind: m.source, at: m.at, reverses: m.reverses, lines: m.lines });
  out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)); const seq: Record<string, number> = {};
  for (const e of out) { const y = e.date.slice(0, 4); seq[y] = (seq[y] ?? 0) + 1; e.number = `JE-${y}-${String(seq[y]).padStart(6, '0')}`; }
  return out;
}
const read = () => need(who().can('accounting', 'read'));
const period = (from: string, to: string) => { if (to < from || (Date.parse(to) - Date.parse(from)) / 86_400_000 > 800) throw new ApiError('INVALID_INPUT', 'dates'); };

export const fakeAccounting: AccountingApi = {
  async me() { const h = who(); return { canRead: h.can('accounting', 'read'), canPost: h.can('accounting', 'post'), canAdmin: h.can('accounting', 'admin') }; },
  async accounts() { read(); return clone([...db.accounts].sort((a, b) => a.code.localeCompare(b.code))); },
  async saveAccount(id, patch) {
    const h = who(); need(h.can('accounting', 'admin')); const cur = id ? db.accounts.find((a) => a.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND');
    const next = { ...(cur ?? { id: '', code: '', name_en: '', name_ar: '', type: 'expense' as AccountType, system_key: null, active: true }), ...patch } as LedgerAccount;
    if (!/^\d{3,8}$/.test(next.code) || !next.name_en.trim() || next.name_en.length > 100 || !['asset', 'liability', 'equity', 'income', 'expense'].includes(next.type)) throw new ApiError('INVALID_INPUT', 'values');
    if (cur?.system_key && (next.code !== cur.code || next.type !== cur.type || !next.active)) throw new ApiError('SYSTEM_ACCOUNT');
    if (cur && (next.code !== cur.code || next.type !== cur.type) && derive().some((e) => e.lines.some((l) => l.account_id === cur.id))) throw new ApiError('ACCOUNT_IN_USE');
    if (db.accounts.some((a) => a.code === next.code && a.id !== id)) throw new ApiError('DUPLICATE_CODE'); next.name_en = next.name_en.trim();
    if (cur) Object.assign(cur, next); else { next.id = nid('acc'); db.accounts.push(next); } h.audit(id ? 'update' : 'create', 'ledger_account', next.id); save(); return next.id;
  },
  async entries() { read(); return clone(derive().map(({ lines: _l, at, kind: _k, ...e }) => ({ id: e.id, number: e.number, entry_date: e.date, memo: e.memo, source: e.source as JournalEntry['source'], source_id: null, reverses: e.reverses, created_at: at })).reverse()); },
  async entryLines(entryId) { read(); const e = derive().find((x) => x.id === entryId); return clone((e?.lines ?? []).map((l, i): JournalLine => ({ id: `${entryId}:${i}`, entry_id: entryId, account_id: l.account_id, debit_fils: l.debit_fils, credit_fils: l.credit_fils, memo: l.memo }))); },
  async postJournal(date, memo, lines) {
    const h = who(); need(h.can('accounting', 'post')); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > new Date(Date.now() + 31 * 86_400_000).toISOString().slice(0, 10)) throw new ApiError('INVALID_INPUT', 'date'); if (lines.length < 2 || lines.length > 100) throw new ApiError('INVALID_INPUT', 'lines');
    if (db.locked && date <= db.locked) throw new ApiError('PERIOD_LOCKED', db.locked); if (lines.some((l) => !db.accounts.some((a) => a.id === l.account_id && a.active))) throw new ApiError('INVALID_INPUT', 'account');
    const c = checkPostings(lines.map((l) => ({ account_id: l.account_id, debit_fils: l.debit_fils, credit_fils: l.credit_fils, memo: l.memo }))); if (!c.ok) throw new ApiError(c.code, c.detail);
    const m: Manual = { id: nid('je'), at: new Date().toISOString(), date, memo: memo.slice(0, 300), source: 'manual', reverses: null, lines: c.lines.map((l) => ({ account_id: l.account_id!, debit_fils: l.debit_fils ?? 0, credit_fils: l.credit_fils ?? 0, memo: l.memo ?? '' })) }; db.manual.push(m); h.audit('create', 'journal_entry', m.id); save(); return m.id;
  },
  async reverse(id, date = today(), memo = '') {
    const h = who(); need(h.can('accounting', 'post')); const all = derive(); const e = all.find((x) => x.id === id); if (!e) throw new ApiError('NOT_FOUND'); if (e.source === 'reversal') throw new ApiError('INVALID_STATE', 'reversal'); if (all.some((x) => x.reverses === id)) throw new ApiError('ALREADY_REVERSED');
    if (db.locked && date <= db.locked) throw new ApiError('PERIOD_LOCKED', db.locked);
    const m: Manual = { id: nid('je'), at: new Date().toISOString(), date, memo: memo.trim() || `Reversal of ${e.number}`, source: 'reversal', reverses: id, lines: e.lines.map((l) => ({ account_id: l.account_id, debit_fils: l.credit_fils, credit_fils: l.debit_fils, memo: l.memo })) }; db.manual.push(m); h.audit('create', 'journal_entry', m.id); save(); return m.id;
  },
  async lockedUntil() { read(); return db.locked; },
  async lock(date) { const h = who(); need(h.can('accounting', 'admin')); if (date && date > today()) throw new ApiError('INVALID_INPUT', 'date'); db.locked = date; h.audit('update', 'accounting_setting', 'lock', `period lock -> ${date ?? 'none'}`); save(); },
  async trialBalance(asOf) { read(); return trialBalanceOf(db.accounts, derive(), asOf); },
  async profitAndLoss(from, to) { read(); period(from, to); return profitAndLossOf(db.accounts, derive(), from, to); },
  async balanceSheet(asOf) { read(); return balanceSheetOf(db.accounts, derive(), asOf); },
  async vatSummary(from, to) { read(); period(from, to); return vatSummaryOf(db.accounts, derive(), from, to, db.receipts.filter((r) => dubaiDate(new Date(r.at)) >= from && dubaiDate(new Date(r.at)) <= to).reduce((s, r) => s + r.value_fils, 0)); },
  async ledger(accountId, from, to) {
    read(); const a = db.accounts.find((x) => x.id === accountId); if (!a) throw new ApiError('NOT_FOUND'); period(from, to); const es = derive(); let opening = 0; const lines: LedgerViewLine[] = [];
    for (const e of es) for (const l of e.lines) if (l.account_id === accountId) { if (e.date < from) opening += l.debit_fils - l.credit_fils; else if (e.date <= to) lines.push({ entry_id: e.id, number: e.number, date: e.date, memo: e.memo, line_memo: l.memo, debit_fils: l.debit_fils, credit_fils: l.credit_fils }); }
    return { account: { code: a.code, name_en: a.name_en, name_ar: a.name_ar, type: a.type }, opening_fils: opening, lines: lines.sort((x, y) => x.date.localeCompare(y.date) || x.number.localeCompare(y.number)) };
  },
};
type LedgerViewLine = { entry_id: string; number: string; date: string; memo: string; line_memo: string; debit_fils: number; credit_fils: number };

export const fakeManufacturing: ManufacturingApi = {
  async me() { const h = who(); return { canRead: h.can('manufacturing', 'read'), canCreate: h.can('manufacturing', 'create'), canEdit: h.can('manufacturing', 'edit'), canComplete: h.can('manufacturing', 'complete') }; },
  async boms() { need(who().can('manufacturing', 'read')); return clone(db.boms); },
  async bomLines(bomId) { need(who().can('manufacturing', 'read')); return clone(db.bomLines.filter((l) => l.bom_id === bomId)); },
  async variants() { need(who().can('manufacturing', 'read')); return shopVariants().map((v) => ({ ...v, free: freeStock(v.id) })); },
  async saveBom(id, input, version) {
    const h = who(); need(h.can('manufacturing', id ? 'edit' : 'create')); const cur = id ? db.boms.find((b) => b.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND'); if (cur && version !== undefined && cur.version !== version) throw new ApiError('STALE_VERSION');
    if (cur && input.lines && db.prod.some((o) => o.bom_id === id && (o.status === 'draft' || o.status === 'released'))) throw new ApiError('IN_USE');
    const fin = input.variant_id ?? cur?.variant_id; const vs = shopVariants(); if (!fin || !vs.some((v) => v.id === fin)) throw new ApiError('INVALID_INPUT', 'variant_id');
    if (input.lines) { if (input.lines.length < 1 || input.lines.length > 100) throw new ApiError('INVALID_INPUT', 'lines'); const seen = new Set<string>(); for (const l of input.lines) { if (l.variant_id === fin) throw new ApiError('INVALID_INPUT', 'component'); if (!vs.some((v) => v.id === l.variant_id) || seen.has(l.variant_id) || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 100000) throw new ApiError('INVALID_INPUT', 'lines'); seen.add(l.variant_id); } }
    const yq = input.yield_qty ?? cur?.yield_qty ?? 1; if (!Number.isInteger(yq) || yq < 1 || yq > 100000) throw new ApiError('INVALID_INPUT', 'values'); const active = input.active ?? cur?.active ?? true;
    if (active && db.boms.some((b) => b.variant_id === fin && b.active && b.id !== id)) throw new ApiError('DUPLICATE_BOM');
    if (!id && !input.lines) throw new ApiError('INVALID_INPUT', 'lines'); const b = cur ?? { id: nid('bom'), variant_id: fin, yield_qty: yq, note: '', active, version: 0 }; if (!cur) db.boms.push(b); Object.assign(b, { variant_id: fin, yield_qty: yq, note: input.note ?? b.note, active, version: b.version + 1 });
    if (input.lines) { db.bomLines = db.bomLines.filter((l) => l.bom_id !== b.id); for (const l of input.lines) db.bomLines.push({ id: nid('bl'), bom_id: b.id, variant_id: l.variant_id, qty: l.qty }); } h.audit(id ? 'update' : 'create', 'bom', b.id); save(); return b.id;
  },
  async orders() { need(who().can('manufacturing', 'read')); return clone([...db.prod].sort((a, b) => b.number.localeCompare(a.number))); },
  async saveOrder(id, input) {
    const h = who(); need(h.can('manufacturing', id ? 'edit' : 'create')); const cur = id ? db.prod.find((o) => o.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND'); if (cur && cur.status !== 'draft') throw new ApiError('LOCKED');
    const bom = input.bom_id ?? cur?.bom_id; if (!bom || !db.boms.some((b) => b.id === bom && b.active)) throw new ApiError('INVALID_INPUT', 'bom_id'); const runs = input.runs ?? cur?.runs ?? 1; if (!Number.isInteger(runs) || runs < 1 || runs > 10000) throw new ApiError('INVALID_INPUT', 'values');
    const o = cur ?? { id: nid('mo'), number: `MO-${new Date().getFullYear()}-${String(db.prod.length + 1).padStart(6, '0')}`, bom_id: bom, runs, status: 'draft' as const, planned_on: null, note: '', produced_qty: 0, cost_fils: 0, completed_at: null, version: 0 }; if (!cur) db.prod.push(o);
    Object.assign(o, { bom_id: bom, runs, planned_on: input.planned_on === undefined ? o.planned_on : input.planned_on, note: input.note ?? o.note, version: o.version + 1 }); h.audit(id ? 'update' : 'create', 'production_order', o.id); save(); return o.id;
  },
  async setStatus(id, to, version) {
    need(who().can('manufacturing', 'edit')); const o = db.prod.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); if (o.version !== version) throw new ApiError('STALE_VERSION');
    if (!((o.status === 'draft' && (to === 'released' || to === 'cancelled')) || (o.status === 'released' && to === 'cancelled'))) throw new ApiError('INVALID_TRANSITION', `${o.status}->${to}`); o.status = to; o.version++; save();
  },
  async complete(id) {
    need(who().can('manufacturing', 'complete')); const o = db.prod.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); if (o.status !== 'released') throw new ApiError('INVALID_STATE', o.status);
    const b = db.boms.find((x) => x.id === o.bom_id)!; const comps = db.bomLines.filter((l) => l.bom_id === b.id); const vs = shopVariants();
    for (const l of comps) { const need_ = l.qty * o.runs; const free = freeStock(l.variant_id); if (free < need_) throw new ApiError('SHORT_OF_STOCK', `${vs.find((v) => v.id === l.variant_id)?.sku}:${free}/${need_}`); }
    let cost = 0; for (const l of comps) { const need_ = l.qty * o.runs; moveStock(l.variant_id, -need_, 'adjust', o.number, 'used in production'); cost += need_ * (vs.find((v) => v.id === l.variant_id)?.cost_fils ?? 0); }
    const out = b.yield_qty * o.runs; moveStock(b.variant_id, out, 'receive', o.number, 'made in production'); setVariantCost(b.variant_id, roundHalfEven(cost / out)); Object.assign(o, { status: 'done', produced_qty: out, cost_fils: cost, completed_at: new Date().toISOString(), version: o.version + 1 }); save();
  },
};

// ---------------------------------------------------------------- projects (demo)
const isEdit = () => who().can('project', 'edit'); const me_ = () => who().userId; const pnum = () => new Date().toISOString().slice(0, 10);
export const fakeProjects: ProjectsApi = {
  async me() { const h = who(); return { canRead: h.can('project', 'read'), canLog: h.can('project', 'log'), canCreate: h.can('project', 'create'), canEdit: h.can('project', 'edit'), canViewAll: h.can('project', 'view_all') }; },
  async projects() { need(who().can('project', 'read')); return clone([...db.projects].sort((a, b) => b.code.localeCompare(a.code)).map((p) => (isEdit() ? p : { ...p, hourly_rate_fils: null }))); },
  async saveProject(id, patch, version) {
    const h = who(); need(h.can('project', id ? 'edit' : 'create')); const cur = id ? db.projects.find((p) => p.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND'); if (cur && version !== undefined && cur.version !== version) throw new ApiError('STALE_VERSION');
    const next = { ...(cur ?? { id: '', code: '', name: '', account_id: null, owner_id: me_(), status: 'planned' as const, start_on: null, due_on: null, budget_minutes: null, hourly_rate_fils: null, note: '', version: 0 }), ...patch } as Project;
    if (!next.name.trim() || next.name.length > 120 || !['planned', 'active', 'on_hold', 'done', 'cancelled'].includes(next.status) || (next.start_on && next.due_on && next.due_on < next.start_on) || (next.budget_minutes != null && (!Number.isInteger(next.budget_minutes) || next.budget_minutes < 1)) || (next.hourly_rate_fils != null && (!Number.isInteger(next.hourly_rate_fils) || next.hourly_rate_fils < 0))) throw new ApiError('INVALID_INPUT', 'values');
    if (next.owner_id && !h.users.some((u) => u.id === next.owner_id)) throw new ApiError('INVALID_INPUT', 'owner_id'); next.name = next.name.trim(); next.version += 1;
    if (!cur) { next.id = nid('pj'); next.code = `PRJ-${String(db.projects.length + 1).padStart(4, '0')}`; db.projects.push(next); } else Object.assign(cur, next); h.audit(id ? 'update' : 'create', 'project', next.id); save(); return next.id;
  },
  async tasks(projectId) { need(who().can('project', 'read')); return clone(db.ptasks.filter((t) => t.project_id === projectId)); },
  async saveTask(id, patch) {
    need(isEdit()); const cur = id ? db.ptasks.find((t) => t.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND'); const project_id = patch.project_id ?? cur?.project_id; if (!project_id || !db.projects.some((p) => p.id === project_id)) throw new ApiError('INVALID_INPUT', 'project_id');
    const next = { ...(cur ?? { id: '', project_id, title: '', assignee_id: null, status: 'todo' as const, due_on: null, estimate_minutes: null }), ...patch } as ProjectTask; if (!next.title.trim() || next.title.length > 200 || !['todo', 'doing', 'done'].includes(next.status) || (next.assignee_id && !who().users.some((u) => u.id === next.assignee_id))) throw new ApiError('INVALID_INPUT', 'values');
    next.title = next.title.trim(); if (!cur) { next.id = nid('pt'); db.ptasks.push(next); } else Object.assign(cur, next); save(); return next.id;
  },
  async deleteTask(id) { need(isEdit()); const i = db.ptasks.findIndex((t) => t.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); db.ptasks.splice(i, 1); save(); },
  async setTaskStatus(id, status) { need(who().can('project', 'read')); const t = db.ptasks.find((x) => x.id === id); if (!t) throw new ApiError('NOT_FOUND'); if (!(isEdit() || t.assignee_id === me_())) throw new ApiError('FORBIDDEN'); if (!['todo', 'doing', 'done'].includes(status)) throw new ApiError('INVALID_INPUT', 'status'); t.status = status; save(); },
  async time(projectId) { need(who().can('project', 'read')); const all = isEdit() || who().can('project', 'view_all'); return clone(db.times.filter((e) => e.project_id === projectId && (all || e.user_id === me_())).sort((a, b) => b.work_date.localeCompare(a.work_date))); },
  async logTime(projectId, taskId, date, minutes, note, billable) {
    need(who().can('project', 'log')); const p = db.projects.find((x) => x.id === projectId); if (!p) throw new ApiError('NOT_FOUND'); if (p.status === 'done' || p.status === 'cancelled') throw new ApiError('PROJECT_CLOSED'); if (taskId && !db.ptasks.some((t) => t.id === taskId && t.project_id === projectId)) throw new ApiError('INVALID_INPUT', 'task_id');
    const limit = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > limit || date < new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10)) throw new ApiError('INVALID_INPUT', 'date'); if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new ApiError('INVALID_INPUT', 'minutes');
    const e: TimeEntry = { id: nid('te'), project_id: projectId, task_id: taskId, user_id: me_(), work_date: date, minutes, note: note.slice(0, 300), billable }; db.times.push(e); save(); return e.id;
  },
  async deleteTime(id) { need(who().can('project', 'read')); const e = db.times.find((x) => x.id === id); const all = isEdit() || who().can('project', 'view_all'); if (!e || !(all || e.user_id === me_())) throw new ApiError('NOT_FOUND'); if (!(isEdit() || (e.user_id === me_() && e.work_date >= new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10)))) throw new ApiError('FORBIDDEN'); db.times = db.times.filter((x) => x.id !== id); save(); },
  async summary(projectId): Promise<ProjectSummary> {
    need(who().can('project', 'read')); const p = db.projects.find((x) => x.id === projectId); if (!p) throw new ApiError('NOT_FOUND'); const es = db.times.filter((e) => e.project_id === projectId); const bill = es.filter((e) => e.billable).reduce((s, e) => s + e.minutes, 0); const ts = db.ptasks.filter((t) => t.project_id === projectId); const people = new Map<string, number>(); for (const e of es) people.set(e.user_id, (people.get(e.user_id) ?? 0) + e.minutes);
    return { minutes: es.reduce((s, e) => s + e.minutes, 0), billable_minutes: bill, budget_minutes: p.budget_minutes, tasks: ts.length, tasks_done: ts.filter((t) => t.status === 'done').length, billable_fils: isEdit() && p.hourly_rate_fils != null ? roundHalfEven((bill * p.hourly_rate_fils) / 60) : null, by_person: isEdit() || who().can('project', 'view_all') ? [...people].map(([user_id, minutes]) => ({ user_id, minutes })).sort((a, b) => b.minutes - a.minutes) : [] };
  },
};
void pnum;

// ---------------------------------------------------------------- marketing (demo)
const recipients = (audience: Campaign['audience']) => { const seen = new Set<string>(); const out: ReturnType<typeof marketingFeed> = []; for (const p of marketingFeed().filter((x) => audience === 'both' || (audience === 'contacts') === (x.type === 'contact'))) { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email) || !p.consent || p.optedOut || seen.has(p.email)) continue; seen.add(p.email); out.push(p); } return out; };
const total = (audience: Campaign['audience']) => marketingFeed().filter((x) => audience === 'both' || (audience === 'contacts') === (x.type === 'contact')).length;
const withUnsubs = (c: Campaign): Campaign => ({ ...c, unsubscribed: db.sends.filter((s) => s.campaign_id === c.id && s.unsub).length });
export const fakeMarketing: MarketingApi = {
  async me() { const h = who(); return { canRead: h.can('campaign', 'read'), canCreate: h.can('campaign', 'create'), canEdit: h.can('campaign', 'edit'), canSend: h.can('campaign', 'send') }; },
  async campaigns() { need(who().can('campaign', 'read')); return clone([...db.campaigns].reverse().map(withUnsubs)); },
  async saveCampaign(id, patch) {
    const h = who(); need(h.can('campaign', id ? 'edit' : 'create')); const cur = id ? db.campaigns.find((c) => c.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND'); if (cur && cur.status !== 'draft') throw new ApiError('LOCKED');
    const next = { ...(cur ?? { id: '', name: '', subject: '', body: '', audience: 'both' as const, status: 'draft' as const, recipients: 0, skipped: 0, unsubscribed: 0, sent_at: null, version: 0 }), ...patch } as Campaign;
    if (!next.name.trim() || next.name.length > 120 || next.subject.length > 200 || next.body.length > 5000 || !['contacts', 'leads', 'both'].includes(next.audience)) throw new ApiError('INVALID_INPUT', 'values'); next.name = next.name.trim(); next.version += 1;
    if (!cur) { next.id = nid('cm'); db.campaigns.push(next); } else Object.assign(cur, next); h.audit(id ? 'update' : 'create', 'campaign', next.id); save(); return next.id;
  },
  async audience(id) { need(who().can('campaign', 'read')); const c = db.campaigns.find((x) => x.id === id); if (!c) throw new ApiError('NOT_FOUND'); const n = recipients(c.audience).length; return { eligible: n, not_eligible: Math.max(0, total(c.audience) - n) }; },
  async launch(id) {
    const h = who(); need(h.can('campaign', 'send')); const c = db.campaigns.find((x) => x.id === id); if (!c) throw new ApiError('NOT_FOUND'); if (c.status !== 'draft') throw new ApiError('INVALID_STATE', c.status); if (!c.subject.trim() || !c.body.trim()) throw new ApiError('NOT_READY');
    const rs = recipients(c.audience); if (!rs.length) throw new ApiError('NO_RECIPIENTS'); if (rs.length > 5000) throw new ApiError('TOO_MANY', String(rs.length));
    for (const r of rs) db.sends.push({ campaign_id: id, type: r.type, id: r.id, email: r.email, token: (nid('tk') + Math.random().toString(16).slice(2)).replace(/[^0-9a-f]/g, '').padEnd(32, '0').slice(0, 32), unsub: false });
    Object.assign(c, { status: 'sent', recipients: rs.length, skipped: Math.max(0, total(c.audience) - rs.length), sent_at: new Date().toISOString(), version: c.version + 1 }); h.audit('update', 'campaign', id, 'sent'); save(); return rs.length;
  },
  async cancel(id) { need(who().can('campaign', 'edit')); const c = db.campaigns.find((x) => x.id === id && x.status === 'draft'); if (!c) throw new ApiError('NOT_FOUND'); c.status = 'cancelled'; c.version++; save(); },
  async unsubscribe(token) { const s = db.sends.find((x) => x.token === token); if (!/^[0-9a-f]{32}$/.test(token) || !s) throw new ApiError('NOT_FOUND'); if (!s.unsub) { s.unsub = true; marketingWithdraw(s.type, s.id); save(); } },
};

/** ledger lines on the bank account, for the demo bank reconciliation (ids are entry id # position) */
export function bankLedgerLines() {
  const bank = acc('bank'); const out: { id: string; entry_id: string; number: string; date: string; memo: string; net_fils: number }[] = [];
  for (const e of derive()) e.lines.forEach((l, i) => { if (l.account_id === bank) out.push({ id: `${e.id}#${i}`, entry_id: e.id, number: e.number, date: e.date, memo: e.memo, net_fils: l.debit_fils - l.credit_fils }); });
  return out;
}
export const bankAccountId = () => acc('bank');
export { fakeInvoicing } from './invoicing';
