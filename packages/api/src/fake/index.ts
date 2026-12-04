import { PayError, type Bill } from '@app/core';
import type { Attempt, DataApi, GuestContext, PaymentLinkPublic } from '../types';
import { guestMenu, notify_, read, release, reserve, setActiveVenue, subscribe, tx, venueForToken, type AttemptRow } from './store';
import { computeMemberDiscount, currentDinerId, pointsBalance } from './rewards';

export { fakePos, fakePsp, resetDb, setActiveVenue, getActiveVenue } from './store';

/** Simulated network latency so loading states are real. ?latency=0 in the URL turns it off. */
function latency(): Promise<void> {
  let ms = 180 + Math.random() * 220;
  if (typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search).get('latency');
    if (q !== null) ms = Number(q) || 0;
  }
  return new Promise((r) => setTimeout(r, ms));
}

function online(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function requireOnline() {
  if (!online()) throw new PayError('OFFLINE');
}

const publicAttempt = (a: AttemptRow): Attempt => {
  const { idempotencyKey: _k, billVersion: _v, claims: _c, receiptEmail: _e, rating: _r, comment: _cm, tableId: _t, staffId: _s, refundedMinor: _rf, channel: _ch, dinerId: _d, ...rest } = a;
  return rest;
};

export const fakeApi: DataApi = {
  mode: 'fake',

  async guestSession(qrToken) {
    await latency();
    requireOnline();
    const venueId = venueForToken(qrToken);
    if (!venueId) throw new PayError('NOT_FOUND');
    setActiveVenue(venueId); // the QR token decides which venue this guest tab talks to
    return read((db) => {
      const table = db.tables.find((t) => t.qrToken === qrToken);
      if (!table) throw new PayError('NOT_FOUND');
      const server = db.staff.find((s) => s.id === table.staffId);
      const ctx: GuestContext = {
        sessionId: `sess-${qrToken}`,
        venue: structuredClone(db.venue),
        table: { id: table.id, label: table.label, serverFirstName: server?.name ?? null, kind: table.kind ?? 'table' },
      };
      return ctx;
    });
  },

  async getOpenBill(tableId) {
    await latency();
    requireOnline();
    return read((db): Bill | null => {
      const id = db.openBillByTable[tableId];
      if (id && db.bills[id]) return structuredClone(db.bills[id]);
      // S15: a bill settled in the last 30 minutes still shows "All paid" to guests at the table
      const since = Date.now() - 30 * 60_000;
      const settled = Object.values(db.bills).filter((b) => b.tableId === tableId && b.status === 'paid' &&
        Object.values(db.attempts).some((a) => a.billId === b.id && a.capturedAt && Date.parse(a.capturedAt) > since));
      return settled.length ? structuredClone(settled[settled.length - 1]!) : null;
    });
  },

  subscribeTable(_tableId, onChange) {
    return subscribe(onChange);
  },

  async reserve(input) {
    await latency();
    requireOnline();
    const a = await tx((db) => {
      const bill = db.bills[input.billId];
      // member discount is recomputed here from the signed-in diner; the client only asks for it
      const disc = input.applyMemberDiscount && bill ? computeMemberDiscount(db, bill.venueId, input.shareMinor) : null;
      const memberMinor = disc?.eligible ? disc.discountMinor : 0;
      // F4: points are spent on the server against the real balance, capped so the share stays payable
      const diner = currentDinerId();
      const balance = diner ? pointsBalance(db, diner) : 0;
      const points = diner && input.redeemPoints ? Math.max(0, Math.min(Math.floor(input.redeemPoints), balance, input.shareMinor - memberMinor - 100)) : 0;
      return reserve(db, { ...input, items: input.items ?? [], discountMinor: memberMinor + points, dinerId: memberMinor || points ? diner : null, pointsRedeemed: points });
    });
    return publicAttempt(a);
  },

  async startPayment(attemptId, method, returnPath) {
    await latency();
    requireOnline();
    await tx((db) => {
      const a = db.attempts[attemptId];
      if (!a) throw new PayError('NOT_FOUND');
      if (a.status === 'cancelled' && a.failureCode === 'BILL_CHANGED') throw new PayError('BILL_CHANGED');
      if (a.status !== 'reserved' && a.status !== 'pending') throw new PayError('BILL_NOT_PAYABLE', { status: a.status });
      a.status = 'pending';
      a.method = method;
    });
    const q = new URLSearchParams({ attempt: attemptId, return: returnPath });
    return { redirectUrl: `/dev/fake-psp?${q.toString()}` };
  },

  async getAttempt(attemptId) {
    await latency();
    const a = read((db) => db.attempts[attemptId]);
    if (!a) throw new PayError('NOT_FOUND');
    return publicAttempt(a);
  },

  async cancelAttempt(attemptId) {
    await tx((db) => {
      const a = db.attempts[attemptId];
      if (a) release(db, a, 'cancelled', 'GUEST_CANCELLED');
    });
  },

  async submitReview(attemptId, rating, comment) {
    await latency();
    return tx((db) => {
      const a = db.attempts[attemptId];
      if (a) {
        a.rating = rating;
        a.comment = comment ?? null;
        if (rating < db.venue.reviewThreshold) {
          const t = db.tables.find((x) => x.id === a.tableId);
          notify_(db, { type: 'review_low', staffId: null, title: `${rating}★ rating at table ${t?.label ?? '?'}`, body: comment?.trim() || 'No comment left.' });
        }
      }
      return { externalUrl: rating >= db.venue.reviewThreshold ? db.venue.reviewUrl : null };
    });
  },

  async sendReceipt(attemptId, email) {
    await latency();
    requireOnline();
    await tx((db) => {
      const a = db.attempts[attemptId];
      if (a) a.receiptEmail = email;
    });
  },

  async getMenu() {
    await latency();
    requireOnline();
    return read((db) => guestMenu(db));
  },

  async getLink(code) {
    await latency();
    requireOnline();
    const l = read((db) => db.links[code]);
    if (!l) throw new PayError('NOT_FOUND');
    const out: PaymentLinkPublic = {
      code: l.code, venue: read((db) => structuredClone(db.venue)), title: l.title, description: l.description,
      amountMinor: l.amountMinor === null ? null : l.amountMinor - l.paidMinor, minAmountMinor: l.minAmountMinor, expiresAt: l.expiresAt, status: l.status,
    };
    return out;
  },

  async createLead(l) {
    await latency();
    requireOnline();
    if (!l.consentContact) throw new PayError('BELOW_MINIMUM', { field: 'consent' });
    if (l.name.trim().length < 2 || l.venueName.trim().length < 2 || l.phone.replace(/\D/g, '').length < 9) throw new PayError('BELOW_MINIMUM');
    if (l.email && !/^\S+@\S+\.\S+$/.test(l.email)) throw new PayError('BELOW_MINIMUM', { field: 'email' });
    await tx((db) => { db.leads.unshift({ ...l, at: new Date().toISOString() }); });
    return { ok: true as const };
  },

  async askForCardMachine(tableId) {
    await latency();
    requireOnline();
    await tx((db) => {
      const t = db.tables.find((x) => x.id === tableId);
      if (!t) throw new PayError('NOT_FOUND');
      notify_(db, { type: 'assist', staffId: t.staffId, title: `Table ${t.label} wants the card machine`, body: 'The guest prefers to pay with the card machine.' });
    });
  },

  async reportProblem(attemptId, reason, text) {
    await latency();
    requireOnline();
    return tx((db) => {
      const a = db.attempts[attemptId];
      if (!a) throw new PayError('NOT_FOUND');
      const existing = db.cases.find((c) => c.attemptId === attemptId && c.status === 'open');
      if (existing) return { caseRef: existing.ref };
      const ref = `CASE-${String(db.cases.length + 1001)}`;
      db.cases.unshift({ ref, at: new Date().toISOString(), attemptId, reason, text: text.trim().slice(0, 1000), status: 'open', resolution: null });
      notify_(db, { type: 'case', staffId: null, title: `${ref}: guest reported a problem`, body: `${a.receiptNo ?? a.id} · ${reason.replace('_', ' ')}` });
      return { caseRef: ref };
    });
  },

  async reserveLink(code, amountMinor, _payer, idempotencyKey) {
    await latency();
    requireOnline();
    const a = await tx((db) => {
      const existing = db.idem[idempotencyKey];
      if (existing && db.attempts[existing]) return db.attempts[existing];
      const l = db.links[code];
      if (!l) throw new PayError('NOT_FOUND');
      if (l.status === 'expired') throw new PayError('LINK_EXPIRED');
      if (l.status === 'paid') throw new PayError('LINK_PAID');
      if (l.status === 'cancelled') throw new PayError('LINK_CANCELLED');
      const due = l.amountMinor === null ? null : l.amountMinor - l.paidMinor;
      if (due !== null && amountMinor !== due) throw new PayError('EXCEEDS_REMAINING', { remainingMinor: due });
      if (l.minAmountMinor !== null && amountMinor < l.minAmountMinor) throw new PayError('BELOW_MINIMUM');
      const id = `att-${++db.seq}`;
      const row: AttemptRow = {
        id, billId: null, linkId: code, status: 'reserved', splitMode: 'link', shareMinor: amountMinor, tipMinor: 0, discountMinor: 0,
        amountMinor, method: null, cardLast4: null, receiptNo: null, failureCode: null, reservedUntil: null, createdAt: new Date().toISOString(),
        capturedAt: null, idempotencyKey, billVersion: null, claims: [], receiptEmail: null, rating: null,
        tableId: null, staffId: null, refundedMinor: 0,
      };
      db.attempts[id] = row;
      db.idem[idempotencyKey] = id;
      return row;
    });
    return publicAttempt(a);
  },
};
