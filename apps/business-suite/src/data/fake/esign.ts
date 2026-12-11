import { ApiError } from '../types';
import type { EsignApi, EsignRequest, EsignView } from '../booksTypes';
import { fakeApi, hrHost, notifyChange } from './index';

// Same rules as the database functions (esign_*). Demo only: the "database" is this browser.
const KEY = 'bs:fake:esign:v1';
interface Db { v: 1; seq: number; list: EsignRequest[] }
let db: Db = load();
function load(): Db { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 1) return p; } } catch { /* fresh */ } return { v: 1, seq: 0, list: [] }; }
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
export function resetEsign() { db = { v: 1, seq: 0, list: [] }; save(); }
const need = (a: 'read' | 'create') => { if (!hrHost().can('esign', a)) throw new ApiError('FORBIDDEN'); };
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const token = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const aed = (f: number) => `AED ${(f / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const byToken = (t: string) => { if (!/^[0-9a-f]{32}$/.test(t)) throw new ApiError('NOT_FOUND'); const r = db.list.find((x) => x.token === t); if (!r) throw new ApiError('NOT_FOUND'); return r; };
const expired = (r: EsignRequest) => r.status === 'pending' && Date.parse(r.expires_at) < Date.now();

export const fakeEsign: EsignApi = {
  async me() { const h = hrHost(); return { canRead: h.can('esign', 'read'), canCreate: h.can('esign', 'create') }; },
  async requests() { need('read'); return structuredClone([...db.list].reverse().map((r) => ({ ...r, expired: expired(r) }))); },
  async quotes() { need('read'); const [q, a] = await Promise.all([fakeApi.list('quote').catch(() => []), fakeApi.list('account').catch(() => [])]); return (q as unknown as { id: string; number: string; account_id: string }[]).map((x) => ({ id: x.id, number: x.number, account_name: String(a.find((y) => y.id === x.account_id)?.name ?? '') })); },
  async create(input) {
    need('create'); const days = input.days ?? 14; if (!Number.isInteger(days) || days < 1 || days > 90) throw new ApiError('INVALID_INPUT', 'days'); let title = (input.title ?? '').trim(); let body = input.body ?? ''; let quoteId: string | null = null;
    if (input.kind === 'quote') {
      const q = (await fakeApi.list('quote')).find((x) => x.id === input.quote_id) as unknown as { id: string; number: string; status: string; account_id: string; expires_on: string; net: number; vat: number; grand_total: number; notes: string } | undefined; if (!q) throw new ApiError('NOT_FOUND'); if (!['draft', 'sent', 'accepted'].includes(q.status)) throw new ApiError('INVALID_STATE');
      const ls = await fakeApi.quoteLines(q.id); const acct = (await fakeApi.list('account').catch(() => [])).find((a) => a.id === q.account_id); quoteId = q.id; title = `Quote ${q.number}`;
      body = `Quote ${q.number} for ${acct?.name ?? ''}\nValid until ${q.expires_on || '-'}\n\n${ls.map((l) => `${l.qty} x ${l.description} @ ${aed(l.unit_price)} = ${aed(l.line_net)}`).join('\n')}\n\nBefore VAT ${aed(q.net)}\nVAT 5% ${aed(q.vat)}\nTotal ${aed(q.grand_total)}${q.notes ? `\n\n${q.notes}` : ''}`;
    } else if (input.kind !== 'document') throw new ApiError('INVALID_INPUT', 'kind');
    const email = (input.signer_email ?? '').trim().toLowerCase(); if (!title || title.length > 200 || !body.trim() || body.length > 20000 || !input.signer_name?.trim() || input.signer_name.length > 120 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw new ApiError('INVALID_INPUT', 'values');
    const r: EsignRequest = { id: `es-${++db.seq}`, kind: input.kind, quote_id: quoteId, title, body, body_sha256: await sha(body), signer_name: input.signer_name.trim(), signer_email: email, token: token(), status: 'pending', expires_at: new Date(Date.now() + days * 86_400_000).toISOString(), signed_name: null, signed_at: null, decline_reason: null, created_at: new Date().toISOString(), expired: false };
    db.list.push(r); hrHost().audit('create', 'esign_request', r.id); save(); return r.id;
  },
  async cancel(id) { need('create'); const r = db.list.find((x) => x.id === id); if (!r || r.status !== 'pending') throw new ApiError('INVALID_STATE'); r.status = 'cancelled'; save(); },
  async view(t): Promise<EsignView> { const r = byToken(t); return { title: r.title, body: r.body, sha256: r.body_sha256, signer_name: r.signer_name, status: expired(r) ? 'expired' : r.status, signed_name: r.signed_name, signed_at: r.signed_at, expires_at: r.expires_at, company: (() => { try { return hrHost().companyName; } catch { return ''; } })() }; },
  async sign(t, name, agree) {
    const r = byToken(t); if (r.status === 'signed') throw new ApiError('ALREADY_SIGNED'); if (r.status !== 'pending') throw new ApiError('INVALID_STATE'); if (expired(r)) throw new ApiError('EXPIRED'); if (agree !== true) throw new ApiError('CONSENT_REQUIRED');
    if (!name.trim() || name.length > 120) throw new ApiError('INVALID_INPUT', 'name'); if (norm(name) !== norm(r.signer_name)) throw new ApiError('NAME_MISMATCH');
    r.status = 'signed'; r.signed_name = name.trim().replace(/\s+/g, ' '); r.signed_at = new Date().toISOString(); save();
  },
  async decline(t, reason) { const r = byToken(t); if (r.status !== 'pending' || expired(r)) throw new ApiError('INVALID_STATE'); r.status = 'declined'; r.decline_reason = reason.trim().slice(0, 500); save(); },
};
