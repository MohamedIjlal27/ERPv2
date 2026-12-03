import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PayError, remainingMinor, setActiveCurrency, type LineDiscount, type PayErrorCode, type ReceiptDoc, type StaffRole } from '@app/core';
import type { KdsTicket, PosApi, PosCashMove, PosSession, PosShift, PosTicket, PosTicketLine, PrinterConfig } from '../types';

/**
 * The register on Supabase (migrations 0006–0008). Money, pricing, routing, approvals and stock all run in
 * SECURITY DEFINER functions; this client only calls them and reads through RLS.
 *
 * Device model: the register is signed in to Supabase Auth as a staff account with the lowest role the
 * counter needs (cashier). Staff unlock it with their PIN; manager-only steps send a manager's PIN, which the
 * server checks. NOT RUN AGAINST A LIVE PROJECT YET.
 */
const DEVICE_KEY = 'pos-device-venue';
const SESSION_KEY = 'sb-pos-session:v1';
const ls = {
  get: (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch { /* ignore */ } },
};

export function supabasePosApi(url: string, anonKey: string): PosApi {
  const sb: SupabaseClient = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  let session: PosSession | null = (() => { const r = ls.get(SESSION_KEY); return r ? (JSON.parse(r) as PosSession) : null; })();
  const me = () => { if (!session) throw new PayError('FORBIDDEN', { reason: 'signed_out' }); return session; };
  const err = (e: { message: string } | null) => {
    if (!e) return;
    const code = (/[A-Z_]{5,}/.exec(e.message)?.[0] ?? 'INTERNAL') as PayErrorCode;
    throw new PayError(code === ('NO_OPEN_SHIFT' as PayErrorCode) ? 'FORBIDDEN' : code, code === ('NO_OPEN_SHIFT' as PayErrorCode) ? { reason: 'no_open_shift' } : undefined);
  };
  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => { const { data, error } = await sb.rpc(fn, args); err(error); return data as T; };
  const q = async <T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> => { const { data, error } = await p; err(error); return data as T; };

  async function venue() {
    const v = await q(sb.from('venues').select('id, name_en, currency, vat_rate_bp, prices_include_vat, charges, slug, organizations(name, trn)').eq('id', me().venueId).single()) as Record<string, any>;
    setActiveCurrency(v.currency);
    return v;
  }

  function toLine(i: Record<string, any>): PosTicketLine {
    const mods = (i.modifiers ?? []) as { name: string; price_delta_minor: number }[];
    return {
      id: i.id, menuItemId: i.menu_item_id, name: i.name, qty: Number(i.qty), unitMinor: Number(i.unit_price_minor),
      modifiers: mods.filter((m) => !m.name.startsWith('Note: ') && m.price_delta_minor >= 0).map((m) => m.name),
      note: mods.find((m) => m.name.startsWith('Note: '))?.name.slice(6) ?? null, seat: i.seat, course: i.course, station: i.station,
      state: i.voided ? 'void' : i.line_state, discount: i.discount as LineDiscount | null, netMinor: i.voided ? 0 : Number(i.line_total_minor), external: !i.menu_item_id,
    };
  }

  async function ticket(id: string): Promise<PosTicket> {
    const b = await q(sb.from('bills').select('*, bill_items(*), pos_tickets(*), tables(label, qr_token), payment_attempts(id, method, channel, amount_minor, tip_minor, captured_at, status, receipts(number))').eq('id', id).single()) as Record<string, any>;
    const t = (Array.isArray(b.pos_tickets) ? b.pos_tickets[0] : b.pos_tickets) as Record<string, any> | null;
    setActiveCurrency(b.currency);
    return {
      id: b.id, kind: t?.kind ?? (b.table_id ? 'dine_in' : 'quick'), label: t?.label ?? (b.tables ? `Table ${b.tables.label}` : 'Sale'), tableId: b.table_id, version: b.version,
      guests: t?.guests ?? 1, status: b.status === 'paid' ? 'paid' : b.status === 'closed' || b.status === 'void' ? 'closed' : 'open',
      lines: ((b.bill_items ?? []) as Record<string, any>[]).sort((x, y) => String(x.created_at).localeCompare(String(y.created_at))).map(toLine),
      orderDiscount: t?.order_discount ?? null, subtotalMinor: Number(b.subtotal_minor), discountMinor: Number(b.discount_minor), chargesMinor: Number(b.charges_minor),
      vatMinor: Number(b.vat_minor), totalMinor: Number(b.total_minor), paidMinor: Number(b.paid_minor), reservedMinor: Number(b.reserved_minor),
      remainingMinor: remainingMinor({ totalMinor: Number(b.total_minor), paidMinor: Number(b.paid_minor), reservedMinor: Number(b.reserved_minor) }),
      firedCourses: t?.fired_courses ?? [1], openedAt: t?.opened_at ?? b.opened_at, openedBy: '–',
      payments: ((b.payment_attempts ?? []) as Record<string, any>[]).filter((a) => a.status === 'captured').map((a) => ({
        id: a.id, method: a.method, channel: a.channel, amountMinor: Number(a.amount_minor), tipMinor: Number(a.tip_minor), at: a.captured_at, receiptNo: a.receipts?.[0]?.number ?? a.receipts?.number ?? null,
      })),
      guestPayPath: b.tables ? `/t/${b.tables.qr_token}` : null,
    };
  }

  const toKds = (k: Record<string, any>): KdsTicket => ({ id: k.id, ticketId: k.bill_id, label: k.label, station: k.station, course: k.course, createdAt: k.created_at, bumpedAt: k.bumped_at, server: session?.name ?? '', items: k.items });

  async function receiptDoc(id: string, receiptNo?: string): Promise<ReceiptDoc> {
    const [t, v] = await Promise.all([ticket(id), venue()]);
    const last = t.payments.at(-1);
    return {
      venueName: v.name_en, legalName: v.organizations?.name ?? '', trn: v.organizations?.trn ?? '', receiptNo: receiptNo ?? last?.receiptNo ?? 'PRO-FORMA', at: new Date().toISOString(),
      label: t.label, currency: v.currency, lines: t.lines.filter((l) => l.state !== 'void').map((l) => ({ qty: l.qty, name: l.name, amountMinor: l.netMinor, notes: l.modifiers })),
      subtotalMinor: t.subtotalMinor, discountMinor: t.discountMinor, chargesMinor: t.chargesMinor, vatMinor: t.vatMinor, vatRateBp: v.vat_rate_bp, totalMinor: t.totalMinor,
      paid: t.payments.map((p) => ({ method: p.method === 'cash' ? 'Cash' : 'Card', amountMinor: p.amountMinor, tipMinor: p.tipMinor })), qrUrl: t.guestPayPath ? `${t.guestPayPath}/bill` : undefined,
    };
  }

  async function shiftView(): Promise<PosShift | null> {
    const sh = await q(sb.from('pos_shifts').select('*, cash_movements(*)').eq('venue_id', me().venueId).is('closed_at', null).maybeSingle()) as Record<string, any> | null;
    if (!sh) return null;
    const moves = ((sh.cash_movements ?? []) as Record<string, any>[]).map((m): PosCashMove => ({ kind: m.kind, amountMinor: Number(m.amount_minor), reason: m.reason, at: m.at, by: '' }));
    const pays = await q(sb.from('payment_attempts').select('method, channel, amount_minor, tip_minor').eq('venue_id', me().venueId).eq('status', 'captured').gte('captured_at', sh.opened_at)) as Record<string, any>[];
    const sum = (f: (a: Record<string, any>) => boolean) => pays.filter(f).reduce((s, a) => s + Number(a.amount_minor), 0);
    return {
      id: sh.id, openedBy: '', openedAt: sh.opened_at, closedAt: sh.closed_at, closedBy: null, moves,
      expectedCashMinor: moves.filter((m) => m.kind !== 'no_sale').reduce((s, m) => s + (m.kind === 'paid_out' || m.kind === 'refund' ? -m.amountMinor : m.amountMinor), 0),
      countedMinor: sh.counted_minor, varianceMinor: sh.variance_minor,
      sales: { count: pays.length, cashMinor: sum((a) => a.method === 'cash'), cardMinor: sum((a) => a.method !== 'cash' && (a.channel === 'pos' || a.channel === 'terminal')), qrMinor: sum((a) => a.channel === 'qr'), tipsMinor: pays.reduce((s, a) => s + Number(a.tip_minor), 0), discountsMinor: 0, voids: 0 },
    };
  }

  const api: PosApi = {
    demoPins: () => [],
    deviceVenue: () => ls.get(DEVICE_KEY) ?? '',
    setDeviceVenue(v) { ls.set(DEVICE_KEY, v); session = null; ls.set(SESSION_KEY, null); },
    async pinSignIn(pin) {
      const { data: auth } = await sb.auth.getSession();
      if (!auth.session) throw new PayError('FORBIDDEN', { reason: 'device_not_signed_in' });
      const venueId = ls.get(DEVICE_KEY);
      if (!venueId) throw new PayError('FORBIDDEN', { reason: 'device_has_no_venue' });
      const rows = await rpc<{ staff_id: string; role: StaffRole; display_name: string }[]>('pos_check_pin', { p_venue: venueId, p_pin: pin });
      const r = rows[0];
      if (!r) throw new PayError('FORBIDDEN', { reason: 'bad_pin' });
      const v = await q(sb.from('venues').select('name_en, currency').eq('id', venueId).single()) as { name_en: string; currency: string };
      setActiveCurrency(v.currency);
      session = { staffId: r.staff_id, name: r.display_name, role: r.role, venueId, venueName: v.name_en };
      ls.set(SESSION_KEY, JSON.stringify(session));
      return session;
    },
    signOut() { session = null; ls.set(SESSION_KEY, null); },
    session: () => session,
    subscribe(fn) {
      const ch = sb.channel(`venue:${session?.venueId ?? 'none'}`, { config: { private: true } }).on('broadcast', { event: '*' }, () => fn()).subscribe();
      return () => { void sb.removeChannel(ch); };
    },
    async checkApprover(pin) {
      const rows = await rpc<{ role: StaffRole; display_name: string }[]>('pos_check_pin', { p_venue: me().venueId, p_pin: pin });
      if (!rows[0] || !['owner', 'manager'].includes(rows[0].role)) throw new PayError('FORBIDDEN');
      return { name: rows[0].display_name, role: rows[0].role };
    },
    async floor() {
      const tables = await q(sb.from('tables').select('id, label, assigned_staff_id, areas(name), bills(id, status, total_minor, paid_minor, reserved_minor, opened_at, bill_items(line_state, voided))').eq('venue_id', me().venueId).eq('active', true).order('label')) as Record<string, any>[];
      return tables.map((t) => {
        const b = ((t.bills ?? []) as Record<string, any>[]).find((x) => ['open', 'part_paid', 'needs_attention'].includes(x.status));
        return {
          tableId: t.id, label: t.label, area: t.areas?.name ?? '', ticketId: b?.id ?? null, totalMinor: Number(b?.total_minor ?? 0),
          remainingMinor: b ? remainingMinor({ totalMinor: Number(b.total_minor), paidMinor: Number(b.paid_minor), reservedMinor: Number(b.reserved_minor) }) : 0,
          minutesOpen: b ? Math.max(0, Math.round((Date.now() - Date.parse(b.opened_at)) / 60_000)) : null, server: null,
          unsent: b ? (b.bill_items as Record<string, any>[]).filter((i) => !i.voided && i.line_state === 'new').length : 0,
        };
      });
    },
    async openTickets() {
      const rows = await q(sb.from('pos_tickets').select('bill_id, kind, label, opened_at, bills!inner(status, total_minor, paid_minor, reserved_minor)').eq('venue_id', me().venueId).neq('kind', 'dine_in').in('bills.status', ['open', 'part_paid'])) as Record<string, any>[];
      return rows.map((r) => ({ id: r.bill_id, kind: r.kind, label: r.label, openedAt: r.opened_at, openedBy: '', totalMinor: Number(r.bills.total_minor), remainingMinor: remainingMinor({ totalMinor: Number(r.bills.total_minor), paidMinor: Number(r.bills.paid_minor), reservedMinor: Number(r.bills.reserved_minor) }) }));
    },
    async openTicket(i) {
      const id = await rpc<string>('pos_open_ticket', { p_venue: me().venueId, p_kind: i.kind, p_table: i.kind === 'dine_in' ? i.tableId : null, p_guests: i.kind === 'dine_in' ? i.guests : 1, p_label: i.kind === 'takeaway' ? `Takeaway · ${i.name}` : null });
      return ticket(id);
    },
    ticket,
    async addLine(id, i) { await rpc('pos_add_line', { p_bill: id, p_item: i.menuItemId, p_modifiers: i.modifierIds, p_qty: i.qty, p_note: i.note ?? null, p_seat: i.seat ?? null, p_course: i.course ?? 1 }); return ticket(id); },
    async setQty(id, line, qty) { await rpc('pos_set_qty', { p_line: line, p_qty: qty }); return ticket(id); },
    async voidLine(id, line, reason, pin) { await rpc('pos_void_line', { p_line: line, p_reason: reason, p_approver_pin: pin ?? null }); return ticket(id); },
    async discountLine(id, line, d, pin) { await rpc('pos_discount_line', { p_line: line, p_discount: d, p_approver_pin: pin ?? null }); return ticket(id); },
    async discountTicket(id, d, pin) { await rpc('pos_discount_ticket', { p_bill: id, p_discount: d, p_approver_pin: pin ?? null }); return ticket(id); },
    async setLineMeta(id, line, m) { await rpc('pos_set_line_meta', { p_line: line, p_seat: m.seat === null ? 0 : m.seat ?? null, p_course: m.course ?? null, p_note: m.note === undefined ? null : m.note ?? '' }); return ticket(id); },
    async send(id) { const ks = await rpc<Record<string, any>[]>('pos_send', { p_bill: id }); return { ticket: await ticket(id), kitchenTickets: ks.length, printed: ks.map(toKds) }; },
    async fireCourse(id, c) { const ks = await rpc<Record<string, any>[]>('pos_fire_course', { p_bill: id, p_course: c }); return { ticket: await ticket(id), kitchenTickets: ks.length, printed: ks.map(toKds) }; },
    async payCash(id, amount, tendered, key) {
      if (tendered < amount) throw new PayError('INVALID_INPUT', { field: 'tendered' });
      const a = await rpc<{ id: string }>('pos_pay_cash', { p_bill: id, p_amount: amount, p_idem: key });
      const r = await q(sb.from('receipts').select('number').eq('attempt_id', a.id).maybeSingle()) as { number: string } | null;
      const receiptNo = r?.number ?? a.id.slice(0, 8);
      return { ticket: await ticket(id), changeMinor: tendered - amount, receiptNo, receipt: { ...(await receiptDoc(id, receiptNo)), changeMinor: tendered - amount } };
    },
    async payCard(id, amount, tip, key) {
      // payment-partner terminal (Edge Function terminal-charge); see replica/softpos-integration.md
      const { data, error } = await sb.functions.invoke('terminal-charge', { body: { billId: id, amountMinor: amount, tipMinor: tip, idempotencyKey: key } });
      if (error) throw new PayError('PSP_ERROR');
      const res = data as { result: 'approved' | 'declined' | 'pending'; attemptId?: string };
      let result: 'approved' | 'declined' = res.result === 'approved' ? 'approved' : 'declined';
      if (res.result === 'pending' && res.attemptId) {
        // the reader is collecting; the partner's webhook settles the payment. Wait up to 2 minutes.
        for (let i = 0; i < 80; i++) {
          await new Promise((r) => setTimeout(r, 1500));
          const a = await q(sb.from('payment_attempts').select('status').eq('id', res.attemptId).single()) as { status: string };
          if (a.status === 'captured') { result = 'approved'; break; }
          if (['failed', 'cancelled', 'expired'].includes(a.status)) break;
        }
      }
      if (result !== 'approved') return { ticket: await ticket(id), result: 'declined', receiptNo: null, receipt: null };
      const r = res.attemptId ? await q(sb.from('receipts').select('number').eq('attempt_id', res.attemptId).maybeSingle()) as { number: string } | null : null;
      return { ticket: await ticket(id), result: 'approved', receiptNo: r?.number ?? null, receipt: await receiptDoc(id, r?.number) };
    },
    async moveTicket(id, table) { await rpc('pos_move_ticket', { p_bill: id, p_table: table }); return ticket(id); },
    currentShift: shiftView,
    async openShift(f) { await rpc('pos_open_shift', { p_venue: me().venueId, p_float: f }); return (await shiftView())!; },
    async cashMove(kind, amt, reason) { await rpc('pos_cash_move', { p_venue: me().venueId, p_kind: kind, p_amount: amt, p_reason: reason }); return (await shiftView())!; },
    async noSale(reason, pin) {
      const approver = pin ? (await rpc<{ staff_id: string }[]>('pos_check_pin', { p_venue: me().venueId, p_pin: pin }))[0]?.staff_id ?? null : null;
      await rpc('pos_cash_move', { p_venue: me().venueId, p_kind: 'no_sale', p_amount: 0, p_reason: reason, p_approver: approver });
      return (await shiftView())!;
    },
    async closeShift(counted) {
      const before = await shiftView();
      const sh = await rpc<Record<string, any>>('pos_close_shift', { p_venue: me().venueId, p_counted: counted });
      return { ...(before as PosShift), closedAt: sh.closed_at, countedMinor: Number(sh.counted_minor), varianceMinor: Number(sh.variance_minor), expectedCashMinor: Number(sh.expected_cash_minor) };
    },
    async kds(station) {
      const rows = (await q(sb.from('kitchen_tickets').select('*').eq('venue_id', me().venueId).eq('station', station).order('created_at').limit(100)) as Record<string, any>[]).map(toKds);
      const active = rows.filter((k) => !k.bumpedAt);
      const all = new Map<string, number>();
      for (const k of active) for (const it of k.items) if (!it.note?.startsWith('VOID')) all.set(it.name, (all.get(it.name) ?? 0) + it.qty);
      return { active, recent: rows.filter((k) => k.bumpedAt).slice(-8).reverse(), allDay: [...all].map(([name, qty]) => ({ name, qty })) };
    },
    async bump(id) { await rpc('kitchen_bump', { p_ticket: id, p_bump: true }); },
    async recall(id) { await rpc('kitchen_bump', { p_ticket: id, p_bump: false }); },
    receipt: (id) => receiptDoc(id),
    async pricing() {
      const v = await venue();
      return { charges: (v.charges ?? []).map((c: Record<string, any>) => ({ code: c.code, label: c.label_i18n ?? { en: c.code }, rateBp: c.rate_bp, vatable: c.vatable ?? true })), vatRateBp: v.vat_rate_bp, pricesIncludeVat: v.prices_include_vat, currency: v.currency, venueName: v.name_en, legalName: v.organizations?.name ?? '', trn: v.organizations?.trn ?? '' };
    },
    async printers() {
      const rows = await q(sb.from('pos_printers').select('*').eq('venue_id', me().venueId)) as Record<string, any>[];
      return rows.map((p): PrinterConfig => ({ id: p.id, name: p.name, role: p.role, connection: p.connection, address: p.address, width: p.width, drawer: p.drawer, autoPrint: p.auto_print }));
    },
    async savePrinter(p) {
      const v = await q(sb.from('venues').select('org_id').eq('id', me().venueId).single()) as { org_id: string };
      const row = { org_id: v.org_id, venue_id: me().venueId, name: p.name, role: p.role, connection: p.connection, address: p.connection === 'epos' ? p.address : null, width: p.width, drawer: p.drawer, auto_print: p.autoPrint };
      await q(p.id ? sb.from('pos_printers').update(row).eq('id', p.id) : sb.from('pos_printers').insert(row));
      return api.printers();
    },
    async removePrinter(id) { await q(sb.from('pos_printers').delete().eq('id', id)); return api.printers(); },
  };
  return api;
}
