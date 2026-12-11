import { dubaiDate } from '@kit/dates';
import { roundHalfEven } from '@/core/money';
import { ApiError } from '../types';
import type { CreditNote, Subscription, SubscriptionInput, Invoice, InvoiceInput, InvoiceLine, InvoicePayment, InvoicingApi } from '../booksTypes';
import { fakeApi, hrHost, notifyChange } from './index';

// Same rules as the database. The demo ledger (fake/books.ts) derives its invoice entries from this record through invoiceFeed().
const KEY = 'bs:fake:invoicing:v1';
interface Db { v: 1; seq: number; n: Record<string, number>; inv: Invoice[]; subs: Subscription[]; cn: CreditNote[]; cnN: Record<string, number>; reminded: Record<string, string>; credit_at: Record<string, string>; lines: InvoiceLine[]; pays: (InvoicePayment & { at: string })[]; issued_at: Record<string, string>; voided_at: Record<string, string> }
const seed = (): Db => ({ v: 1, seq: 0, n: {}, inv: [], subs: [], cn: [], cnN: {}, reminded: {}, credit_at: {}, lines: [], pays: [], issued_at: {}, voided_at: {} });
let db: Db = load();

function load(): Db { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 1) return { ...seed(), ...p }; } } catch { /* fresh */ } return seed(); }
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
export function resetInvoicing() { db = seed(); save(); }
const clone = <T,>(x: T): T => structuredClone(x);
const need = (a: 'read' | 'create' | 'edit' | 'issue' | 'pay') => { if (!hrHost().can('invoice', a)) throw new ApiError('FORBIDDEN'); };
const today = () => dubaiDate(new Date());
const find = (id: string) => { const i = db.inv.find((x) => x.id === id); if (!i) throw new ApiError('NOT_FOUND'); return i; };
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function writeLines(inv: Invoice, input: NonNullable<InvoiceInput['lines']>) {
  if (!input.length || input.length > 100) throw new ApiError('INVALID_INPUT', 'lines'); const out: InvoiceLine[] = [];
  for (const l of input) {
    const d = l.discount_bp ?? 0; if (!l.description?.trim() || l.description.length > 300 || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 100000 || !Number.isInteger(l.unit_price_fils) || l.unit_price_fils < 0 || !Number.isInteger(d) || d < 0 || d > 10000) throw new ApiError('INVALID_INPUT', 'lines');
    out.push({ id: `il-${++db.seq}`, invoice_id: inv.id, description: l.description.trim(), qty: l.qty, unit_price_fils: l.unit_price_fils, discount_bp: d, line_net_fils: roundHalfEven((l.qty * l.unit_price_fils * (10000 - d)) / 10000) });
  }
  db.lines = db.lines.filter((l) => l.invoice_id !== inv.id).concat(out); inv.subtotal_fils = out.reduce((n, l) => n + l.line_net_fils, 0); inv.vat_fils = roundHalfEven((inv.subtotal_fils * 500) / 10000); inv.total_fils = inv.subtotal_fils + inv.vat_fils;
}

/** what the demo ledger turns into entries */
export function invoiceFeed() {
  return { issued: db.inv.filter((i) => i.number).map((i) => ({ id: i.id, number: i.number!, customer: i.customer_name, date: db.issued_at[i.id] ?? i.issue_date!, subtotal_fils: i.subtotal_fils, vat_fils: i.vat_fils, total_fils: i.total_fils })),
    payments: db.pays.map((p) => ({ id: p.id, number: db.inv.find((i) => i.id === p.invoice_id)?.number ?? '', date: p.paid_on, amount_fils: p.amount_fils, method: p.method, at: p.at })),
    credits: db.cn.map((c) => ({ id: c.id, number: c.number, date: db.credit_at[c.id] ?? c.issued_on, net_fils: c.net_fils, vat_fils: c.vat_fils, total_fils: c.total_fils })),
    voided: db.inv.filter((i) => i.status === 'void').map((i) => ({ id: i.id, number: i.number!, date: db.voided_at[i.id] ?? today(), subtotal_fils: i.subtotal_fils, vat_fils: i.vat_fils, total_fils: i.total_fils })) };
}

const addPeriod = (d: string, p: Subscription['period']) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCMonth(t.getUTCMonth() + (p === 'monthly' ? 1 : p === 'quarterly' ? 3 : 12)); return t.toISOString().slice(0, 10); };
const checkLines = (l: unknown) => { if (!Array.isArray(l) || !l.length || l.length > 100 || l.some((x) => !x.description?.trim() || !Number.isInteger(x.qty) || x.qty < 1 || x.qty > 100000 || !Number.isInteger(x.unit_price_fils) || x.unit_price_fils < 0)) throw new ApiError('INVALID_INPUT', 'lines'); };

const vatOf = (net: number) => roundHalfEven((net * 500) / 10000);
export const fakeInvoicing: InvoicingApi = {
  async creditNotes(id) { need('read'); return clone(db.cn.filter((c) => c.invoice_id === id)); },
  async createCreditNote(id, net, reason) {
    need('issue'); if (!reason.trim()) throw new ApiError('REASON_REQUIRED'); const i = find(id); if (i.status !== 'issued' && i.status !== 'paid') throw new ApiError('INVALID_STATE'); if (!Number.isInteger(net) || net <= 0) throw new ApiError('INVALID_AMOUNT');
    const vat = vatOf(net); const total = net + vat; if ((i.credited_fils ?? 0) + total > i.total_fils) throw new ApiError('INVALID_AMOUNT'); const t = today(); const y = t.slice(0, 4); db.cnN[y] = (db.cnN[y] ?? 0) + 1;
    const c: CreditNote = { id: `cn-${++db.seq}`, invoice_id: id, number: `CN-${y}-${String(db.cnN[y]).padStart(6, '0')}`, net_fils: net, vat_fils: vat, total_fils: total, reason: reason.trim().slice(0, 300), issued_on: t };
    db.cn.push(c); i.credited_fils = (i.credited_fils ?? 0) + total; if (i.paid_fils + i.credited_fils >= i.total_fils) i.status = 'paid'; i.version++; db.credit_at[c.id] = t; hrHost().audit('create', 'credit_note', c.id); save(); return c.number;
  },
  async setEmail(id, email) { need('edit'); const i = find(id); const e = email.trim().toLowerCase(); if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new ApiError('INVALID_INPUT', 'email'); i.customer_email = e; save(); },
  async remind(asOf) { need('pay'); const d = asOf ?? today(); let n = 0; for (const i of db.inv) { if (i.status === 'issued' && i.due_date && i.due_date < d && i.customer_email && (!db.reminded[i.id] || db.reminded[i.id]! <= addDays(d, -7))) { db.reminded[i.id] = d; n++; } } save(); return n; },
  async subscriptions() { need('read'); return clone(db.subs); },
  async saveSubscription(id, input: SubscriptionInput, version) {
    const h = hrHost(); need(id ? 'edit' : 'create'); let s = id ? db.subs.find((x) => x.id === id) : undefined; if (id && !s) throw new ApiError('NOT_FOUND'); if (s && version !== undefined && version !== s.version) throw new ApiError('STALE_VERSION');
    let a: { name: string; trn: string } | undefined; if (input.account_id) { if (!h.can('account', 'read')) throw new ApiError('INVALID_INPUT', 'account_id'); const r = (await fakeApi.list('account')).find((x) => x.id === input.account_id); if (!r) throw new ApiError('INVALID_INPUT', 'account_id'); a = { name: String(r.name), trn: String((r as { trn?: string }).trn ?? '') }; }
    if (input.lines) checkLines(input.lines); if (input.period && !['monthly', 'quarterly', 'yearly'].includes(input.period)) throw new ApiError('INVALID_INPUT', 'values');
    const trn = input.customer_trn ?? a?.trn ?? s?.customer_trn ?? ''; if (trn && !/^\d{15}$/.test(trn)) throw new ApiError('INVALID_INPUT', 'values'); const name = (input.customer_name?.trim() || a?.name || s?.customer_name || '').slice(0, 200); if (!name) throw new ApiError('INVALID_INPUT', 'values');
    if (!s) { if (!input.lines || !input.next_run || !input.period) throw new ApiError('INVALID_INPUT', 'values'); s = { id: `sub-${++db.seq}`, account_id: null, customer_name: name, customer_trn: trn, lines: input.lines, period: input.period, next_run: input.next_run, end_date: null, auto_issue: false, status: 'active', runs: 0, notes: '', version: 0 }; db.subs.push(s); }
    Object.assign(s, { account_id: input.account_id !== undefined ? input.account_id : s.account_id, customer_name: name, customer_trn: trn, lines: input.lines ?? s.lines, period: input.period ?? s.period, next_run: input.next_run ?? s.next_run, end_date: input.end_date !== undefined ? input.end_date : s.end_date, auto_issue: input.auto_issue ?? s.auto_issue, notes: input.notes ?? s.notes, version: s.version + 1 });
    h.audit(id ? 'update' : 'create', 'subscription', s.id); save(); return s.id;
  },
  async setSubscriptionStatus(id, status) { need('edit'); const s = db.subs.find((x) => x.id === id); if (!s) throw new ApiError('NOT_FOUND'); if (s.status === 'ended') throw new ApiError('INVALID_STATE'); if (!['active', 'paused', 'ended'].includes(status)) throw new ApiError('INVALID_INPUT', 'status'); s.status = status; s.version++; save(); },
  async runSubscriptions(asOf) {
    need('create'); const upto = asOf ?? today(); let n = 0;
    for (const s of [...db.subs].filter((x) => x.status === 'active' && x.next_run <= upto).sort((a, b) => a.next_run.localeCompare(b.next_run))) {
      for (let k = 0; k < 12 && s.status === 'active' && s.next_run <= upto; k++) {
        if (s.end_date && s.next_run > s.end_date) { s.status = 'ended'; break; }
        const id = await fakeInvoicing.save(null, { account_id: s.account_id, customer_name: s.customer_name, customer_trn: s.customer_trn, notes: `Subscription ${s.next_run}${s.notes ? ` · ${s.notes}` : ''}`, lines: s.lines }); find(id).subscription_id = s.id;
        if (s.auto_issue) await fakeInvoicing.issue(id); s.next_run = addPeriod(s.next_run, s.period); s.runs++; n++; if (s.end_date && s.next_run > s.end_date) s.status = 'ended';
      }
      s.version++;
    }
    save(); return n;
  },
  async me() { const h = hrHost(); return { canRead: h.can('invoice', 'read'), canCreate: h.can('invoice', 'create'), canEdit: h.can('invoice', 'edit'), canIssue: h.can('invoice', 'issue'), canPay: h.can('invoice', 'pay') }; },
  async invoices() { need('read'); return clone([...db.inv].reverse()); },
  async lines(id) { need('read'); return clone(db.lines.filter((l) => l.invoice_id === id)); },
  async payments(id) { need('read'); return clone(db.pays.filter((p) => p.invoice_id === id).map(({ at: _a, ...p }) => p)); },
  async save(id, input, version) {
    const h = hrHost(); need(id ? 'edit' : 'create'); let inv = id ? find(id) : undefined; if (inv && inv.status !== 'draft') throw new ApiError('LOCKED'); if (inv && version !== undefined && version !== inv.version) throw new ApiError('STALE_VERSION');
    let acct: { id: string; name: string; trn: string } | undefined; if (input.account_id) { if (!h.can('account', 'read')) throw new ApiError('INVALID_INPUT', 'account_id'); const a = (await fakeApi.list('account')).find((x) => x.id === input.account_id); if (!a) throw new ApiError('INVALID_INPUT', 'account_id'); acct = { id: a.id, name: String(a.name), trn: String((a as { trn?: string }).trn ?? '') }; }
    const trn = input.customer_trn ?? acct?.trn ?? inv?.customer_trn ?? ''; if (trn && !/^\d{15}$/.test(trn)) throw new ApiError('INVALID_INPUT', 'values'); const name = (input.customer_name?.trim() || acct?.name || inv?.customer_name || '').slice(0, 200); if (!name) throw new ApiError('INVALID_INPUT', 'values');
    if (!inv) { if (!input.lines) throw new ApiError('INVALID_INPUT', 'lines'); inv = { id: `inv-${++db.seq}-${Date.now().toString(36)}`, number: null, status: 'draft', account_id: null, quote_id: null, customer_name: name, customer_trn: trn, customer_address: '', issue_date: null, due_date: null, subtotal_fils: 0, vat_fils: 0, total_fils: 0, paid_fils: 0, notes: '', voided_reason: null, version: 0 }; db.inv.push(inv); }
    Object.assign(inv, { account_id: input.account_id !== undefined ? input.account_id : inv.account_id, customer_name: name, customer_trn: trn, customer_address: input.customer_address ?? inv.customer_address, due_date: input.due_date !== undefined ? input.due_date : inv.due_date, notes: input.notes ?? inv.notes, version: inv.version + 1 });
    if (input.lines) writeLines(inv, input.lines); h.audit(id ? 'update' : 'create', 'invoice', inv.id); save(); return inv.id;
  },
  async fromQuote(quoteId) {
    const h = hrHost(); need('create'); const q = (await fakeApi.list('quote').catch(() => [])).find((x) => x.id === quoteId) as unknown as { id: string; status: string; account_id: string; number: string; discount_bp: number; shipping_fils: number; grand_total: number } | undefined; if (!q) throw new ApiError('NOT_FOUND'); if (q.status !== 'accepted') throw new ApiError('INVALID_STATE', 'quote must be accepted');
    if (db.inv.some((i) => i.quote_id === q.id && i.status !== 'void')) throw new ApiError('ALREADY_INVOICED'); const a = (await fakeApi.list('account')).find((x) => x.id === q.account_id);
    const ql = await fakeApi.quoteLines(q.id); const lines = ql.map((l) => ({ description: l.description.trim() || 'Item', qty: l.qty, unit_price_fils: l.unit_price, discount_bp: 10000 - Math.round(((10000 - l.discount_bp) * (10000 - q.discount_bp)) / 10000) })); if (q.shipping_fils > 0) lines.push({ description: 'Shipping', qty: 1, unit_price_fils: q.shipping_fils, discount_bp: 0 });
    const inv: Invoice = { id: `inv-${++db.seq}-${Date.now().toString(36)}`, number: null, status: 'draft', account_id: q.account_id, quote_id: q.id, customer_name: String(a?.name ?? ''), customer_trn: String((a as { trn?: string } | undefined)?.trn ?? ''), customer_address: '', issue_date: null, due_date: null, subtotal_fils: 0, vat_fils: 0, total_fils: 0, paid_fils: 0, notes: `Quote ${q.number}`, voided_reason: null, version: 1 };
    writeLines(inv, lines); if (inv.total_fils !== q.grand_total) throw new ApiError('QUOTE_TOTAL_MISMATCH'); db.inv.push(inv); h.audit('create', 'invoice', inv.id); save(); return inv.id;
  },
  async remove(id) { need('edit'); const i = find(id); if (i.status !== 'draft') throw new ApiError('INVALID_STATE'); db.inv = db.inv.filter((x) => x.id !== id); db.lines = db.lines.filter((l) => l.invoice_id !== id); save(); },
  async issue(id, version) {
    const h = hrHost(); need('issue'); const i = find(id); if (i.status !== 'draft') throw new ApiError('INVALID_STATE'); if (version !== undefined && version !== i.version) throw new ApiError('STALE_VERSION');
    if (i.total_fils <= 0 || !db.lines.some((l) => l.invoice_id === id)) throw new ApiError('INVALID_INPUT', 'lines'); if (!h.companyTrn) throw new ApiError('TRN_REQUIRED');
    const t = today(); const y = t.slice(0, 4); db.n[y] = (db.n[y] ?? 0) + 1; const due = i.due_date ?? addDays(t, 30); if (due < t) throw new ApiError('INVALID_INPUT', 'due_date');
    Object.assign(i, { status: 'issued', number: `INV-${y}-${String(db.n[y]).padStart(6, '0')}`, issue_date: t, due_date: due, version: i.version + 1 }); db.issued_at[id] = t; h.audit('update', 'invoice', id, 'issued'); save(); return i.number!;
  },
  async pay(id, amount, method, ref = '', paidOn) {
    need('pay'); const i = find(id); if (i.status !== 'issued') throw new ApiError('INVALID_STATE'); const on = paidOn ?? today();
    if (!Number.isInteger(amount) || amount <= 0 || amount > i.total_fils - i.paid_fils - (i.credited_fils ?? 0)) throw new ApiError('INVALID_AMOUNT'); if (on > today() || on < i.issue_date!) throw new ApiError('INVALID_INPUT', 'date'); if (!['bank', 'cash', 'card', 'cheque'].includes(method)) throw new ApiError('INVALID_INPUT', 'method');
    db.pays.push({ id: `ip-${++db.seq}`, invoice_id: id, amount_fils: amount, method, ref: ref.slice(0, 80), paid_on: on, at: new Date().toISOString() }); i.paid_fils += amount; if (i.paid_fils + (i.credited_fils ?? 0) === i.total_fils) i.status = 'paid'; i.version++; hrHost().audit('create', 'invoice_payment', id); save();
  },
  async void(id, reason) { need('issue'); if (!reason.trim()) throw new ApiError('REASON_REQUIRED'); const i = find(id); if (i.status !== 'issued' || i.paid_fils > 0 || (i.credited_fils ?? 0) > 0) throw new ApiError('INVALID_STATE'); Object.assign(i, { status: 'void', voided_reason: reason.slice(0, 300), version: i.version + 1 }); db.voided_at[id] = today(); hrHost().audit('update', 'invoice', id, 'voided'); save(); },
  async customers() { const h = hrHost(); if (!h.can('invoice', 'read')) throw new ApiError('FORBIDDEN'); return (await fakeApi.list('account')).map((a) => ({ id: a.id, name: String(a.name), trn: String((a as { trn?: string }).trn ?? '') })); },
  async acceptedQuotes() {
    need('read'); const [qs, as] = await Promise.all([fakeApi.list('quote').catch(() => []), fakeApi.list('account').catch(() => [])]);
    return (qs as unknown as { id: string; status: string; number: string; account_id: string; grand_total: number }[]).filter((q) => q.status === 'accepted').map((q) => ({ id: q.id, number: q.number, account_name: String(as.find((a) => a.id === q.account_id)?.name ?? ''), grand_total: q.grand_total, invoiced: db.inv.some((i) => i.quote_id === q.id && i.status !== 'void') }));
  },
};
