import { ApiError } from '../types';
import type { BankApi, BankCandidate, BankLine, BankSummary } from '../booksTypes';
import { bankAccountId, bankLedgerLines, fakeAccounting } from './books';
import { hrHost, notifyChange } from './index';

// Same rules as the database. A ledger line is identified by `<entry id>#<position>`.
const KEY = 'bs:fake:bank:v1';
interface Row extends BankLine { key: string }
interface Db { v: 1; seq: number; rows: Row[] }
let db: Db = load();
function load(): Db { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 1) return p; } } catch { /* fresh */ } return { v: 1, seq: 0, rows: [] }; }
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
export function resetBank() { db = { v: 1, seq: 0, rows: [] }; save(); }
const clone = <T,>(x: T): T => structuredClone(x);
const read = () => { if (!hrHost().can('accounting', 'read')) throw new ApiError('FORBIDDEN'); };
const post = () => { if (!hrHost().can('accounting', 'post')) throw new ApiError('FORBIDDEN'); };
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const cands = (r: Row): BankCandidate[] => bankLedgerLines().filter((l) => l.net_fils === r.amount_fils && !db.rows.some((x) => x.journal_line_id === l.id)).sort((a, b) => days(a.date, r.line_date) - days(b.date, r.line_date) || a.date.localeCompare(b.date)).slice(0, 20).map((l) => ({ journal_line_id: l.id, entry_id: l.entry_id, number: l.number, entry_date: l.date, memo: l.memo, net_fils: l.net_fils }));
const find = (id: string) => { const r = db.rows.find((x) => x.id === id); if (!r) throw new ApiError('NOT_FOUND'); return r; };

export const fakeBank: BankApi = {
  async me() { const h = hrHost(); return { canRead: h.can('accounting', 'read'), canPost: h.can('accounting', 'post') }; },
  async lines() { read(); return clone([...db.rows].sort((a, b) => b.line_date.localeCompare(a.line_date)).map(({ key: _k, ...r }) => r)); },
  async import(rows) {
    post(); if (!rows.length || rows.length > 2000) throw new ApiError('INVALID_INPUT', 'lines'); let added = 0, skipped = 0; const seen = new Map<string, number>();
    for (const r of rows) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || Number.isNaN(Date.parse(r.date)) || !Number.isInteger(r.amount_fils) || r.amount_fils === 0) throw new ApiError('INVALID_INPUT', 'lines');
      const base = [r.date, r.amount_fils, (r.description ?? '').trim().toLowerCase(), (r.reference ?? '').trim().toLowerCase()].join('|'); const occ = (seen.get(base) ?? 0) + 1; seen.set(base, occ); const key = `${base}:${occ}`;
      if (db.rows.some((x) => x.key === key)) { skipped++; continue; } db.rows.push({ id: `bl-${++db.seq}-${Date.now().toString(36)}`, key, line_date: r.date, description: (r.description ?? '').slice(0, 200), reference: (r.reference ?? '').slice(0, 80), amount_fils: r.amount_fils, status: 'unmatched', journal_line_id: null }); added++;
    }
    save(); return { added, skipped };
  },
  async candidates(id) { read(); return clone(cands(find(id))); },
  async match(id, jl) { post(); const r = find(id); if (r.status !== 'unmatched') throw new ApiError('INVALID_STATE'); const l = bankLedgerLines().find((x) => x.id === jl); if (!l) throw new ApiError('NOT_FOUND'); if (l.net_fils !== r.amount_fils) throw new ApiError('AMOUNT_MISMATCH'); if (db.rows.some((x) => x.journal_line_id === jl)) throw new ApiError('ALREADY_MATCHED'); r.status = 'matched'; r.journal_line_id = jl; save(); },
  async unmatch(id) { post(); const r = find(id); if (r.status === 'unmatched') throw new ApiError('INVALID_STATE'); r.status = 'unmatched'; r.journal_line_id = null; save(); },
  async ignore(id) { post(); const r = find(id); if (r.status !== 'unmatched') throw new ApiError('INVALID_STATE'); r.status = 'ignored'; save(); },
  async autoMatch() {
    post(); let n = 0;
    for (const r of [...db.rows].filter((x) => x.status === 'unmatched').sort((a, b) => a.line_date.localeCompare(b.line_date))) {
      const c = cands(r).filter((x) => days(x.entry_date, r.line_date) <= 5); if (c.length !== 1) continue;
      const rivals = db.rows.filter((x) => x.status === 'unmatched' && x.amount_fils === r.amount_fils && days(x.line_date, c[0]!.entry_date) <= 5); if (rivals.length > 1) continue;
      r.status = 'matched'; r.journal_line_id = c[0]!.journal_line_id; n++;
    }
    save(); return n;
  },
  async book(id, accountId, memo = '') {
    post(); const r = find(id); if (r.status !== 'unmatched') throw new ApiError('INVALID_STATE'); const bank = bankAccountId(); if (!accountId || accountId === bank) throw new ApiError('INVALID_INPUT', 'account');
    const amt = Math.abs(r.amount_fils); const lines = r.amount_fils > 0 ? [{ account_id: bank, debit_fils: amt }, { account_id: accountId, credit_fils: amt }] : [{ account_id: accountId, debit_fils: amt }, { account_id: bank, credit_fils: amt }];
    const entry = await fakeAccounting.postJournal(r.line_date, memo.trim() || r.description || 'Bank statement line', lines); const jl = bankLedgerLines().find((l) => l.entry_id === entry); r.status = 'matched'; r.journal_line_id = jl?.id ?? null; save(); return entry;
  },
  async summary(asOf) {
    read(); const led = bankLedgerLines().filter((l) => l.date <= asOf); const rows = db.rows.filter((x) => x.line_date <= asOf); const um = rows.filter((x) => x.status === 'unmatched'); const ul = led.filter((l) => !db.rows.some((x) => x.journal_line_id === l.id));
    const s: BankSummary = { as_of: asOf, ledger_balance_fils: led.reduce((n, l) => n + l.net_fils, 0), statement_total_fils: rows.filter((x) => x.status !== 'ignored').reduce((n, x) => n + x.amount_fils, 0), unmatched_statement_fils: um.reduce((n, x) => n + x.amount_fils, 0), unmatched_statement_count: um.length, unmatched_ledger_fils: ul.reduce((n, l) => n + l.net_fils, 0), unmatched_ledger_count: ul.length, reconciled: um.length === 0 && ul.length === 0 };
    return s;
  },
};
