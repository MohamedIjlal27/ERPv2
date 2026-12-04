import { can, mulBp, PayError, remainingMinor, RESERVATION_TTL_MS, type Bill } from '@app/core';
import type { Attempt, FloorTable, StaffApi } from '../types';
import { fakeDashboard, pairDeviceDb, queueReceipt } from './dashboard';
import { capture, read, recordEvent, release, reserve, tx, type AttemptRow, type FakeDb } from './store';

const wait = (ms = 120 + Math.random() * 120) => new Promise((r) => setTimeout(r, ms));

function me() {
  const s = fakeDashboard.session();
  if (!s) throw new PayError('FORBIDDEN', { reason: 'signed_out' });
  return s;
}

function floorRow(db: FakeDb, tableId: string, myId: string): FloorTable {
  const t = db.tables.find((x) => x.id === tableId)!;
  const bill: Bill | undefined = db.bills[db.openBillByTable[t.id] ?? ''];
  const status: FloorTable['status'] = !bill ? 'free' : bill.status === 'needs_attention' ? 'attention' : bill.status === 'part_paid' ? 'part_paid' : 'open';
  return {
    id: t.id, label: t.label, area: t.area, status,
    totalMinor: bill?.totalMinor ?? 0, paidMinor: bill?.paidMinor ?? 0, remainingMinor: bill ? remainingMinor(bill) : 0,
    minutesOpen: bill ? Math.max(0, Math.round((Date.now() - Date.parse(bill.openedAt)) / 60_000)) : null,
    serverName: db.staff.find((s) => s.id === t.staffId)?.name ?? null, mine: t.staffId === myId,
  };
}

const pub = (a: AttemptRow): Attempt => {
  const { idempotencyKey: _k, billVersion: _v, claims: _c, receiptEmail: _e, rating: _r, comment: _cm, tableId: _t, staffId: _s, refundedMinor: _rf, channel: _ch, dinerId: _d, ...rest } = a;
  return rest;
};

export const fakeStaff: StaffApi = {
  async floor() {
    const s = me();
    await wait();
    return read((db) => db.tables.map((t) => floorRow(db, t.id, s.staffId)));
  },

  async tableBill(tableId) {
    const s = me();
    await wait();
    return read((db) => {
      if (!db.tables.some((t) => t.id === tableId)) throw new PayError('NOT_FOUND');
      const bill = db.bills[db.openBillByTable[tableId] ?? ''];
      return { table: floorRow(db, tableId, s.staffId), bill: bill ? structuredClone(bill) : null };
    });
  },

  async terminalStart(i) {
    const s = me();
    if (!can(s.role, 'payments.view')) throw new PayError('FORBIDDEN');
    await wait();
    const a = await tx((db) => {
      if (i.tableId) {
        const billId = db.openBillByTable[i.tableId];
        if (!billId) throw new PayError('BILL_NOT_FOUND');
        const row = reserve(db, { billId, billVersion: i.billVersion ?? -1, mode: i.mode === 'standalone' ? 'custom' : i.mode, shareMinor: i.shareMinor, tipMinor: i.tipMinor, idempotencyKey: i.idempotencyKey, items: i.items ?? [] });
        row.channel = 'terminal';
        row.status = 'pending';
        return row;
      }
      // standalone amount (counter, events): no bill
      const existing = db.idem[i.idempotencyKey];
      if (existing && db.attempts[existing]) return db.attempts[existing];
      if (i.shareMinor < 100) throw new PayError('BELOW_MINIMUM');
      const id = `att-${++db.seq}`;
      const row: AttemptRow = {
        id, billId: null, linkId: null, status: 'pending', splitMode: 'custom', shareMinor: i.shareMinor, tipMinor: i.tipMinor, discountMinor: 0,
        amountMinor: i.shareMinor + i.tipMinor, method: null, cardLast4: null, receiptNo: null, failureCode: null,
        reservedUntil: new Date(Date.now() + RESERVATION_TTL_MS).toISOString(), createdAt: new Date().toISOString(), capturedAt: null,
        idempotencyKey: i.idempotencyKey, billVersion: null, claims: [], receiptEmail: null, rating: null,
        tableId: null, staffId: s.staffId, refundedMinor: 0, channel: 'terminal',
      };
      db.attempts[id] = row;
      db.idem[i.idempotencyKey] = id;
      return row;
    });
    return pub(a);
  },

  async sendReceipt(attemptId, channel, target) {
    const s = me();
    await wait();
    return tx((db) => queueReceipt(db, attemptId, channel, target, s.name));
  },

  async pairDevice(code, platform) {
    me();
    await wait();
    return tx((db) => pairDeviceDb(db, code, platform));
  },

  async terminalResult(attemptId, result) {
    me();
    await wait();
    const a = await tx((db) => {
      const row = db.attempts[attemptId];
      if (!row) throw new PayError('NOT_FOUND');
      if (result === 'approved') {
        // stands in for the PSP webhook: ledger dedupe, then capture
        if (recordEvent(db, `evt_${attemptId}_terminal_captured`)) capture(db, row, 'card');
        row.method = 'card';
        row.cardLast4 = row.cardLast4 ?? '0000';
      } else if (result === 'timeout') {
        row.status = 'unknown';
      } else {
        release(db, row, result === 'declined' ? 'failed' : 'cancelled', result === 'declined' ? 'card_declined' : 'STAFF_CANCELLED');
      }
      return row;
    });
    return pub(a);
  },

  async notifications() {
    const s = me();
    await wait();
    return read((db) =>
      db.notifications
        .filter((n) => n.staffId === null || n.staffId === s.staffId || can(s.role, 'tips.view_all'))
        .slice(0, 60)
        .map((n) => ({ id: n.id, at: n.at, type: n.type, title: n.title, body: n.body, read: n.readBy.includes(s.staffId) })),
    );
  },

  async markAllRead() {
    const s = me();
    await tx((db) => db.notifications.forEach((n) => { if (!n.readBy.includes(s.staffId)) n.readBy.push(s.staffId); }));
  },

  async announcements() {
    me();
    await wait();
    return read((db) => db.announcements);
  },

  async missions() {
    const s = me();
    await wait();
    return read((db) => {
      const since = Date.now() - 7 * 86_400_000;
      const mine = Object.values(db.attempts).filter((a) => a.status === 'captured' && a.staffId === s.staffId && Date.parse(a.capturedAt ?? a.createdAt) > since);
      const ends = new Date(Date.now() + 3 * 86_400_000).toISOString();
      return [
        { id: 'm-reviews', title: { en: 'Collect 8 guest ratings this week', ar: 'اجمع 8 تقييمات من الضيوف هذا الأسبوع' }, current: mine.filter((a) => a.rating !== null).length, target: 8, unit: 'count' as const, endsAt: ends },
        { id: 'm-pay', title: { en: '25 tables paid by phone this week', ar: '25 طاولة مدفوعة عبر الهاتف هذا الأسبوع' }, current: mine.length, target: 25, unit: 'count' as const, endsAt: ends },
      ];
    });
  },

  async tipPresets() {
    me();
    return read((db) => [...db.venue.tipPresetsBp]);
  },

  async simulateGuestPayment(tableId) {
    await tx((db) => {
      const billId = db.openBillByTable[tableId];
      const bill = billId ? db.bills[billId] : undefined;
      if (!bill) throw new PayError('BILL_NOT_FOUND');
      const left = remainingMinor(bill);
      if (left <= 0) throw new PayError('NOTHING_TO_PAY' as never);
      const share = Math.min(left, Math.max(500, Math.round(left / 2)));
      const a = reserve(db, { billId: bill.id, billVersion: bill.version, mode: 'custom', shareMinor: share, tipMinor: mulBp(share, 1000), idempotencyKey: `sim-${Date.now()}` });
      a.method = 'apple_pay';
      capture(db, a, 'apple_pay');
    });
  },
};
