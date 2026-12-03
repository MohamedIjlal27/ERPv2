import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { setActiveCurrency, type Bill, type BillStatus } from '@app/core';
import type { Attempt, DataApi, GuestContext, Menu, PaymentLinkPublic } from '../types';

/**
 * Guest data layer on Supabase: anonymous auth, RLS-scoped reads, guest-safe RPCs (migration 0004)
 * and Edge Functions for anything that moves money. The anon key is public by design; the
 * service-role key never reaches a client.
 * NOT RUN AGAINST A LIVE PROJECT: needs your Supabase project (see replica/backend.md).
 */
const OPEN: BillStatus[] = ['open', 'part_paid', 'needs_attention'];

export function supabaseGuestApi(url: string, anonKey: string): DataApi {
  const sb: SupabaseClient = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } });

  async function ensureUser(): Promise<string> {
    const { data } = await sb.auth.getSession();
    if (data.session) return data.session.user.id;
    const r = await sb.auth.signInAnonymously();
    if (r.error || !r.data.user) throw new Error('AUTH_FAILED');
    return r.data.user.id;
  }
  async function fn<T>(name: string, body: object): Promise<T> {
    await ensureUser();
    const { data, error } = await sb.functions.invoke(name, { body: body as Record<string, unknown> });
    if (error) {
      const ctx = (error as { context?: Response }).context;
      const code = ctx ? ((await ctx.json().catch(() => ({}))) as { error?: string }).error : undefined;
      throw new Error(code ?? 'NETWORK');
    }
    return data as T;
  }
  async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw new Error(/[A-Z_]{5,}/.exec(error.message)?.[0] ?? 'INTERNAL');
    return data as T;
  }

  const toBill = (b: Record<string, any>): Bill => ({
    id: b.id, venueId: b.venue_id, tableId: b.table_id, version: b.version, status: b.status, currency: b.currency,
    subtotalMinor: Number(b.subtotal_minor), chargesMinor: Number(b.charges_minor), discountMinor: Number(b.discount_minor),
    vatMinor: Number(b.vat_minor), totalMinor: Number(b.total_minor), paidMinor: Number(b.paid_minor), reservedMinor: Number(b.reserved_minor),
    openedAt: b.opened_at,
    charges: Number(b.charges_minor) > 0 ? [{ code: 'service', label: { en: 'Service charge', ar: 'رسوم الخدمة' }, amountMinor: Number(b.charges_minor) }] : [],
    items: ((b.bill_items ?? []) as Record<string, any>[]).sort((x, y) => x.sort - y.sort).map((i) => ({
      id: i.id, name: i.name, nameAr: i.name_ar, qty: Number(i.qty), unitPriceMinor: Number(i.unit_price_minor), lineTotalMinor: Number(i.line_total_minor),
      modifiers: (i.modifiers ?? []).map((m: any) => ({ name: String(m.name), priceDeltaMinor: Number(m.price_delta_minor ?? m.priceDeltaMinor ?? 0) })),
      voided: i.voided, claimedQty: Number(i.claimed_qty),
    })),
  });
  const toAttempt = (a: Record<string, any>): Attempt => ({
    id: a.id, billId: a.bill_id, linkId: a.link_id, status: a.status, splitMode: a.channel === 'link' ? 'link' : a.split_mode,
    shareMinor: Number(a.share_minor), tipMinor: Number(a.tip_minor), discountMinor: Number(a.discount_minor), amountMinor: Number(a.amount_minor),
    method: a.method === 'tap' ? null : a.method, cardLast4: a.card_last4, receiptNo: a.receipts?.[0]?.number ?? a.receipts?.number ?? null,
    failureCode: a.failure_code, reservedUntil: a.reserved_until, createdAt: a.created_at, capturedAt: a.captured_at,
  });

  const api: DataApi = {
    mode: 'supabase',
    async guestSession(qrToken) {
      const sessionId = await ensureUser();
      const t = await fn<{ tableId: string }>('guest-session', { qrToken });
      const c = await rpc<Omit<GuestContext, 'sessionId'>>('guest_context', { p_table: t.tableId });
      setActiveCurrency(c.venue.currency); // every amount on the guest's screens uses the venue's currency
      return { sessionId, ...c };
    },
    async getOpenBill(tableId) {
      const { data, error } = await sb.from('bills').select('*, bill_items(*)').eq('table_id', tableId).in('status', OPEN).eq('bill_items.voided', false).maybeSingle();
      if (error) throw new Error('INTERNAL');
      if (data) return toBill(data);
      // S15: show "All paid" for a bill settled in the last 30 minutes
      const since = new Date(Date.now() - 30 * 60_000).toISOString();
      const { data: paid } = await sb.from('bills').select('*, bill_items(*)').eq('table_id', tableId).eq('status', 'paid').gte('updated_at', since).order('updated_at', { ascending: false }).limit(1).maybeSingle();
      return paid ? toBill(paid) : null;
    },
    subscribeTable(tableId, onChange) {
      const ch = sb.channel(`table:${tableId}`, { config: { private: true } }).on('broadcast', { event: 'bill_updated' }, () => onChange()).subscribe();
      return () => { void sb.removeChannel(ch); };
    },
    async reserve(i) {
      const r = await fn<{ id: string }>('pay-reserve', {
        billId: i.billId, billVersion: i.billVersion, mode: i.mode, shareMinor: i.shareMinor, tipMinor: i.tipMinor, idempotencyKey: i.idempotencyKey,
        items: i.items?.map((x) => ({ itemId: x.itemId, qty: x.qty, amountMinor: x.amountMinor })), applyMemberDiscount: i.applyMemberDiscount, redeemPoints: i.redeemPoints,
      });
      return api.getAttempt(r.id);
    },
    startPayment: (attemptId, method, returnPath) => fn('pay-start', { attemptId, method, returnPath }),
    async getAttempt(id) {
      const { data, error } = await sb.from('payment_attempts').select('*, receipts(number)').eq('id', id).maybeSingle();
      if (error || !data) throw new Error('NOT_FOUND');
      return toAttempt(data);
    },
    async cancelAttempt(id) { await rpc('cancel_my_attempt', { p_attempt: id }); },
    async submitReview(id, rating, comment) { return rpc('submit_review', { p_attempt: id, p_rating: rating, p_comment: comment ?? null }); },
    async sendReceipt() { throw new Error('NOT_CONFIGURED'); }, // needs an email provider (Resend/Postmark) + your domain: replica/backend.md
    getMenu: (venueId) => rpc<Menu>('public_menu', { p_venue: venueId }),
    async getLink(code) {
      const l = await rpc<PaymentLinkPublic | null>('public_link', { p_code: code });
      if (!l) throw new Error('NOT_FOUND');
      return l;
    },
    createLead: (l) => fn('lead-create', l),
    async askForCardMachine(tableId) { await fn('card-machine', { tableId }); },
    reportProblem: (attemptId, reason, text) => fn('report-problem', { attemptId, reason, text }),
    async reserveLink() { throw new Error('NOT_CONFIGURED'); }, // link-reserve Edge Function not written yet: replica/backend.md
  };
  return api;
}
