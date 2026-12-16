import { fakeLlm, type LlmAdapter } from '@/core/scoring';
import { makeSqlApi } from '../api/crm';
import { SbCtx } from '../api/ctx';
import { makeSqlAccounting, makeSqlManufacturing, makeSqlMarketing, makeSqlProjects, makeSqlPurchasing, makeSqlWarehouses, makeSqlAssets, makeSqlBank, makeSqlInvoicing, makeSqlEsign } from '../api/books';
import { makeSqlDesk, makeSqlPortal } from '../api/desk';
import { makeSqlHr } from '../api/hr';
import { makeSqlExtras } from '../api/extras';
import { makeSqlShop } from '../api/shop';
import type { Sb, SbError, SbFiles, SbQuery, SbResult } from '../api/types';

/**
 * The data layers on the business-suite Node server (server/). The server speaks the same small query format the adapter already uses,
 * so the CRM, HR and shop code is shared with the SQL adapter. The sign-in token is kept in the browser (localStorage) on the web.
 */
const KEY = 'bs:server:token';
const store = {
  get: (): string | null => { try { return globalThis.localStorage?.getItem(KEY) ?? null; } catch { return null; } },
  set: (v: string | null) => { try { if (v) globalThis.localStorage?.setItem(KEY, v); else globalThis.localStorage?.removeItem(KEY); } catch { /* private mode: the session lasts until reload */ } },
};

export function makeServerSb(baseUrl: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): Sb & { forget(): void; currentToken(): string } {
  let memory: string | null = null; const token = () => memory ?? store.get(); const setToken = (t: string | null) => { memory = t; store.set(t); };
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}): Promise<SbResult> => {
    let r: Response;
    try { const t = token(); r = await fetchImpl(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}), ...headers }, body: JSON.stringify(body) }); }
    catch { return { data: null, error: { message: 'NETWORK_ERROR' } }; }
    let j: Record<string, unknown> = {}; try { j = (await r.json()) as Record<string, unknown>; } catch { /* empty */ }
    if (r.status === 401 && token()) setToken(null);
    if (!r.ok) { const e: SbError = { message: String(j.message ?? j.error ?? `HTTP_${r.status}`), details: (j.details ?? j.detail ?? null) as string | null, code: (j.code ?? null) as string | null }; return { data: null, error: e }; }
    return { data: ('data' in j ? j.data : j) as never, error: null };
  };
  class Query implements SbQuery {
    private spec: { table: string; mode: string; cols?: string; filters: { op: string; col: string; val: unknown }[]; order?: { col: string; asc: boolean }; limit?: number; single?: boolean; body?: unknown };
    constructor(table: string) { this.spec = { table, mode: 'select', filters: [] }; }
    select(c = '*') { if (this.spec.mode === 'select') this.spec.cols = c; return this; }
    insert(rows: object | object[]) { this.spec.mode = 'insert'; this.spec.body = rows; return this; }
    update(p: object) { this.spec.mode = 'update'; this.spec.body = p; return this; }
    delete() { this.spec.mode = 'delete'; return this; }
    eq(col: string, val: unknown) { this.spec.filters.push({ op: 'eq', col, val }); return this; }
    neq(col: string, val: unknown) { this.spec.filters.push({ op: 'neq', col, val }); return this; }
    in(col: string, val: unknown[]) { this.spec.filters.push({ op: 'in', col, val }); return this; }
    order(col: string, o?: { ascending?: boolean }) { this.spec.order = { col, asc: o?.ascending !== false }; return this; }
    limit(n: number) { this.spec.limit = n; return this; }
    maybeSingle() { this.spec.single = true; return this; }
    then<A = SbResult, B = never>(ok?: ((v: SbResult) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> { return post('/rest', this.spec).then(ok, bad); }
  }
  const authHeader = (): Record<string, string> => { const t = token(); return t ? { authorization: `Bearer ${t}` } : {}; };
  const errOf = async (r: Response): Promise<SbError> => { let j: Record<string, unknown> = {}; try { j = (await r.json()) as Record<string, unknown>; } catch { /* */ } return { message: String(j.message ?? j.error ?? `HTTP_${r.status}`), details: (j.details ?? j.detail ?? null) as string | null }; };
  const files: SbFiles = {
    async put(q, body) {
      try {
        const r = await fetchImpl(`${baseUrl}/files?${new URLSearchParams({ type: q.type, id: q.id, name: q.name })}`, { method: 'PUT', headers: { 'content-type': q.mime, ...authHeader() }, body });
        if (!r.ok) return { data: null, error: await errOf(r) }; return { data: ((await r.json()) as { data: { id: string } }).data, error: null };
      } catch { return { data: null, error: { message: 'NETWORK_ERROR' } }; }
    },
    async get(id) {
      try {
        const r = await fetchImpl(`${baseUrl}/files/${encodeURIComponent(id)}`, { headers: authHeader() }); if (!r.ok) return { data: null, error: await errOf(r) };
        const cd = r.headers.get('content-disposition') ?? ''; const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ?? 'file'); return { data: { name, blob: await r.blob() }, error: null };
      } catch { return { data: null, error: { message: 'NETWORK_ERROR' } }; }
    },
    async putPortal(q, body) {
      try {
        const r = await fetchImpl(`${baseUrl}/portal/ticket-file?${new URLSearchParams({ slug: q.slug, number: String(q.number), token: q.token, name: q.name })}`, { method: 'PUT', headers: { 'content-type': q.mime }, body });
        if (!r.ok) return { data: null, error: await errOf(r) }; return { data: ((await r.json()) as { data: { id: string } }).data, error: null };
      } catch { return { data: null, error: { message: 'NETWORK_ERROR' } }; }
    },
    remove: (id) => post(`/files/${encodeURIComponent(id)}/delete`, {}),
  };
  return {
    forget: () => setToken(null), currentToken: () => token() ?? '', files,
    from: (t) => new Query(t),
    rpc: (fn, args = {}) => post(`/rpc/${encodeURIComponent(fn)}`, { args }),
    functions: { invoke: (name, o) => post(`/functions/${encodeURIComponent(name)}`, o?.body ?? {}) },
    auth: {
      customer: {
        async requestCode(slug, email) { const r = await post('/auth/customer/otp', { slug, email }); return { error: r.error }; },
        async verifyCode(slug, email, t) {
          const r = await post('/auth/customer/verify', { slug, email, token: t }); if (r.error) return { data: { user: null }, error: r.error };
          const d = r.data as { access_token: string; user: { id: string } }; setToken(d.access_token); return { data: { user: d.user }, error: null };
        },
      },
      async signInWithOtp({ email }) { const r = await post('/auth/otp', { email }); return { error: r.error }; },
      async verifyOtp({ email, token: t }) {
        const r = await post('/auth/verify', { email, token: t }); if (r.error) return { data: { user: null }, error: r.error };
        const d = r.data as { access_token: string; user: { id: string } }; setToken(d.access_token); return { data: { user: d.user }, error: null };
      },
      async getSession() {
        if (!token()) return { data: { session: null } };
        const r = await post('/auth/session', {}); const u = (r.data as { user?: { id: string } | null } | null)?.user; if (!u) { setToken(null); return { data: { session: null } }; }
        return { data: { session: { user: { id: u.id } } } };
      },
      async signOut() { if (token()) await post('/auth/logout', {}); setToken(null); return { error: null }; },
    },
  };
}

export function createServerKit(baseUrl = process.env.EXPO_PUBLIC_API_URL ?? '') {
  const client = makeServerSb(baseUrl); let llm: LlmAdapter = fakeLlm; const ctx = new SbCtx(client);
  return { api: makeSqlApi(ctx, () => llm), hr: makeSqlHr(ctx), extras: makeSqlExtras(ctx), shop: makeSqlShop(ctx), desk: makeSqlDesk(ctx), purchasing: makeSqlPurchasing(ctx), accounting: makeSqlAccounting(ctx), manufacturing: makeSqlManufacturing(ctx), warehouses: makeSqlWarehouses(ctx), assets: makeSqlAssets(ctx), bank: makeSqlBank(ctx), invoicing: makeSqlInvoicing(ctx), esign: makeSqlEsign(ctx), projects: makeSqlProjects(ctx), marketing: makeSqlMarketing(ctx), portal: makeSqlPortal(ctx), setLlm: (a: LlmAdapter) => { llm = a; } };
}
