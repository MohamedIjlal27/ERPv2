import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { memberDiscountMinor, offerValidNow } from '@app/core';
import type { Repo } from './handlers/index';

/**
 * Repo backed by Supabase. `admin` uses the service-role key (server only, never shipped to clients);
 * reserve() runs as the calling user so RLS + the function's own checks apply.
 * NOT RUN AGAINST A LIVE PROJECT YET: the SQL it calls is tested on local Postgres (supabase/tests).
 */
export function supabaseRepo(url: string, serviceKey: string, anonKey: string): Repo {
  const admin: SupabaseClient = createClient(url, serviceKey, { auth: { persistSession: false } });
  const asUser = (jwt: string) => createClient(url, anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${jwt}` } } });
  const one = async <T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T | null> => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data;
  };

  return {
    async rateLimit(key, limit, windowSec) {
      return (await one(admin.rpc('hit_rate_limit', { p_key: key, p_limit: limit, p_window_sec: windowSec }))) === true;
    },
    async bindGuest(qrToken, userId) {
      const t = (await one(admin.from('tables').select('id, venue_id, label').eq('qr_token', qrToken).eq('active', true).maybeSingle())) as { id: string; venue_id: string; label: string } | null;
      if (!t) return null;
      await one(admin.from('guest_sessions').insert({ user_id: userId, venue_id: t.venue_id, table_id: t.id }));
      return { venueId: t.venue_id, tableId: t.id, tableLabel: t.label };
    },
    async billVenue(billId) {
      return ((await one(admin.from('bills').select('venue_id').eq('id', billId).maybeSingle())) as { venue_id: string } | null)?.venue_id ?? null;
    },
    async dinerId(userId) {
      return ((await one(admin.from('diners').select('id').eq('user_id', userId).is('deleted_at', null).maybeSingle())) as { id: string } | null)?.id ?? null;
    },
    async memberDiscount(venueId, userId, shareMinor) {
      const diner = await this.dinerId(userId);
      if (!diner) return null;
      const sub = await one(admin.from('subscriptions').select('status').eq('diner_id', diner).in('status', ['trialing', 'active']).maybeSingle());
      if (!sub) return null;
      const offers = ((await one(admin.from('offers').select('pct_bp, max_discount_minor, schedule, valid_to').eq('venue_id', venueId).eq('type', 'pct_off_bill').eq('active', true))) ?? []) as { pct_bp: number; max_discount_minor: number | null; schedule: { days: number[]; from: string; to: string } | null; valid_to: string | null }[];
      const best = offers.filter((o) => offerValidNow({ schedule: o.schedule, validTo: o.valid_to })).sort((a, b) => b.pct_bp - a.pct_bp)[0];
      if (!best) return null;
      const d = memberDiscountMinor(shareMinor, best.pct_bp, best.max_discount_minor);
      return d > 0 ? { dinerId: diner, discountMinor: d } : null;
    },
    async reserve(jwt, a) {
      const r = await one(asUser(jwt).rpc('reserve_bill_share', {
        p_bill: a.billId, p_bill_version: a.billVersion, p_mode: a.mode, p_share: a.shareMinor, p_tip: a.tipMinor, p_idem: a.idempotencyKey,
        p_items: a.items, p_member_discount: a.memberDiscountMinor, p_diner: a.dinerId, p_points: a.points,
      }));
      const row = r as { id: string; amount_minor: number; status: string };
      return { id: row.id, amountMinor: Number(row.amount_minor), status: row.status };
    },
    async attempt(id) {
      const a = (await one(admin.from('payment_attempts').select('id, payer_user_id, venue_id, amount_minor, currency, status, psp, psp_session_ref, psp_payment_ref').eq('id', id).maybeSingle())) as Record<string, unknown> | null;
      if (!a) return null;
      const refunds = ((await one(admin.from('refunds').select('amount_minor, status').eq('attempt_id', id))) ?? []) as { amount_minor: number; status: string }[];
      return {
        id: String(a.id), payerUserId: (a.payer_user_id as string) ?? null, venueId: String(a.venue_id), amountMinor: Number(a.amount_minor), currency: String(a.currency ?? 'AED'), status: String(a.status),
        psp: String(a.psp), sessionRef: (a.psp_session_ref as string) ?? null, paymentRef: (a.psp_payment_ref as string) ?? null,
        refundedMinor: refunds.filter((r) => r.status !== 'failed').reduce((s, r) => s + Number(r.amount_minor), 0),
      };
    },
    async setPending(id, psp, sessionRef, method) {
      await one(admin.from('payment_attempts').update({ status: 'pending', psp, psp_session_ref: sessionRef, method }).eq('id', id).in('status', ['reserved', 'pending']));
    },
    async recordEvent(provider, eventId, type, payload) {
      const { error } = await admin.from('provider_events').insert({ provider, event_id: eventId, type, payload, signature_ok: true });
      if (error && /duplicate key/i.test(error.message)) return false; // dedupe: unique (provider, event_id)
      if (error) throw new Error(error.message);
      return true;
    },
    async markEvent(provider, eventId, err) {
      await one(admin.from('provider_events').update(err ? { last_error: err, attempts: 1 } : { processed_at: new Date().toISOString(), last_error: null }).eq('provider', provider).eq('event_id', eventId));
    },
    async attemptBySession(psp, sessionRef) {
      return ((await one(admin.from('payment_attempts').select('id').eq('psp', psp).eq('psp_session_ref', sessionRef).maybeSingle())) as { id: string } | null)?.id ?? null;
    },
    async capture(attemptId, paymentRef, method, brand, last4) {
      await one(admin.rpc('capture_attempt', { p_attempt: attemptId, p_psp_ref: paymentRef, p_method: method, p_brand: brand, p_last4: last4 }));
    },
    async release(attemptId, to, code) {
      await one(admin.rpc('release_reservation', { p_attempt: attemptId, p_to: to, p_code: code }));
    },
    async staffRole(userId, venueId) {
      const venue = (await one(admin.from('venues').select('org_id').eq('id', venueId).maybeSingle())) as { org_id: string } | null;
      if (!venue) return null;
      const rows = ((await one(admin.from('staff_roles').select('role, venue_id, staff_members!inner(user_id, active)').eq('org_id', venue.org_id).eq('staff_members.user_id', userId).eq('staff_members.active', true))) ?? []) as { role: 'owner' | 'manager' | 'cashier' | 'waiter'; venue_id: string | null }[];
      const ok = rows.filter((r) => r.venue_id === null || r.venue_id === venueId).map((r) => r.role);
      return (['owner', 'manager', 'cashier', 'waiter'] as const).find((r) => ok.includes(r)) ?? null;
    },
    async staffId(userId, venueId) {
      const venue = (await one(admin.from('venues').select('org_id').eq('id', venueId).maybeSingle())) as { org_id: string } | null;
      if (!venue) return null;
      return ((await one(admin.from('staff_members').select('id').eq('org_id', venue.org_id).eq('user_id', userId).maybeSingle())) as { id: string } | null)?.id ?? null;
    },
    async createRefund(r) {
      const venue = (await one(admin.from('venues').select('org_id').eq('id', r.venueId).single())) as { org_id: string };
      const { data, error } = await admin.from('refunds').insert({ org_id: venue.org_id, venue_id: r.venueId, attempt_id: r.attemptId, amount_minor: r.amountMinor, reason: r.reason, idempotency_key: r.idempotencyKey, requested_by: r.staffId }).select('id, status').single();
      if (!error) return { id: data.id as string, status: data.status as string, created: true };
      if (!/duplicate key/i.test(error.message)) throw new Error(error.message);
      const ex = (await one(admin.from('refunds').select('id, status').eq('venue_id', r.venueId).eq('idempotency_key', r.idempotencyKey).single())) as { id: string; status: string };
      return { ...ex, created: false };
    },
    async setRefund(id, patch) {
      await one(admin.from('refunds').update({ status: patch.status, ...(patch.pspRefundRef ? { psp_refund_ref: patch.pspRefundRef } : {}) }).eq('id', id));
    },
    async refundByPspRef(ref) {
      return ((await one(admin.from('refunds').select('id').eq('psp_refund_ref', ref).maybeSingle())) as { id: string } | null)?.id ?? null;
    },
    async updateSubscription(ref, status, periodEnd, chargedAt) {
      await one(admin.from('subscriptions').update({ status, ...(periodEnd ? { current_period_end: periodEnd } : {}), ...(chargedAt ? { last_charge_at: chargedAt } : {}) }).eq('psp_subscription_ref', ref));
    },
    async insertLead(l) {
      await one(admin.from('leads').insert({ name: l.name, venue_name: l.venueName, phone: l.phone, email: l.email || null, city: l.city, tables_bucket: l.tablesBucket, products: l.products, pos_system: l.posSystem || null, consent_contact: l.consentContact, source: 'website' }));
    },
    async openCase(attemptId, reason, text) {
      return String(await one(admin.rpc('open_support_case', { p_attempt: attemptId, p_reason: reason, p_text: text })));
    },
    async terminalReader(venueId) {
      const r = (await one(admin.from('terminal_devices').select('adapter, adapter_device_ref').eq('venue_id', venueId).eq('status', 'active').neq('adapter', 'fake').limit(1).maybeSingle())) as { adapter: string; adapter_device_ref: string | null } | null;
      return r ? { adapter: r.adapter, ref: r.adapter_device_ref } : null;
    },
    async markTerminal(attemptId, provider, ref) {
      await one(admin.from('payment_attempts').update({ channel: 'terminal', psp: provider, psp_session_ref: ref, method: 'card', status: 'pending' }).eq('id', attemptId).in('status', ['reserved', 'pending']));
    },
    async billVersion(billId) {
      return ((await one(admin.from('bills').select('version').eq('id', billId).maybeSingle())) as { version: number } | null)?.version ?? null;
    },
    async invoiceSource(attemptId) {
      const a = (await one(admin.from('payment_attempts').select('org_id, venue_id, status, share_minor, method, currency, bill_id, receipts(number), bills(total_minor, vat_minor, charges_minor, discount_minor, bill_items(name, qty, line_total_minor, voided))').eq('id', attemptId).maybeSingle())) as Record<string, any> | null;
      if (!a) return null;
      const v = (await one(admin.from('venues').select('vat_rate_bp, address, city, emirate, organizations(name, trn)').eq('id', a.venue_id).single())) as Record<string, any>;
      const ex = (await one(admin.from('e_invoices').select('number, asp_status, xml').eq('attempt_id', attemptId).neq('asp_status', 'rejected').maybeSingle())) as Record<string, any> | null;
      const b = a.bills as Record<string, any> | null;
      return {
        orgId: a.org_id, venueId: a.venue_id, status: a.status, shareMinor: Number(a.share_minor), method: a.method, currency: a.currency, receiptNo: a.receipts?.[0]?.number ?? a.receipts?.number ?? null, vatRateBp: v.vat_rate_bp,
        seller: { legalName: v.organizations?.name ?? '', trn: v.organizations?.trn ?? '', street: v.address ?? '', city: v.city, emirate: v.emirate },
        bill: b ? { totalMinor: Number(b.total_minor), vatMinor: Number(b.vat_minor), chargesMinor: Number(b.charges_minor), discountMinor: Number(b.discount_minor), lines: (b.bill_items as Record<string, any>[]).filter((x) => !x.voided).map((x) => ({ name: x.name, qty: Number(x.qty), amountMinor: Number(x.line_total_minor) })) } : null,
        existing: ex ? { number: ex.number, status: ex.asp_status, xml: ex.xml } : null,
      };
    },
    async nextEInvoiceNumber(orgId) {
      return String(await one(admin.rpc('next_einvoice_number', { p_org: orgId })));
    },
    async saveEInvoice(r) {
      await one(admin.from('e_invoices').insert({ org_id: r.orgId, venue_id: r.venueId, attempt_id: r.attemptId, number: r.number, buyer: r.buyer, total_minor: r.totalMinor, currency: r.currency, xml: r.xml, asp: r.asp, asp_status: r.status, asp_ref: r.ref, asp_message: r.message }));
    },
    async guestBound(userId, tableId) {
      return (await one(admin.rpc('guest_bound', { p_user: userId, p_table: tableId }))) === true;
    },
    async notifyTable(tableId, type, title, body) {
      const t = (await one(admin.from('tables').select('org_id, venue_id, assigned_staff_id, label').eq('id', tableId).maybeSingle())) as { org_id: string; venue_id: string; assigned_staff_id: string | null; label: string } | null;
      if (!t?.assigned_staff_id) return;
      await one(admin.from('notifications').insert({ org_id: t.org_id, venue_id: t.venue_id, recipient_staff_id: t.assigned_staff_id, type, payload: { title: `${title} (table ${t.label})`, body } }));
    },
  };
}
