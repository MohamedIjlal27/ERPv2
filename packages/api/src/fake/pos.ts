import {
  cashVariance, changeDue, discountAction, expectedCash, lineDiscountMinor, lineNetMinor, PayError, posAllowed, priceLine, remainingMinor, routeLines,
  type Bill, type BillItem, type LineDiscount, type PosAction, type ReceiptDoc, type StaffRole, type Station,
} from '@app/core';
import type { KdsTicket, OpenTicketInput, PosApi, PosPayment, PosSession, PosShift, PosTicket, PosTicketLine } from '../types';
import { ORG_STAFF, VENUES, staffForVenue } from './seed';
import {
  applyItems, audit, capture, consumeStock, getActiveVenue, read, release, reserve, setActiveVenue, subscribe, tx,
  type AttemptRow, type FakeDb, type PosLineDb,
} from './store';

/** Demo PINs (invented). A real backend stores only a slow hash (see migration 0006). */
const DEMO_PINS: Record<string, string> = {
  'st-owner': '1111', 'st-mgr': '2222', 'st-cash': '3333', 'st-maya': '4444', 'st-omar': '5555',
  'st-sana': '6666', 'st-ravi': '7777', 'st-layla': '8888', 'st-zain': '9999',
};
const SESSION_KEY = 'fake-pos-session:v1';
const DEVICE_KEY = 'pos-device-venue';
const wait = (ms = 60 + Math.random() * 80) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const store = {
  get: (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch { /* memory only */ } },
};

let cached: PosSession | null = null;
let deviceVenue: string | null = null;

function device(): string {
  if (!deviceVenue) deviceVenue = store.get(DEVICE_KEY) ?? VENUES[0]!.venue.id;
  return deviceVenue;
}

function me(): PosSession {
  if (!cached) {
    const raw = store.get(SESSION_KEY);
    cached = raw ? (JSON.parse(raw) as PosSession) : null;
  }
  if (!cached) throw new PayError('FORBIDDEN', { reason: 'signed_out' });
  setActiveVenue(cached.venueId);
  return cached;
}

function staffByPin(pin: string): { id: string; name: string; role: StaffRole } | null {
  const venueStaff = staffForVenue(getActiveVenue());
  const id = Object.entries(DEMO_PINS).find(([, p]) => p === pin)?.[0];
  const st = venueStaff.find((s) => s.id === id && s.active);
  return st ? { id: st.id, name: st.name, role: st.role } : null;
}

/** Actor may do it, or a manager PIN for this venue approves it. Logs approvals. */
function authorise(db: FakeDb, s: PosSession, action: PosAction, approverPin: string | undefined, detail: string) {
  const approver = approverPin ? staffByPin(approverPin) : null;
  if (approverPin && !approver) throw new PayError('FORBIDDEN', { reason: 'bad_pin' });
  if (!posAllowed(s.role, action, approver?.role)) throw new PayError('FORBIDDEN', { action, needsApproval: true });
  if (approver && approver.id !== s.staffId) audit(db, s.name, `pos.approved.${action}`, 'pos', `${detail} · approved by ${approver.name}`);
}

const stationFor = (db: FakeDb, menuItemId: string): Station => {
  const cat = db.menu.categories.find((c) => c.items.some((i) => i.id === menuItemId));
  return cat && /drink|bar|coffee|juice/i.test(cat.name.en) ? 'bar' : 'kitchen';
};

const lineMeta = (db: FakeDb, item: BillItem): PosLineDb | undefined => db.posLines[item.id];

function toLine(db: FakeDb, item: BillItem): PosTicketLine {
  const m = lineMeta(db, item);
  if (!m) {
    // a line from a guest QR order, the bill builder or a seeded bill: already with the kitchen
    return {
      id: item.id, menuItemId: null, name: item.name, qty: item.qty, unitMinor: item.unitPriceMinor, modifiers: item.modifiers.map((x) => x.name),
      note: null, seat: null, course: 1, station: 'none', state: item.voided ? 'void' : 'sent', discount: null, netMinor: item.voided ? 0 : item.lineTotalMinor, external: true,
    };
  }
  return {
    id: item.id, menuItemId: m.menuItemId, name: item.name, qty: item.qty, unitMinor: m.grossUnitMinor, modifiers: m.modifiers, note: m.note,
    seat: m.seat, course: m.course, station: m.station, state: item.voided ? 'void' : m.state, discount: m.discount,
    netMinor: item.voided ? 0 : lineNetMinor({ unitMinor: m.grossUnitMinor, qty: item.qty, discount: m.discount, state: m.state }), external: false,
  };
}

function toTicket(db: FakeDb, b: Bill): PosTicket {
  const t = db.posTickets[b.id];
  const table = db.tables.find((x) => x.id === b.tableId);
  const payments: PosPayment[] = Object.values(db.attempts)
    .filter((a) => a.billId === b.id && a.status === 'captured')
    .map((a) => ({ id: a.id, method: a.method, channel: a.channel ?? 'qr', amountMinor: a.amountMinor, tipMinor: a.tipMinor, at: a.capturedAt ?? a.createdAt, receiptNo: a.receiptNo }));
  return {
    id: b.id, kind: t?.kind ?? (b.tableId ? 'dine_in' : 'quick'), label: t?.label ?? (table ? `Table ${table.label}` : 'Sale'),
    tableId: b.tableId, version: b.version, guests: t?.guests ?? 0,
    status: b.status === 'paid' ? 'paid' : b.status === 'closed' || b.status === 'void' ? 'closed' : 'open',
    lines: b.items.map((i) => toLine(db, i)), orderDiscount: db.billDiscounts[b.id] ?? null,
    subtotalMinor: b.subtotalMinor, discountMinor: b.discountMinor, chargesMinor: b.chargesMinor, vatMinor: b.vatMinor, totalMinor: b.totalMinor,
    paidMinor: b.paidMinor, reservedMinor: b.reservedMinor, remainingMinor: remainingMinor(b),
    firedCourses: t?.firedCourses ?? [1], openedAt: t?.openedAt ?? b.openedAt, openedBy: t?.openedBy ?? '–', payments,
    guestPayPath: table ? `/t/${table.qrToken}` : null,
  };
}

function bill(db: FakeDb, id: string): Bill {
  const b = db.bills[id];
  if (!b) throw new PayError('BILL_NOT_FOUND');
  return b;
}

function editable(b: Bill) {
  if (b.status !== 'open' && b.status !== 'part_paid' && b.status !== 'needs_attention') throw new PayError('BILL_NOT_PAYABLE', { status: b.status });
}

/** Rebuilds a bill item from its POS meta (net line total; discount shown as a negative modifier so guests see it). */
function writeItem(item: BillItem, m: PosLineDb): BillItem {
  const disc = lineDiscountMinor({ unitMinor: m.grossUnitMinor, qty: item.qty, discount: m.discount });
  return {
    ...item, unitPriceMinor: m.grossUnitMinor, lineTotalMinor: m.grossUnitMinor * item.qty - disc,
    modifiers: [
      ...m.modifiers.map((name) => ({ name, priceDeltaMinor: 0 })),
      ...(m.note ? [{ name: `Note: ${m.note}`, priceDeltaMinor: 0 }] : []),
      ...(disc ? [{ name: m.discount!.kind === 'comp' ? `On the house (${m.discount!.reason})` : `Discount (${m.discount!.reason})`, priceDeltaMinor: -disc }] : []),
    ],
  };
}

function newBillFor(db: FakeDb, tableId: string | null): Bill {
  const id = `bill-${++db.seq}`;
  const b: Bill = {
    id, venueId: db.venue.id, tableId, version: 1, status: 'open', currency: db.venue.currency, items: [], paidMinor: 0, reservedMinor: 0, openedAt: now(),
    subtotalMinor: 0, charges: [], chargesMinor: 0, discountMinor: 0, vatMinor: 0, totalMinor: 0,
  };
  db.bills[id] = b;
  if (tableId) db.openBillByTable[tableId] = id;
  return b;
}

function openShift(db: FakeDb): PosShift | undefined {
  return db.posShifts.find((x) => !x.closedAt);
}

function recomputeShift(db: FakeDb, sh: PosShift) {
  const from = Date.parse(sh.openedAt);
  const to = sh.closedAt ? Date.parse(sh.closedAt) : Infinity;
  const inShift = Object.values(db.attempts).filter((a) => a.status === 'captured' && a.capturedAt && Date.parse(a.capturedAt) >= from && Date.parse(a.capturedAt) <= to);
  const sum = (xs: AttemptRow[]) => xs.reduce((t, a) => t + a.amountMinor, 0);
  const voids = db.audit.filter((e) => e.action === 'pos.void' && Date.parse(e.at) >= from && Date.parse(e.at) <= to).length;
  const posBills = new Set(Object.keys(db.posTickets));
  sh.sales = {
    count: inShift.length,
    cashMinor: sum(inShift.filter((a) => a.method === 'cash')),
    cardMinor: sum(inShift.filter((a) => a.method !== 'cash' && (a.channel === 'pos' || a.channel === 'terminal'))),
    qrMinor: sum(inShift.filter((a) => a.channel !== 'pos' && a.channel !== 'terminal')),
    tipsMinor: inShift.reduce((t, a) => t + a.tipMinor, 0),
    discountsMinor: Object.values(db.bills).filter((b) => posBills.has(b.id) && Date.parse(b.openedAt) >= from).reduce((t, b) => t + b.discountMinor, 0),
    voids,
  };
  sh.expectedCashMinor = expectedCash(sh.moves.filter((m) => m.kind !== 'no_sale').map((m) => ({ kind: m.kind as 'float', amountMinor: m.amountMinor })));
  if (sh.countedMinor !== null) sh.varianceMinor = cashVariance(sh.moves.filter((m) => m.kind !== 'no_sale').map((m) => ({ kind: m.kind as 'float', amountMinor: m.amountMinor })), sh.countedMinor);
}

const emptySales = (): PosShift['sales'] => ({ count: 0, cashMinor: 0, cardMinor: 0, qrMinor: 0, tipsMinor: 0, discountsMinor: 0, voids: 0 });

function pay(db: FakeDb, s: PosSession, ticketId: string, amountMinor: number, tipMinor: number, idempotencyKey: string): AttemptRow {
  const b = bill(db, ticketId);
  const row = reserve(db, { billId: b.id, billVersion: b.version, mode: amountMinor >= remainingMinor(b) ? 'full' : 'custom', shareMinor: amountMinor, tipMinor, idempotencyKey });
  row.channel = 'pos';
  row.staffId = row.staffId ?? s.staffId;
  return row;
}

export const fakePosApp: PosApi = {
  demoPins: () => ORG_STAFF.filter((s) => s.roles[device()]).map((s) => ({ name: s.name, role: s.roles[device()]!, pin: DEMO_PINS[s.id]! })),
  deviceVenue: () => device(),
  setDeviceVenue(venueId) {
    if (!VENUES.some((v) => v.venue.id === venueId)) return;
    deviceVenue = venueId;
    store.set(DEVICE_KEY, venueId);
    cached = null;
    store.set(SESSION_KEY, null);
  },

  async pinSignIn(pin) {
    await wait(120);
    setActiveVenue(device());
    const st = staffByPin(pin);
    if (!st) throw new PayError('FORBIDDEN', { reason: 'bad_pin' });
    const venue = VENUES.find((v) => v.venue.id === device())!.venue;
    cached = { staffId: st.id, name: st.name, role: st.role, venueId: venue.id, venueName: venue.name.en };
    store.set(SESSION_KEY, JSON.stringify(cached));
    return cached;
  },
  signOut() {
    cached = null;
    store.set(SESSION_KEY, null);
  },
  session() {
    try { return me(); } catch { return null; }
  },
  subscribe: (fn) => subscribe(fn),

  async checkApprover(pin, action) {
    me();
    await wait();
    const st = staffByPin(pin);
    if (!st || !posAllowed(st.role, action)) throw new PayError('FORBIDDEN', { reason: st ? 'role' : 'bad_pin' });
    return { name: st.name, role: st.role };
  },

  async floor() {
    me();
    await wait();
    return read((db) => db.tables.map((t) => {
      const b = db.bills[db.openBillByTable[t.id] ?? ''];
      return {
        tableId: t.id, label: t.label, area: t.area, ticketId: b?.id ?? null, totalMinor: b?.totalMinor ?? 0, remainingMinor: b ? remainingMinor(b) : 0,
        minutesOpen: b ? Math.max(0, Math.round((Date.now() - Date.parse(b.openedAt)) / 60_000)) : null,
        server: db.staff.find((x) => x.id === t.staffId)?.name ?? null,
        unsent: b ? b.items.filter((i) => !i.voided && db.posLines[i.id]?.state === 'new').length : 0,
      };
    }));
  },

  async openTickets() {
    me();
    await wait();
    return read((db) => Object.values(db.posTickets)
      .map((t) => ({ t, b: db.bills[t.id] }))
      .filter(({ t, b }) => b && t.kind !== 'dine_in' && (b.status === 'open' || b.status === 'part_paid'))
      .map(({ t, b }) => ({ id: t.id, kind: t.kind, label: t.label, totalMinor: b!.totalMinor, remainingMinor: remainingMinor(b!), openedAt: t.openedAt, openedBy: t.openedBy }))
      .sort((a, b) => a.openedAt.localeCompare(b.openedAt)));
  },

  async openTicket(i: OpenTicketInput) {
    const s = me();
    await wait();
    return tx((db) => {
      let b: Bill;
      if (i.kind === 'dine_in') {
        if (!db.tables.some((t) => t.id === i.tableId)) throw new PayError('NOT_FOUND');
        b = db.bills[db.openBillByTable[i.tableId] ?? ''] ?? newBillFor(db, i.tableId);
        const t = db.tables.find((x) => x.id === i.tableId)!;
        db.posTickets[b.id] ??= { id: b.id, kind: 'dine_in', label: `Table ${t.label}`, guests: Math.max(1, Math.min(30, i.guests || 1)), openedBy: s.name, openedAt: b.openedAt, firedCourses: [1] };
      } else {
        b = newBillFor(db, null);
        const n = Object.values(db.posTickets).filter((t) => t.kind !== 'dine_in').length + 1;
        const label = i.kind === 'takeaway' ? `Takeaway · ${(i.name.trim() || `#${n}`).slice(0, 30)}` : `Quick sale #${n}`;
        db.posTickets[b.id] = { id: b.id, kind: i.kind, label, guests: 1, openedBy: s.name, openedAt: b.openedAt, firedCourses: [1] };
      }
      return toTicket(db, b);
    });
  },

  async ticket(id) {
    me();
    await wait(40);
    return read((db) => toTicket(db, bill(db, id)));
  },

  async addLine(ticketId, i) {
    const s = me();
    await wait();
    return tx((db) => {
      const b = bill(db, ticketId);
      editable(b);
      const item = db.menu.categories.flatMap((c) => c.items).find((x) => x.id === i.menuItemId);
      if (!item) throw new PayError('NOT_FOUND');
      const priced = priceLine(item, i.modifierIds, i.qty);
      if (!priced.ok) throw new PayError('ITEM_UNAVAILABLE', { errors: priced.errors });
      const mods = item.groups.flatMap((g) => g.modifiers).filter((m) => i.modifierIds.includes(m.id)).map((m) => m.name.en);
      const id = `pl-${++db.seq}`;
      const course = Math.max(1, Math.min(5, i.course ?? 1));
      const meta: PosLineDb = {
        menuItemId: item.id, grossUnitMinor: priced.unitMinor, modifiers: mods, note: i.note?.trim().slice(0, 140) || null,
        seat: i.seat ?? null, course, station: stationFor(db, item.id), state: 'new', discount: null, sentAt: null,
      };
      db.posLines[id] = meta;
      const base: BillItem = { id, name: item.name.en, nameAr: item.name.ar ?? null, qty: i.qty, unitPriceMinor: priced.unitMinor, lineTotalMinor: priced.totalMinor, modifiers: [], voided: false, claimedQty: 0 };
      applyItems(db, b, [...b.items, writeItem(base, meta)]);
      db.posTickets[b.id] ??= { id: b.id, kind: b.tableId ? 'dine_in' : 'quick', label: b.tableId ? `Table ${db.tables.find((t) => t.id === b.tableId)?.label}` : 'Sale', guests: 1, openedBy: s.name, openedAt: b.openedAt, firedCourses: [1] };
      return toTicket(db, b);
    });
  },

  async setQty(ticketId, lineId, qty) {
    const s = me();
    await wait();
    return tx((db) => {
      const b = bill(db, ticketId);
      editable(b);
      const m = db.posLines[lineId];
      const item = b.items.find((x) => x.id === lineId);
      if (!m || !item || item.voided) throw new PayError('NOT_FOUND');
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw new PayError('INVALID_INPUT', { field: 'qty' });
      if (m.state === 'sent' && qty < item.qty) throw new PayError('FORBIDDEN', { reason: 'sent_use_void', action: 'line.void_sent' });
      if (qty < item.claimedQty) throw new PayError('ITEM_UNAVAILABLE');
      if (m.state === 'sent' && qty > item.qty) {
        // more of something already cooking: a new line for the extra, so the kitchen gets a ticket for it
        const extra = qty - item.qty;
        const id = `pl-${++db.seq}`;
        db.posLines[id] = { ...m, state: 'new', sentAt: null, discount: null };
        applyItems(db, b, [...b.items, writeItem({ ...item, id, qty: extra, claimedQty: 0 }, db.posLines[id]!)]);
      } else {
        applyItems(db, b, b.items.map((x) => (x.id === lineId ? writeItem({ ...x, qty }, m) : x)));
      }
      audit(db, s.name, 'pos.qty', 'pos', `${item.name} → ${qty}`);
      return toTicket(db, b);
    });
  },

  async voidLine(ticketId, lineId, reason, approverPin) {
    const s = me();
    await wait();
    return tx((db) => {
      const b = bill(db, ticketId);
      editable(b);
      const item = b.items.find((x) => x.id === lineId);
      if (!item || item.voided) throw new PayError('NOT_FOUND');
      if (item.claimedQty > 0) throw new PayError('ITEM_UNAVAILABLE', { reason: 'guest_paying_for_it' });
      const why = reason.trim();
      if (why.length < 3) throw new PayError('INVALID_INPUT', { field: 'reason' });
      const m = db.posLines[lineId];
      const sent = !m || m.state === 'sent';
      authorise(db, s, sent ? 'line.void_sent' : 'line.void_unsent', approverPin, `void ${item.name}`);
      if (m) m.state = 'void';
      applyItems(db, b, b.items.map((x) => (x.id === lineId ? { ...x, voided: true } : x)));
      if (sent) {
        for (const k of db.kds) if (!k.bumpedAt && k.ticketId === b.id) k.items = k.items.map((x) => (x.name === item.name ? { ...x, note: `VOID: ${why}` } : x));
      }
      audit(db, s.name, 'pos.void', 'pos', `${item.name} × ${item.qty} (${sent ? 'sent' : 'unsent'}): ${why}`);
      return toTicket(db, b);
    });
  },

  async discountLine(ticketId, lineId, d, approverPin) {
    const s = me();
    await wait();
    return tx((db) => {
      const b = bill(db, ticketId);
      editable(b);
      const m = db.posLines[lineId];
      const item = b.items.find((x) => x.id === lineId);
      if (!m || !item || item.voided) throw new PayError('NOT_FOUND', { reason: 'only_pos_lines' });
      if (item.claimedQty > 0) throw new PayError('ITEM_UNAVAILABLE', { reason: 'guest_paying_for_it' });
      if (d) {
        if (d.reason.trim().length < 3) throw new PayError('INVALID_INPUT', { field: 'reason' });
        authorise(db, s, discountAction(d), approverPin, `discount ${item.name}`);
      }
      m.discount = d ? { ...d, reason: d.reason.trim().slice(0, 60) } : null;
      applyItems(db, b, b.items.map((x) => (x.id === lineId ? writeItem(x, m) : x)));
      audit(db, s.name, 'pos.discount_line', 'pos', `${item.name}: ${d ? `${d.kind} ${d.value} (${d.reason})` : 'removed'}`);
      return toTicket(db, b);
    });
  },

  async discountTicket(ticketId, d, approverPin) {
    const s = me();
    await wait();
    return tx((db) => {
      const b = bill(db, ticketId);
      editable(b);
      if (d) {
        if (d.reason.trim().length < 3) throw new PayError('INVALID_INPUT', { field: 'reason' });
        authorise(db, s, discountAction(d), approverPin, `discount ${db.posTickets[b.id]?.label ?? b.id}`);
        db.billDiscounts[b.id] = { ...d, reason: d.reason.trim().slice(0, 60) };
      } else delete db.billDiscounts[b.id];
      applyItems(db, b, b.items);
      audit(db, s.name, 'pos.discount_ticket', 'pos', `${db.posTickets[b.id]?.label ?? b.id}: ${d ? `${d.kind} ${d.value} (${d.reason})` : 'removed'}`);
      return toTicket(db, b);
    });
  },

  async setLineMeta(ticketId, lineId, meta) {
    me();
    await wait(40);
    return tx((db) => {
      const b = bill(db, ticketId);
      const m = db.posLines[lineId];
      const item = b.items.find((x) => x.id === lineId);
      if (!m || !item) throw new PayError('NOT_FOUND');
      if (m.state === 'sent' && meta.course !== undefined && meta.course !== m.course) throw new PayError('FORBIDDEN', { reason: 'already_sent' });
      if (meta.seat !== undefined) m.seat = meta.seat === null ? null : Math.max(1, Math.min(30, Math.floor(meta.seat)));
      if (meta.course !== undefined) m.course = Math.max(1, Math.min(5, Math.floor(meta.course)));
      if (meta.note !== undefined) m.note = meta.note?.trim().slice(0, 140) || null;
      applyItems(db, b, b.items.map((x) => (x.id === lineId ? writeItem(x, m) : x)));
      return toTicket(db, b);
    });
  },

  async send(ticketId) {
    const s = me();
    await wait();
    return tx((db) => sendLines(db, s, ticketId));
  },

  async fireCourse(ticketId, course) {
    const s = me();
    await wait();
    return tx((db) => {
      const t = db.posTickets[ticketId];
      if (!t) throw new PayError('NOT_FOUND');
      if (!t.firedCourses.includes(course)) t.firedCourses.push(course);
      audit(db, s.name, 'pos.fire', 'pos', `${t.label}: course ${course}`);
      return sendLines(db, s, ticketId);
    });
  },

  async payCash(ticketId, amountMinor, tenderedMinor, idempotencyKey) {
    const s = me();
    await wait();
    return tx((db) => {
      const sh = openShift(db);
      if (!sh) throw new PayError('FORBIDDEN', { reason: 'no_open_shift' });
      const change = changeDue(amountMinor, tenderedMinor);
      if (change === null) throw new PayError('INVALID_INPUT', { field: 'tendered' });
      const already = db.idem[idempotencyKey] ? db.attempts[db.idem[idempotencyKey]!] : undefined;
      const row = already ?? pay(db, s, ticketId, amountMinor, 0, idempotencyKey);
      if (row.status !== 'captured') {
        capture(db, row, 'cash');
        sh.moves.push({ kind: 'sale', amountMinor: row.amountMinor, reason: db.posTickets[ticketId]?.label ?? null, at: now(), by: s.name });
        recomputeShift(db, sh);
      }
      return { ticket: toTicket(db, bill(db, ticketId)), changeMinor: change, receiptNo: row.receiptNo!, receipt: { ...receiptDoc(db, ticketId, row.receiptNo!), changeMinor: change } };
    });
  },

  async payCard(ticketId, amountMinor, tipMinor, idempotencyKey, simulate = 'approved') {
    const s = me();
    await wait(400); // the terminal tap
    return tx((db) => {
      const already = db.idem[idempotencyKey] ? db.attempts[db.idem[idempotencyKey]!] : undefined;
      const row = already ?? pay(db, s, ticketId, amountMinor, Math.max(0, Math.round(tipMinor)), idempotencyKey);
      if (row.status === 'captured') return { ticket: toTicket(db, bill(db, ticketId)), result: 'approved' as const, receiptNo: row.receiptNo, receipt: receiptDoc(db, ticketId, row.receiptNo!) };
      if (simulate === 'declined') {
        release(db, row, 'failed', 'PSP_DECLINED');
        return { ticket: toTicket(db, bill(db, ticketId)), result: 'declined' as const, receiptNo: null, receipt: null };
      }
      capture(db, row, 'card');
      const sh = openShift(db);
      if (sh) recomputeShift(db, sh);
      return { ticket: toTicket(db, bill(db, ticketId)), result: 'approved' as const, receiptNo: row.receiptNo, receipt: receiptDoc(db, ticketId, row.receiptNo!) };
    });
  },

  async moveTicket(ticketId, toTableId) {
    const s = me();
    await wait();
    return tx((db) => {
      const b = bill(db, ticketId);
      editable(b);
      const to = db.tables.find((t) => t.id === toTableId);
      if (!to) throw new PayError('NOT_FOUND');
      if (db.openBillByTable[toTableId]) throw new PayError('INVALID_INPUT', { reason: 'table_busy' });
      if (b.reservedMinor > 0) throw new PayError('BILL_NOT_PAYABLE', { reason: 'guest_paying' });
      if (b.tableId) delete db.openBillByTable[b.tableId];
      const from = db.posTickets[b.id]?.label ?? b.id;
      b.tableId = toTableId;
      b.version += 1;
      db.openBillByTable[toTableId] = b.id;
      const t = db.posTickets[b.id];
      if (t) { t.kind = 'dine_in'; t.label = `Table ${to.label}`; }
      for (const k of db.kds) if (k.ticketId === b.id) k.label = `Table ${to.label}`;
      audit(db, s.name, 'pos.move', 'pos', `${from} → Table ${to.label}`);
      return toTicket(db, b);
    });
  },

  async currentShift() {
    me();
    await wait(40);
    return tx((db) => {
      const sh = openShift(db);
      if (!sh) return null;
      recomputeShift(db, sh);
      return structuredClone(sh);
    });
  },

  async openShift(floatMinor) {
    const s = me();
    await wait();
    if (!Number.isInteger(floatMinor) || floatMinor < 0 || floatMinor > 1_000_000) throw new PayError('INVALID_INPUT', { field: 'float' });
    return tx((db) => {
      if (openShift(db)) throw new PayError('INVALID_INPUT', { reason: 'shift_open' });
      const sh: PosShift = {
        id: `shift-${++db.seq}`, openedBy: s.name, openedAt: now(), closedAt: null, closedBy: null,
        moves: [{ kind: 'float', amountMinor: floatMinor, reason: 'Opening float', at: now(), by: s.name }],
        expectedCashMinor: floatMinor, countedMinor: null, varianceMinor: null, sales: emptySales(),
      };
      db.posShifts.push(sh);
      audit(db, s.name, 'pos.shift_open', 'pos', `float AED ${(floatMinor / 100).toFixed(2)}`);
      return structuredClone(sh);
    });
  },

  async cashMove(kind, amountMinor, reason, approverPin) {
    const s = me();
    await wait();
    return tx((db) => {
      const sh = openShift(db);
      if (!sh) throw new PayError('FORBIDDEN', { reason: 'no_open_shift' });
      if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new PayError('INVALID_INPUT', { field: 'amount' });
      if (reason.trim().length < 3) throw new PayError('INVALID_INPUT', { field: 'reason' });
      if (kind === 'paid_out') authorise(db, s, 'cash.paid_out', approverPin, `paid out ${amountMinor}`);
      sh.moves.push({ kind, amountMinor, reason: reason.trim().slice(0, 80), at: now(), by: s.name });
      recomputeShift(db, sh);
      audit(db, s.name, `pos.${kind}`, 'pos', `AED ${(amountMinor / 100).toFixed(2)}: ${reason.trim()}`);
      return structuredClone(sh);
    });
  },

  async noSale(reason, approverPin) {
    const s = me();
    await wait();
    return tx((db) => {
      const sh = openShift(db);
      if (!sh) throw new PayError('FORBIDDEN', { reason: 'no_open_shift' });
      if (reason.trim().length < 3) throw new PayError('INVALID_INPUT', { field: 'reason' });
      authorise(db, s, 'drawer.no_sale', approverPin, 'no sale');
      sh.moves.push({ kind: 'no_sale', amountMinor: 0, reason: reason.trim().slice(0, 80), at: now(), by: s.name });
      audit(db, s.name, 'pos.no_sale', 'pos', reason.trim());
      return structuredClone(sh);
    });
  },

  async closeShift(countedMinor) {
    const s = me();
    await wait();
    if (!Number.isInteger(countedMinor) || countedMinor < 0) throw new PayError('INVALID_INPUT', { field: 'counted' });
    return tx((db) => {
      const sh = openShift(db);
      if (!sh) throw new PayError('FORBIDDEN', { reason: 'no_open_shift' });
      recomputeShift(db, sh); // expected is computed before the count is revealed (blind count)
      sh.countedMinor = countedMinor;
      sh.closedAt = now();
      sh.closedBy = s.name;
      recomputeShift(db, sh);
      audit(db, s.name, 'pos.shift_close', 'pos', `counted AED ${(countedMinor / 100).toFixed(2)}, variance AED ${((sh.varianceMinor ?? 0) / 100).toFixed(2)}`);
      return structuredClone(sh);
    });
  },

  async receipt(ticketId) {
    me();
    await wait(40);
    return read((db) => {
      const last = Object.values(db.attempts).filter((a) => a.billId === ticketId && a.status === 'captured').sort((a, b) => (b.capturedAt ?? '').localeCompare(a.capturedAt ?? ''))[0];
      const doc = receiptDoc(db, ticketId, last?.receiptNo ?? 'PRO-FORMA');
      return last ? { ...doc, footer: 'COPY - reprinted' } : { ...doc, footer: 'Not paid yet - not a tax invoice' };
    });
  },

  async pricing() {
    me();
    await wait(20);
    return read((db) => ({ charges: structuredClone(db.charges), vatRateBp: db.venue.vatRateBp, pricesIncludeVat: db.venue.pricesIncludeVat, currency: db.venue.currency, venueName: db.venue.name.en, legalName: db.venue.legalName, trn: db.venue.trn }));
  },

  async printers() {
    me();
    await wait(30);
    return read((db) => structuredClone(db.printers ?? []));
  },

  async savePrinter(p) {
    const s = me();
    if (s.role !== 'owner' && s.role !== 'manager') throw new PayError('FORBIDDEN');
    if (!p.name.trim() || !['receipt', 'kitchen', 'bar'].includes(p.role) || !['virtual', 'browser', 'usb', 'serial', 'epos'].includes(p.connection) || ![32, 42, 48].includes(p.width)) throw new PayError('INVALID_INPUT');
    if (p.connection === 'epos' && !/^[A-Za-z0-9.-]{3,253}(:\d{2,5})?$/.test(p.address ?? '')) throw new PayError('INVALID_INPUT', { field: 'address' });
    await wait();
    return tx((db) => {
      db.printers ??= [];
      const clean = { ...p, name: p.name.trim().slice(0, 40), address: p.connection === 'epos' ? p.address : null, id: p.id || `pr-${++db.seq}` };
      const i = db.printers.findIndex((x) => x.id === clean.id);
      if (i >= 0) db.printers[i] = clean; else db.printers.push(clean);
      audit(db, s.name, 'pos.printer', 'pos', `${clean.name} (${clean.role}, ${clean.connection})`);
      return structuredClone(db.printers);
    });
  },

  async removePrinter(id) {
    const s = me();
    if (s.role !== 'owner' && s.role !== 'manager') throw new PayError('FORBIDDEN');
    await wait();
    return tx((db) => {
      db.printers = (db.printers ?? []).filter((x) => x.id !== id);
      audit(db, s.name, 'pos.printer_removed', 'pos', id);
      return structuredClone(db.printers);
    });
  },

  async kds(station) {
    me();
    await wait(40);
    return read((db) => {
      const mine = db.kds.filter((k) => k.station === station);
      const active = mine.filter((k) => !k.bumpedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const recent = mine.filter((k) => k.bumpedAt).sort((a, b) => b.bumpedAt!.localeCompare(a.bumpedAt!)).slice(0, 8);
      const all = new Map<string, number>();
      for (const k of active) for (const it of k.items) if (!it.note?.startsWith('VOID')) all.set(it.name, (all.get(it.name) ?? 0) + it.qty);
      return { active: structuredClone(active), recent: structuredClone(recent), allDay: [...all].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty) };
    });
  },

  async bump(kdsId) {
    me();
    await wait(40);
    await tx((db) => {
      const k = db.kds.find((x) => x.id === kdsId);
      if (k && !k.bumpedAt) k.bumpedAt = now();
    });
  },

  async recall(kdsId) {
    me();
    await wait(40);
    await tx((db) => {
      const k = db.kds.find((x) => x.id === kdsId);
      if (k) k.bumpedAt = null;
    });
  },
};

/** Tax-invoice data for a ticket; the register turns it into ESC/POS bytes for the receipt printer. */
function receiptDoc(db: FakeDb, ticketId: string, receiptNo: string): ReceiptDoc {
  const b = bill(db, ticketId);
  const paid = Object.values(db.attempts).filter((a) => a.billId === b.id && a.status === 'captured');
  const label: Record<string, string> = { cash: 'Cash', card: 'Card', apple_pay: 'Apple Pay', google_pay: 'Google Pay' };
  return {
    venueName: db.venue.name.en, legalName: db.venue.legalName, trn: db.venue.trn, receiptNo, at: now(), label: db.posTickets[b.id]?.label ?? 'Sale', currency: b.currency,
    lines: b.items.filter((i) => !i.voided).map((i) => ({ qty: i.qty, name: i.name, amountMinor: i.lineTotalMinor, notes: i.modifiers.map((x) => x.name) })),
    subtotalMinor: b.subtotalMinor, discountMinor: b.discountMinor, chargesMinor: b.chargesMinor, vatMinor: b.vatMinor, vatRateBp: db.venue.vatRateBp, totalMinor: b.totalMinor,
    paid: paid.map((a) => ({ method: a.channel === 'pos' || a.channel === 'terminal' ? label[a.method ?? ''] ?? 'Card' : `QR ${label[a.method ?? ''] ?? ''}`.trim(), amountMinor: a.amountMinor, tipMinor: a.tipMinor })),
    qrUrl: b.tableId ? `/t/${db.tables.find((t) => t.id === b.tableId)?.qrToken}/bill` : undefined,
  };
}

function sendLines(db: FakeDb, s: PosSession, ticketId: string) {
  const b = bill(db, ticketId);
  editable(b);
  const t = db.posTickets[b.id];
  const fired = t?.firedCourses ?? [1];
  const lines = b.items.filter((i) => !i.voided && db.posLines[i.id]).map((i) => ({ id: i.id, ...db.posLines[i.id]! }));
  const groups = routeLines(lines.map((l) => ({ id: l.id, station: l.station, course: l.course, state: l.state })), fired);
  const at = now();
  const created: KdsTicket[] = [];
  for (const g of groups) {
    const k: KdsTicket = {
      id: `kds-${++db.seq}`, ticketId: b.id, label: t?.label ?? b.id, station: g.station, course: g.course, createdAt: at, bumpedAt: null, server: s.name,
      items: g.lineIds.map((id) => {
        const it = b.items.find((x) => x.id === id)!;
        const m = db.posLines[id]!;
        return { name: it.name, qty: it.qty, modifiers: m.modifiers, note: m.note, seat: m.seat };
      }),
    };
    db.kds.push(k);
    created.push(k);
    for (const id of g.lineIds) {
      db.posLines[id]!.state = 'sent'; db.posLines[id]!.sentAt = at;
      consumeStock(db, db.posLines[id]!.menuItemId, b.items.find((x) => x.id === id)!.qty, s.name, k.label);
    }
  }
  // stationless lines (retail, gift cards) are simply marked sent; later courses wait ("held")
  for (const l of lines) {
    if (l.state === 'new' && l.station === 'none') db.posLines[l.id]!.state = 'sent';
    if (l.state === 'new' && l.course > 1 && !fired.includes(l.course)) db.posLines[l.id]!.state = 'held';
  }
  if (groups.length) audit(db, s.name, 'pos.send', 'pos', `${t?.label ?? b.id}: ${groups.length} kitchen ticket(s)`);
  return { ticket: toTicket(db, b), kitchenTickets: groups.length, printed: structuredClone(created) };
}

export type { LineDiscount };
