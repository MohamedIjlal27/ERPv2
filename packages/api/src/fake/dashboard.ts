import { can, mulBp, PayError, PLACEHOLDER_FEE_BP, refundableMinor, validateSettings, type Action, type StaffRole } from '@app/core';
import type { DashboardApi, PaymentDetail, PaymentRow, Range, ReconDay, StaffSession } from '../types';
import { audit, read, subscribe, tx, type AttemptRow, type FakeDb } from './store';

const SESSION_KEY = 'fake-staff-session';
const DAY = 86_400_000;

const dubaiDate = (iso: string | number | Date) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

function inRange(iso: string, range: Range): boolean {
  const days = range === 'today' ? 1 : range === '7d' ? 7 : 30;
  const from = dubaiDate(Date.now() - (days - 1) * DAY);
  return dubaiDate(iso) >= from;
}

function wait(ms = 150 + Math.random() * 150) {
  return new Promise((r) => setTimeout(r, ms));
}

let cached: StaffSession | null = null;
function currentSession(): StaffSession | null {
  if (cached) return cached;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    cached = raw ? (JSON.parse(raw) as StaffSession) : null;
  } catch {
    cached = null;
  }
  return cached;
}

function guard(action: Action): StaffSession {
  const s = currentSession();
  if (!s) throw new PayError('FORBIDDEN', { reason: 'signed_out' });
  if (!can(s.role, action)) throw new PayError('FORBIDDEN', { action });
  return s;
}

const captured = (db: FakeDb) => Object.values(db.attempts).filter((a) => a.status === 'captured' && a.capturedAt);

function toRow(db: FakeDb, a: AttemptRow): PaymentRow {
  const table = db.tables.find((t) => t.id === a.tableId);
  const staff = db.staff.find((s) => s.id === a.staffId);
  const status: PaymentRow['status'] =
    a.status === 'captured' && a.refundedMinor >= a.amountMinor ? 'refunded' : a.status === 'captured' && a.refundedMinor > 0 ? 'part_refunded' : a.status;
  return {
    id: a.id, at: a.capturedAt ?? a.createdAt, tableLabel: table?.label ?? null, linkCode: a.linkId, channel: a.channel ?? (a.linkId ? 'link' : 'qr'),
    method: a.method, status, splitMode: a.splitMode, shareMinor: a.shareMinor, tipMinor: a.tipMinor, amountMinor: a.amountMinor,
    refundedMinor: a.refundedMinor, staffName: staff?.name ?? null, receiptNo: a.receiptNo, cardLast4: a.cardLast4, rating: a.rating,
  };
}

function recon(db: FakeDb, range: Range): ReconDay[] {
  const days = range === 'today' ? 1 : range === '7d' ? 7 : 30;
  const out: ReconDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = dubaiDate(Date.now() - i * DAY);
    const list = captured(db).filter((a) => dubaiDate(a.capturedAt!) === date);
    if (!list.length && i > 0) continue;
    const gross = list.reduce((s, a) => s + a.shareMinor, 0);
    const tips = list.reduce((s, a) => s + a.tipMinor, 0);
    const refunds = Object.values(db.refunds).filter((r) => r.status === 'succeeded' && dubaiDate(r.createdAt) === date).reduce((s, r) => s + r.amountMinor, 0);
    const fees = mulBp(gross + tips, PLACEHOLDER_FEE_BP);
    const net = gross + tips - refunds - fees;
    // Demo: the POS end-of-day total disagrees on one day (an item voided in the POS after payment).
    const posTotal = i === 4 ? gross + 4_500 : gross;
    const settled = i >= 2;
    out.push({
      date, payments: list.length, grossMinor: gross, tipsMinor: tips, refundsMinor: refunds, feesMinor: fees, netMinor: net,
      posTotalMinor: posTotal, payoutMinor: settled ? net : null,
      status: !settled ? 'open' : posTotal !== gross ? 'mismatch' : 'matched',
    });
  }
  return out;
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n');
const aed = (minor: number) => (minor / 100).toFixed(2);

export const fakeDashboard: DashboardApi = {
  demoRoles() {
    return read((db) => db.staff.filter((s) => s.active).map((s) => ({ staffId: s.id, name: s.name, role: s.role })));
  },

  async signIn(staffId) {
    await wait();
    const s = read((db) => {
      const st = db.staff.find((x) => x.id === staffId && x.active);
      if (!st) throw new PayError('FORBIDDEN');
      return { staffId: st.id, name: st.name, role: st.role, venueName: db.venue.name.en } satisfies StaffSession;
    });
    cached = s;
    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    } catch {
      /* in-memory only */
    }
    return s;
  },

  async signOut() {
    cached = null;
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
  },

  session: currentSession,

  subscribe(onChange) {
    return subscribe(onChange);
  },

  async overview(range) {
    guard('overview.view');
    await wait();
    return read((db) => {
      const list = captured(db).filter((a) => inRange(a.capturedAt!, range));
      const gross = list.reduce((s, a) => s + a.shareMinor, 0);
      const tips = list.reduce((s, a) => s + a.tipMinor, 0);
      const refunds = Object.values(db.refunds).filter((r) => r.status === 'succeeded' && inRange(r.createdAt, range)).reduce((s, r) => s + r.amountMinor, 0);
      const rated = list.filter((a) => a.rating !== null);
      const days = range === 'today' ? 1 : range === '7d' ? 7 : 14;
      const byDay = Array.from({ length: days }, (_, i) => {
        const date = dubaiDate(Date.now() - (days - 1 - i) * DAY);
        return { date, grossMinor: captured(db).filter((a) => dubaiDate(a.capturedAt!) === date).reduce((s, a) => s + a.shareMinor, 0) };
      });
      const methods = new Map<string, number>();
      list.forEach((a) => methods.set(a.method ?? 'other', (methods.get(a.method ?? 'other') ?? 0) + 1));
      return {
        grossMinor: gross, tipsMinor: tips, refundsMinor: refunds, payments: list.length,
        avgTicketMinor: list.length ? Math.round(gross / list.length) : 0,
        tipRateBp: gross ? Math.round((tips / gross) * 10_000) : 0,
        ratingAvg: rated.length ? rated.reduce((s, a) => s + (a.rating ?? 0), 0) / rated.length : null,
        ratingCount: rated.length,
        openTables: Object.keys(db.openBillByTable).length,
        byDay,
        byMethod: [...methods.entries()].map(([method, count]) => ({ method, count })).sort((a, b) => b.count - a.count),
      };
    });
  },

  async listPayments({ range, status, method, q }) {
    const s = guard('payments.view');
    await wait();
    return read((db) =>
      Object.values(db.attempts)
        .filter((a) => ['captured', 'failed', 'pending', 'unknown'].includes(a.status))
        .filter((a) => inRange(a.capturedAt ?? a.createdAt, range))
        .filter((a) => (s.role === 'waiter' ? a.staffId === s.staffId : true)) // waiters see their own tables only
        .map((a) => toRow(db, a))
        .filter((r) => !status || r.status === status)
        .filter((r) => !method || r.method === method)
        .filter((r) => !q || [r.receiptNo, r.tableLabel, r.staffName, r.cardLast4, r.linkCode].some((v) => v?.toLowerCase().includes(q.toLowerCase())))
        .sort((a, b) => b.at.localeCompare(a.at)),
    );
  },

  async getPayment(id) {
    guard('payments.view');
    await wait();
    return read((db) => {
      const a = db.attempts[id];
      if (!a) throw new PayError('NOT_FOUND');
      const refunds = Object.values(db.refunds)
        .filter((r) => r.attemptId === id)
        .map((r) => ({ id: r.id, amountMinor: r.amountMinor, reason: r.reason, status: r.status, byName: db.staff.find((s) => s.id === r.byStaffId)?.name ?? '', at: r.createdAt }));
      const detail: PaymentDetail = { ...toRow(db, a), refunds, comment: a.comment ?? null };
      return detail;
    });
  },

  async refund(id, amountMinor, reason, idempotencyKey) {
    const s = guard('payments.refund');
    await wait();
    return tx((db) => {
      const existing = db.idem[`refund:${idempotencyKey}`];
      const prev = existing ? db.refunds[existing] : undefined;
      if (prev) return { id: prev.id, amountMinor: prev.amountMinor, reason: prev.reason, status: prev.status, byName: s.name, at: prev.createdAt };
      const a = db.attempts[id];
      if (!a || a.status !== 'captured') throw new PayError('NOT_FOUND');
      if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new PayError('BELOW_MINIMUM');
      if (amountMinor > refundableMinor(a.amountMinor, a.refundedMinor)) throw new PayError('EXCEEDS_REMAINING', { refundableMinor: refundableMinor(a.amountMinor, a.refundedMinor) });
      if (!reason.trim()) throw new PayError('BELOW_MINIMUM', { field: 'reason' });
      const rid = `rf-${++db.seq}`;
      const at = new Date().toISOString();
      // Fake PSP refunds instantly; the real flow is pending -> webhook -> succeeded.
      db.refunds[rid] = { id: rid, attemptId: id, amountMinor, reason: reason.trim(), status: 'succeeded', idempotencyKey, byStaffId: s.staffId, createdAt: at };
      db.idem[`refund:${idempotencyKey}`] = rid;
      a.refundedMinor += amountMinor;
      audit(db, s.name, 'refund.create', 'payment', `${a.receiptNo ?? a.id}: AED ${aed(amountMinor)} (${reason.trim()})`);
      return { id: rid, amountMinor, reason: reason.trim(), status: 'succeeded' as const, byName: s.name, at };
    });
  },

  async reconciliation(range) {
    guard('recon.view');
    await wait();
    return read((db) => recon(db, range));
  },

  async tips(range) {
    const s = guard('tips.view_own');
    await wait();
    return read((db) => {
      const list = captured(db).filter((a) => inRange(a.capturedAt!, range) && a.refundedMinor < a.amountMinor);
      const groups = new Map<string, AttemptRow[]>();
      list.forEach((a) => groups.set(a.staffId ?? 'pool', [...(groups.get(a.staffId ?? 'pool') ?? []), a]));
      return [...groups.entries()]
        .map(([id, rows]) => {
          const tips = rows.reduce((x, a) => x + a.tipMinor, 0);
          const base = rows.reduce((x, a) => x + a.shareMinor, 0);
          return { staffId: id === 'pool' ? null : id, name: db.staff.find((x) => x.id === id)?.name ?? 'Team pool', payments: rows.length, tipsMinor: tips, tipRateBp: base ? Math.round((tips / base) * 10_000) : 0 };
        })
        .filter((r) => can(s.role, 'tips.view_all') || r.staffId === s.staffId)
        .sort((a, b) => b.tipsMinor - a.tipsMinor);
    });
  },

  async reviews(range) {
    guard('overview.view');
    await wait();
    return read((db) =>
      captured(db)
        .filter((a) => a.rating !== null && inRange(a.capturedAt!, range))
        .map((a) => ({ id: a.id, at: a.capturedAt!, rating: a.rating!, comment: a.comment ?? null, tableLabel: db.tables.find((t) => t.id === a.tableId)?.label ?? null, staffName: db.staff.find((s) => s.id === a.staffId)?.name ?? null }))
        .sort((a, b) => b.at.localeCompare(a.at)),
    );
  },

  async listTables() {
    guard('payments.view');
    await wait();
    return read((db) =>
      db.tables.map((t) => {
        const bill = db.bills[db.openBillByTable[t.id] ?? ''];
        return {
          id: t.id, label: t.label, area: t.area, qrToken: t.qrToken, staffId: t.staffId, staffName: db.staff.find((s) => s.id === t.staffId)?.name ?? null,
          openBill: bill ? { totalMinor: bill.totalMinor, paidMinor: bill.paidMinor, status: bill.status } : null,
        };
      }),
    );
  },

  async addTable(label, area) {
    const s = guard('tables.manage');
    await wait();
    await tx((db) => {
      const clean = label.trim();
      if (!clean || clean.length > 12) throw new PayError('BELOW_MINIMUM', { field: 'label' });
      if (db.tables.some((t) => t.label.toLowerCase() === clean.toLowerCase())) throw new PayError('EXCEEDS_REMAINING', { field: 'label', reason: 'duplicate' });
      const id = `table-x${++db.seq}`;
      const token = `t${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 6)}`;
      db.tables.push({ id, label: clean, qrToken: token, serverFirstName: null, staffId: null, area: area.trim() || 'Indoor' });
      audit(db, s.name, 'table.create', 'table', `Table ${clean} (${area || 'Indoor'})`);
    });
  },

  async assignServer(tableId, staffId) {
    const s = guard('tables.manage');
    await tx((db) => {
      const t = db.tables.find((x) => x.id === tableId);
      if (!t) throw new PayError('NOT_FOUND');
      t.staffId = staffId;
      audit(db, s.name, 'table.assign', 'table', `Table ${t.label} -> ${db.staff.find((x) => x.id === staffId)?.name ?? 'nobody'}`);
    });
  },

  async listStaff() {
    guard('staff.manage');
    await wait();
    return read((db) => db.staff.map((st) => ({ id: st.id, name: st.name, phone: st.phone, role: st.role, active: st.active, tables: db.tables.filter((t) => t.staffId === st.id).length })));
  },

  async inviteStaff(name, phone, role) {
    const s = guard('staff.manage');
    if (role === 'owner' && !can(s.role, 'staff.grant_owner')) throw new PayError('FORBIDDEN');
    await wait();
    await tx((db) => {
      if (!name.trim() || phone.replace(/\D/g, '').length < 9) throw new PayError('BELOW_MINIMUM');
      db.staff.push({ id: `st-${++db.seq}`, name: name.trim(), phone, role, active: true });
      audit(db, s.name, 'staff.invite', 'staff', `${name.trim()} as ${role}`);
    });
  },

  async setRole(staffId, role: StaffRole) {
    const s = guard('staff.manage');
    await tx((db) => {
      const st = db.staff.find((x) => x.id === staffId);
      if (!st) throw new PayError('NOT_FOUND');
      if ((role === 'owner' || st.role === 'owner') && !can(s.role, 'staff.grant_owner')) throw new PayError('FORBIDDEN');
      if (st.id === s.staffId) throw new PayError('FORBIDDEN', { reason: 'self' });
      st.role = role;
      audit(db, s.name, 'staff.role', 'staff', `${st.name} set to ${role}`);
    });
  },

  async setActive(staffId, active) {
    const s = guard('staff.manage');
    await tx((db) => {
      const st = db.staff.find((x) => x.id === staffId);
      if (!st) throw new PayError('NOT_FOUND');
      if (st.id === s.staffId || (st.role === 'owner' && !can(s.role, 'staff.grant_owner'))) throw new PayError('FORBIDDEN');
      st.active = active;
      audit(db, s.name, active ? 'staff.activate' : 'staff.deactivate', 'staff', st.name);
    });
  },

  async getSettings() {
    guard('settings.manage');
    await wait();
    return read((db) => ({
      venueName: db.venue.name.en, trn: db.venue.trn, tipPresetsBp: [...db.venue.tipPresetsBp], serviceChargeBp: db.charges.find((c) => c.code === 'service')?.rateBp ?? 0,
      minPaymentMinor: db.venue.minPaymentMinor, reviewThreshold: db.venue.reviewThreshold, reviewUrl: db.venue.reviewUrl,
    }));
  },

  async saveSettings(input) {
    const s = guard('settings.manage');
    const errors = validateSettings(input);
    if (Object.keys(errors).length) throw new PayError('BELOW_MINIMUM', { errors });
    await wait();
    await tx((db) => {
      db.venue.tipPresetsBp = [...input.tipPresetsBp].sort((a, b) => a - b);
      db.venue.minPaymentMinor = input.minPaymentMinor;
      db.venue.reviewThreshold = input.reviewThreshold;
      db.venue.reviewUrl = input.reviewUrl;
      const svc = db.charges.find((c) => c.code === 'service');
      if (svc) {
        svc.rateBp = input.serviceChargeBp;
        svc.label = { en: `Service charge ${input.serviceChargeBp / 100}%`, ar: `رسوم الخدمة ${input.serviceChargeBp / 100}%` };
      }
      audit(db, s.name, 'venue.settings', 'venue', `tips ${input.tipPresetsBp.map((b) => b / 100).join('/')}%, service ${input.serviceChargeBp / 100}%`);
    });
  },

  async setItemAvailable(itemId, available) {
    const s = guard('menu.toggle_availability');
    await tx((db) => {
      const item = db.menu.categories.flatMap((c) => c.items).find((i) => i.id === itemId);
      if (!item) throw new PayError('NOT_FOUND');
      item.available = available;
      db.menu.version += 1;
      audit(db, s.name, 'menu_item.update', 'menu', `${item.name.en} ${available ? 'back on' : 'sold out'}`);
    });
  },

  async setItemPrice(itemId, priceMinor) {
    const s = guard('menu.manage');
    if (!Number.isInteger(priceMinor) || priceMinor < 0 || priceMinor > 10_000_000) throw new PayError('BELOW_MINIMUM');
    await tx((db) => {
      const item = db.menu.categories.flatMap((c) => c.items).find((i) => i.id === itemId);
      if (!item) throw new PayError('NOT_FOUND');
      const before = item.priceMinor;
      item.priceMinor = priceMinor;
      db.menu.version += 1;
      audit(db, s.name, 'menu_item.update', 'menu', `${item.name.en} AED ${aed(before)} -> ${aed(priceMinor)}`);
    });
  },

  async listLinks() {
    guard('links.manage');
    await wait();
    return read((db) => Object.values(db.links).map((l) => ({ code: l.code, title: l.title, amountMinor: l.amountMinor, paidMinor: l.paidMinor, expiresAt: l.expiresAt, status: l.status })).sort((a, b) => b.expiresAt.localeCompare(a.expiresAt)));
  },

  async createLink(i) {
    const s = guard('links.manage');
    if (!i.title.trim()) throw new PayError('BELOW_MINIMUM', { field: 'title' });
    if (i.amountMinor !== null && i.amountMinor < 100) throw new PayError('BELOW_MINIMUM', { field: 'amount' });
    if (i.expiresInDays < 1 || i.expiresInDays > 90) throw new PayError('BELOW_MINIMUM', { field: 'expiry' });
    await wait();
    return tx((db) => {
      const code = `${i.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 16).replace(/^-|-$/g, '') || 'link'}-${Math.random().toString(36).slice(2, 7)}`;
      db.links[code] = { code, title: i.title.trim(), description: i.description, amountMinor: i.amountMinor, minAmountMinor: i.minAmountMinor, paidMinor: 0, expiresAt: new Date(Date.now() + i.expiresInDays * DAY).toISOString(), status: 'active' };
      audit(db, s.name, 'link.create', 'payment_link', `${i.title.trim()} ${i.amountMinor ? `AED ${aed(i.amountMinor)}` : '(open amount)'}`);
      return { code };
    });
  },

  async cancelLink(code) {
    const s = guard('links.manage');
    await tx((db) => {
      const l = db.links[code];
      if (!l || l.status !== 'active') throw new PayError('NOT_FOUND');
      l.status = 'cancelled';
      audit(db, s.name, 'link.cancel', 'payment_link', l.title);
    });
  },

  async audit() {
    guard('audit.view');
    await wait();
    return read((db) => db.audit.slice(0, 200));
  },

  async cases() {
    guard('payments.view');
    await wait();
    return read((db) => db.cases.map((c) => {
      const a = db.attempts[c.attemptId];
      return { ...c, receiptNo: a?.receiptNo ?? null, tableLabel: db.tables.find((t) => t.id === a?.tableId)?.label ?? null, amountMinor: a?.amountMinor ?? 0 };
    }));
  },

  async resolveCase(caseRef, note) {
    const s = guard('payments.refund');
    await tx((db) => {
      const c = db.cases.find((x) => x.ref === caseRef);
      if (!c) throw new PayError('NOT_FOUND');
      c.status = 'resolved';
      c.resolution = note.trim() || 'Resolved';
      audit(db, s.name, 'case.resolve', 'case', `${caseRef}: ${c.resolution}`);
    });
  },

  async exportCsv(kind, range) {
    guard('reports.export');
    if (kind === 'payments') {
      const rows = await fakeDashboard.listPayments({ range });
      return csv([['date_time', 'receipt', 'table', 'link', 'method', 'status', 'share_aed', 'vat_included_aed', 'tip_aed', 'total_aed', 'refunded_aed', 'staff'],
        ...rows.map((r) => [r.at, r.receiptNo, r.tableLabel, r.linkCode, r.method, r.status, aed(r.shareMinor), aed(Math.round((r.shareMinor * 500) / 10_500)), aed(r.tipMinor), aed(r.amountMinor), aed(r.refundedMinor), r.staffName])]);
    }
    if (kind === 'tips') {
      const rows = await fakeDashboard.tips(range);
      return csv([['staff', 'payments', 'tips_aed', 'tip_rate_pct'], ...rows.map((r) => [r.name, r.payments, aed(r.tipsMinor), (r.tipRateBp / 100).toFixed(1)])]);
    }
    const rows = await fakeDashboard.reconciliation(range);
    return csv([['business_date', 'payments', 'gross_aed', 'tips_aed', 'refunds_aed', 'fees_aed_placeholder', 'net_aed', 'pos_total_aed', 'payout_aed', 'status'],
      ...rows.map((r) => [r.date, r.payments, aed(r.grossMinor), aed(r.tipsMinor), aed(r.refundsMinor), aed(r.feesMinor), aed(r.netMinor), r.posTotalMinor === null ? '' : aed(r.posTotalMinor), r.payoutMinor === null ? '' : aed(r.payoutMinor), r.status])]);
  },
};
