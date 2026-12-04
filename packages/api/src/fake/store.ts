/**
 * In-browser fake backend. Mirrors the rules of supabase/migrations/0001_init.sql:
 * reserve_bill_share, release_reservation, capture_attempt, apply_bill_totals,
 * the provider_events dedupe and the idempotency keys. Persists to localStorage and
 * serialises across tabs with the Web Locks API, so two-tab race tests behave like
 * the real database (one wins, the other gets EXCEEDS_REMAINING).
 */
import {
  computeTotals,
  HOLDS_AMOUNT,
  consumption,
  orderDiscountMinor,
  portionsLeft,
  setActiveCurrency,
  PayError,
  RESERVATION_TTL_MS,
  statusFor,
  type Bill,
  type BillItem, effectiveSchedule } from '@app/core';
import type { ChargeRule } from '@app/core';
import type { Attempt, Menu, PayMethod, VenuePublic } from '../types';
import { DEMO_BILLS, DEMO_CHARGES, DEMO_MENU, DEMO_TABLES, DEMO_VENUE, MARINA_BILLS, MARINA_TABLES, POS_CATALOG, VENUES, staffForVenue, type SeedStaff, type SeedTable } from './seed';
import { seedHistory } from './history';
import { seedRewards, type RewardsDb } from './rewards-seed';

export interface AttemptRow extends Attempt {
  idempotencyKey: string;
  billVersion: number | null;
  claims: { itemId: string; qty: number; amountMinor: number }[];
  receiptEmail: string | null;
  rating: number | null;
  comment?: string | null;
  tableId: string | null;
  staffId: string | null;
  refundedMinor: number;
  channel?: 'qr' | 'terminal' | 'link' | 'pos';
  dinerId?: string | null;
  pointsRedeemed?: number;
}

export interface NotificationDb {
  id: string;
  at: string;
  type: 'payment' | 'review_low' | 'link_paid' | 'refund' | 'order' | 'assist' | 'case';
  staffId: string | null; // null = everyone with access
  title: string;
  body: string;
  readBy: string[];
}

export interface OrderDb {
  id: string;
  tableId: string;
  billId: string;
  status: import('@app/core').OrderStatus;
  payMode: 'now' | 'later';
  totalMinor: number;
  lines: { menuItemId?: string; name: { en: string; ar?: string }; qty: number; unitPriceMinor: number; modifiers: { en: string; ar?: string }[]; note: string | null }[];
  billLineIds: string[];
  pickupNumber?: number | null;
  createdAt: string;
  refundNeeded: boolean;
}

export interface AnnouncementDb {
  id: string;
  at: string;
  by: string;
  title: string;
  body: string;
}

export interface RefundRowDb {
  id: string;
  attemptId: string;
  amountMinor: number;
  reason: string;
  status: 'pending' | 'succeeded' | 'failed';
  idempotencyKey: string;
  byStaffId: string;
  createdAt: string;
}

export interface AuditRowDb {
  id: string;
  at: string;
  actor: string;
  action: string;
  entity: string;
  detail: string;
}

export interface LinkRow {
  code: string;
  title: string;
  description: string | null;
  amountMinor: number | null;
  minAmountMinor: number | null;
  paidMinor: number;
  expiresAt: string;
  status: 'active' | 'paid' | 'expired' | 'cancelled';
}

export interface FakeDb {
  v: 3;
  venue: VenuePublic;
  charges: ChargeRule[];
  tables: (SeedTable & { staffId: string | null; area: string; kind?: 'table' | 'counter' })[];
  staff: SeedStaff[];
  /** how tips are shared (individual keeps each server's own) */
  tipRules?: import('@app/core').TipRules;
  creditNotes?: import('../types').CreditNoteRow[];
  devices?: import('../types').DeviceRow[];
  receiptLog?: (import('../types').ReceiptDelivery & { attemptId: string })[];
  menu: Menu;
  refunds: Record<string, RefundRowDb>;
  audit: AuditRowDb[];
  notifications: NotificationDb[];
  announcements: AnnouncementDb[];
  orders: Record<string, OrderDb>;
  rewards: RewardsDb;
  leads: (import('../types').LeadInput & { at: string })[];
  cases: { ref: string; at: string; attemptId: string; reason: 'charged_wrong' | 'charged_twice' | 'discount_missing' | 'other'; text: string; status: 'open' | 'resolved'; resolution: string | null }[];
  bills: Record<string, Bill>;
  openBillByTable: Record<string, string>;
  attempts: Record<string, AttemptRow>;
  idem: Record<string, string>;
  events: Record<string, true>;
  receiptSeq: number;
  links: Record<string, LinkRow>;
  seq: number;
  pos: PosConfigDb;
  /** Halabill POS: ticket meta per bill id, line meta per bill item id, kitchen tickets, cash shifts */
  posTickets: Record<string, PosTicketDb>;
  posLines: Record<string, PosLineDb>;
  billDiscounts: Record<string, import('@app/core').LineDiscount>;
  kds: import('../types').KdsTicket[];
  posShifts: import('../types').PosShift[];
  printers: import('../types').PrinterConfig[];
  stock: StockDb;
  einvoices: import('../types').BusinessInvoice[];
  /** seller address for tax invoices */
  sellerAddress: { street: string; city: string; emirate: import('@app/core').Emirate };
}

export interface StockDb {
  items: { id: string; name: string; unit: import('@app/core').StockUnit; onHand: number; par: number }[];
  recipes: Record<string, import('@app/core').RecipeLine[]>;
  moves: import('../types').StockMove[];
  /** menu items switched off by stock (switched back on when stock arrives); manual 86s are never touched */
  autoOut: string[];
}

/** Invented demo stock: base units, recipes per menu item id. */
export function seedStock(): StockDb {
  const items: StockDb['items'] = [
    ['st-eggs', 'Eggs', 'pcs', 60, 24], ['st-tomato', 'Tomato sauce', 'ml', 4000, 1000], ['st-bread', 'Bread', 'pcs', 40, 12],
    ['st-croissant', 'Croissants', 'pcs', 18, 6], ['st-chickpeas', 'Chickpeas', 'g', 3000, 900], ['st-tahini', 'Tahini', 'g', 900, 300],
    ['st-halloumi', 'Halloumi', 'pcs', 26, 10], ['st-kibbeh', 'Kibbeh (frozen)', 'portion', 0, 4], ['st-lamb', 'Lamb shoulder', 'portion', 6, 4],
    ['st-rice', 'Rice', 'g', 8000, 2000], ['st-hammour', 'Hammour fillet', 'portion', 3, 2], ['st-lemons', 'Lemons', 'pcs', 50, 15],
    ['st-mint', 'Mint', 'g', 400, 100], ['st-tea', 'Tea leaves', 'g', 600, 150], ['st-milk', 'Milk', 'ml', 6000, 2000],
  ].map(([id, name, unit, onHand, par]) => ({ id: id as string, name: name as string, unit: unit as 'g', onHand: onHand as number, par: par as number }));
  return {
    items,
    recipes: {
      'i-shakshuka': [{ stockItemId: 'st-eggs', qty: 2 }, { stockItemId: 'st-tomato', qty: 150 }, { stockItemId: 'st-bread', qty: 1 }],
      'i-croissant': [{ stockItemId: 'st-croissant', qty: 1 }],
      'i-hummus': [{ stockItemId: 'st-chickpeas', qty: 150 }, { stockItemId: 'st-tahini', qty: 30 }],
      'i-halloumi': [{ stockItemId: 'st-halloumi', qty: 2 }],
      'i-kibbeh': [{ stockItemId: 'st-kibbeh', qty: 1 }],
      'i-lamb': [{ stockItemId: 'st-lamb', qty: 1 }, { stockItemId: 'st-rice', qty: 200 }],
      'i-fish': [{ stockItemId: 'st-hammour', qty: 1 }, { stockItemId: 'st-rice', qty: 150 }],
      'i-lemon': [{ stockItemId: 'st-lemons', qty: 2 }, { stockItemId: 'st-mint', qty: 5 }],
      'i-karak': [{ stockItemId: 'st-tea', qty: 4 }, { stockItemId: 'st-milk', qty: 120 }],
    },
    moves: [],
    autoOut: [],
  };
}

/** Deducts stock for a sale and switches dishes off/on to match what can still be made. */
export function consumeStock(db: FakeDb, menuItemId: string, qty: number, by: string, ref: string) {
  db.stock ??= seedStock();
  const use = consumption(db.stock.recipes[menuItemId] ?? [], qty);
  for (const [id, n] of Object.entries(use)) {
    const it = db.stock.items.find((x) => x.id === id);
    if (!it) continue;
    const wasAbove = it.onHand > it.par;
    it.onHand = Math.max(0, it.onHand - n); // never negative: a count corrects reality
    db.stock.moves.unshift({ at: now(), itemId: id, itemName: it.name, kind: 'sale', delta: -n, reason: ref, by });
    if (wasAbove && it.onHand <= it.par) notify_(db, { type: 'case', staffId: null, title: `Low stock: ${it.name}`, body: `${it.onHand} ${it.unit} left (reorder at ${it.par})` });
  }
  db.stock.moves = db.stock.moves.slice(0, 200);
  refreshAvailability(db);
}

/** Dishes that can't be made are marked sold out; dishes we switched off come back when stock arrives. */
export function refreshAvailability(db: FakeDb) {
  db.stock ??= seedStock();
  const onHand = Object.fromEntries(db.stock.items.map((i) => [i.id, i.onHand]));
  for (const cat of db.menu.categories) for (const item of cat.items) {
    const recipe = db.stock.recipes[item.id];
    if (!recipe?.length) continue;
    const can = portionsLeft(recipe, onHand) > 0;
    if (!can && item.available) { item.available = false; db.stock.autoOut.push(item.id); notify_(db, { type: 'case', staffId: null, title: `${item.name.en} sold out`, body: 'Out of stock: switched off for guests and the register.' }); }
    else if (can && !item.available && db.stock.autoOut.includes(item.id)) { item.available = true; db.stock.autoOut = db.stock.autoOut.filter((x) => x !== item.id); }
  }
}

export interface PosTicketDb { id: string; kind: import('@app/core').TicketKind; label: string; guests: number; openedBy: string; openedAt: string; firedCourses: number[] }
export interface PosLineDb { menuItemId: string; grossUnitMinor: number; modifiers: string[]; note: string | null; seat: number | null; course: number; station: import('@app/core').Station; state: import('@app/core').LineState; discount: import('@app/core').LineDiscount | null; sentAt: string | null }

/** S65: this venue's POS connection (fake adapter in the demo; real adapters are partner work). */
export interface PosConfigDb {
  provider: import('../types').PosProviderId;
  status: 'not_connected' | 'connected' | 'error';
  locationRef: string | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  options: { autoCloseWhenPaid: boolean; postTipsToPos: boolean; syncMenu: boolean };
  log: { at: string; level: 'info' | 'error'; text: string }[];
}

const KEY_BASE = 'fakedb:v12';
const keyFor = (venueId: string) => `${KEY_BASE}:${venueId}`;

// ---------- active venue (RLS stand-in: every read/write is scoped to one venue) ----------
let activeVenue = DEMO_VENUE.id;
/** Which venue the fake reads and writes. Guest pages set it from the QR token; staff from their session. */
export function setActiveVenue(venueId: string) {
  if (VENUES.some((v) => v.venue.id === venueId)) activeVenue = venueId;
}
export const getActiveVenue = () => activeVenue;
export const venueForToken = (token: string) => VENUES.find((v) => token.startsWith(v.tokenPrefix))?.venue.id ?? null;
const receiptPrefix = () => VENUES.find((v) => v.venue.id === activeVenue)?.receiptPrefix ?? 'HLK';
export const nextReceiptNo = (db: FakeDb) => `${receiptPrefix()}-${String(++db.receiptSeq).padStart(6, '0')}`;
const CHANNEL = 'fakedb';
const now = () => new Date().toISOString();

export function newBill(db: FakeDb, tableId: string, items: BillItem[]): Bill {
  const id = `bill-${++db.seq}`;
  const totals = computeTotals(items, db.charges, { rateBp: db.venue.vatRateBp, pricesIncludeVat: db.venue.pricesIncludeVat });
  const bill: Bill = {
    id, venueId: db.venue.id, tableId, version: 1, status: 'open', currency: db.venue.currency, items,
    paidMinor: 0, reservedMinor: 0, openedAt: now(), ...totals,
  };
  db.bills[id] = bill;
  db.openBillByTable[tableId] = id;
  return bill;
}

export function seedDb(venueId: string = activeVenue): FakeDb {
  const meta = VENUES.find((v) => v.venue.id === venueId) ?? VENUES[0]!;
  const marina = meta.venue.id === 'venue-marina';
  const staff = staffForVenue(meta.venue.id);
  const seedTables = marina ? MARINA_TABLES : DEMO_TABLES;
  const db: FakeDb = {
    v: 3, venue: structuredClone(meta.venue), charges: structuredClone(DEMO_CHARGES),
    tables: seedTables.map((t, i) => ({ ...t, area: marina ? 'Café' : i < 8 ? 'Indoor' : 'Terrace', staffId: staff.find((s) => s.name === t.serverFirstName)?.id ?? null })),
    staff: structuredClone(staff), menu: structuredClone(DEMO_MENU), refunds: {}, audit: [], notifications: [], orders: {}, rewards: seedRewards(), cases: [], leads: [],
    announcements: [
      { id: 'an-1', at: new Date(Date.now() - 3 * 3_600_000).toISOString(), by: 'Karim', title: 'Kibbeh is off tonight', body: 'Supplier delay. Suggest the halloumi instead.' },
      { id: 'an-2', at: new Date(Date.now() - 26 * 3_600_000).toISOString(), by: 'Noura', title: 'Weekend brunch starts Friday', body: 'Breakfast menu runs until 15:00 on Fridays and Saturdays.' },
    ],
    bills: {}, openBillByTable: {}, attempts: {}, idem: {}, events: {}, receiptSeq: 0, links: {}, seq: 0,
    posTickets: {}, posLines: {}, billDiscounts: {}, kds: [], posShifts: [],
    stock: { ...seedStock(), autoOut: ['i-kibbeh'] },
    einvoices: [],
    sellerAddress: { street: marina ? 'Marina Walk 3' : 'Harbour Lane 1', city: 'Dubai', emirate: 'DXB' },
    printers: [
      { id: 'pr-receipt', name: 'Counter receipt printer', role: 'receipt', connection: 'virtual', address: null, width: 42, drawer: true, autoPrint: true },
      { id: 'pr-kitchen', name: 'Kitchen printer', role: 'kitchen', connection: 'virtual', address: null, width: 42, drawer: false, autoPrint: true },
      { id: 'pr-bar', name: 'Bar printer', role: 'bar', connection: 'virtual', address: null, width: 32, drawer: false, autoPrint: true },
    ],
    pos: marina
      ? { provider: 'none', status: 'not_connected', locationRef: null, connectedAt: null, lastSyncAt: null, options: { autoCloseWhenPaid: true, postTipsToPos: true, syncMenu: false }, log: [] }
      : { provider: 'fake', status: 'connected', locationRef: 'FAKE-LOC-001', connectedAt: new Date(Date.now() - 30 * 86_400_000).toISOString(), lastSyncAt: new Date(Date.now() - 4 * 60_000).toISOString(), options: { autoCloseWhenPaid: true, postTipsToPos: true, syncMenu: true }, log: [{ at: new Date(Date.now() - 4 * 60_000).toISOString(), level: 'info', text: 'Menu synced: 11 items' }] },
  };
  db.menu.venueId = meta.venue.id;
  if (marina) {
    seedHistory(db);
    for (const b of MARINA_BILLS) newBill(db, b.tableId, structuredClone(b.items));
    db.links = {};
    return db;
  }
  seedHistory(db);
  for (const b of DEMO_BILLS) newBill(db, b.tableId, structuredClone(b.items));
  const day = 86_400_000;
  db.links = {
    'cater-0412': { code: 'cater-0412', title: 'Office lunch catering, 40 guests', description: 'Mezze boxes and drinks, delivered Thursday 12:30.', amountMinor: 150_000, minAmountMinor: null, paidMinor: 0, expiresAt: new Date(Date.now() + 7 * day).toISOString(), status: 'active' },
    'deposit-terrace': { code: 'deposit-terrace', title: 'Terrace booking deposit', description: 'Any amount from AED 100. Deducted from your bill on the night.', amountMinor: null, minAmountMinor: 10_000, paidMinor: 0, expiresAt: new Date(Date.now() + 2 * day).toISOString(), status: 'active' },
    'event-old': { code: 'event-old', title: 'Iftar tasting menu', description: null, amountMinor: 32_000, minAmountMinor: null, paidMinor: 0, expiresAt: new Date(Date.now() - day).toISOString(), status: 'expired' },
    'paid-done': { code: 'paid-done', title: 'Birthday cake order', description: null, amountMinor: 18_000, minAmountMinor: null, paidMinor: 18_000, expiresAt: new Date(Date.now() + day).toISOString(), status: 'paid' },
  };
  return db;
}

// ---------- persistence ----------
const memory = new Map<string, FakeDb>();
const hasWindow = () => typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

function load(): FakeDb {
  const db = loadRaw();
  setActiveCurrency(db.venue.currency); // every amount formatted after a read uses this venue's currency
  return db;
}

function loadRaw(): FakeDb {
  if (hasWindow()) {
    try {
      const raw = window.localStorage.getItem(keyFor(activeVenue));
      if (raw) {
        const parsed = JSON.parse(raw) as FakeDb;
        if (parsed.v === 3) return parsed;
      }
    } catch {
      /* corrupted or blocked: reseed */
    }
  }
  const m = memory.get(activeVenue);
  if (m) return m;
  const fresh = seedDb(activeVenue);
  memory.set(activeVenue, fresh);
  return fresh;
}

function save(db: FakeDb) {
  memory.set(db.venue.id, db);
  if (hasWindow()) {
    try {
      window.localStorage.setItem(keyFor(db.venue.id), JSON.stringify(db));
    } catch {
      /* storage full or blocked: in-memory only */
    }
  }
}

type Listener = () => void;
const listeners = new Set<Listener>();
let channel: BroadcastChannel | null = null;
function ensureChannel() {
  if (channel || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = () => listeners.forEach((l) => l());
}

export function subscribe(l: Listener): () => void {
  ensureChannel();
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key?.startsWith(KEY_BASE) && l();
  if (hasWindow()) window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    if (hasWindow()) window.removeEventListener('storage', onStorage);
  };
}

function notify() {
  ensureChannel();
  channel?.postMessage('changed');
  listeners.forEach((l) => l());
}

/** Read-modify-write under a cross-tab lock (the fake's `select … for update`). */
export async function tx<T>(fn: (db: FakeDb) => T): Promise<T> {
  const run = () => {
    const db = load();
    sweep(db);
    const out = fn(db);
    save(db);
    notify();
    return out;
  };
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  if (locks) return locks.request('fakedb', async () => run());
  return run();
}

export function read<T>(fn: (db: FakeDb) => T): T {
  const db = load();
  sweep(db);
  return fn(db);
}

/** Resets every venue's demo data. */
export function resetDb() {
  for (const v of VENUES) save(seedDb(v.venue.id));
  notify();
}

// ---------- the money rules ----------
function sweep(db: FakeDb) {
  const t = Date.now();
  for (const a of Object.values(db.attempts)) {
    if (a.status === 'reserved' && a.reservedUntil && Date.parse(a.reservedUntil) < t) release(db, a, 'expired', 'TTL');
  }
  for (const l of Object.values(db.links)) if (l.status === 'active' && Date.parse(l.expiresAt) < t) l.status = 'expired';
}

export function reserve(
  db: FakeDb,
  input: { billId: string; billVersion: number; mode: AttemptRow['splitMode']; shareMinor: number; tipMinor: number; idempotencyKey: string; items?: AttemptRow['claims']; discountMinor?: number; dinerId?: string | null; pointsRedeemed?: number },
): AttemptRow {
  const existing = db.idem[input.idempotencyKey];
  if (existing && db.attempts[existing]) return db.attempts[existing];
  const b = db.bills[input.billId];
  if (!b) throw new PayError('BILL_NOT_FOUND');
  if (b.status !== 'open' && b.status !== 'part_paid') throw new PayError('BILL_NOT_PAYABLE', { status: b.status });
  if (b.version !== input.billVersion) throw new PayError('BILL_CHANGED', { version: b.version });
  const left = b.totalMinor - b.paidMinor - b.reservedMinor;
  if (input.shareMinor < Math.min(db.venue.minPaymentMinor, left)) throw new PayError('BELOW_MINIMUM');
  if (input.shareMinor > left) throw new PayError('EXCEEDS_REMAINING', { remainingMinor: left });
  for (const c of input.items ?? []) {
    const it = b.items.find((i) => i.id === c.itemId);
    if (!it || it.voided || it.claimedQty + c.qty > it.qty + 1e-9) throw new PayError('ITEM_UNAVAILABLE', { itemId: c.itemId });
  }
  for (const c of input.items ?? []) {
    const it = b.items.find((i) => i.id === c.itemId)!;
    it.claimedQty += c.qty;
  }
  const id = `att-${++db.seq}`;
  const row: AttemptRow = {
    id, billId: b.id, linkId: null, status: 'reserved', splitMode: input.mode, shareMinor: input.shareMinor, tipMinor: input.tipMinor,
    discountMinor: input.discountMinor ?? 0, amountMinor: input.shareMinor + input.tipMinor - (input.discountMinor ?? 0), method: null, cardLast4: null, receiptNo: null, failureCode: null,
    reservedUntil: new Date(Date.now() + RESERVATION_TTL_MS).toISOString(), createdAt: now(), capturedAt: null,
    idempotencyKey: input.idempotencyKey, billVersion: b.version, claims: input.items ?? [], receiptEmail: null, rating: null,
    tableId: b.tableId, staffId: db.tables.find((t) => t.id === b.tableId)?.staffId ?? null, refundedMinor: 0, dinerId: input.dinerId ?? null, pointsRedeemed: input.pointsRedeemed ?? 0,
    currency: b.currency,
  };
  db.attempts[id] = row;
  db.idem[input.idempotencyKey] = id;
  b.reservedMinor += input.shareMinor;
  return row;
}

export function release(db: FakeDb, a: AttemptRow, to: 'cancelled' | 'expired' | 'failed', code?: string) {
  if (!['reserved', 'pending', 'unknown'].includes(a.status)) return;
  a.status = to;
  a.failureCode = code ?? null;
  const b = a.billId ? db.bills[a.billId] : undefined;
  if (b) {
    b.reservedMinor -= a.shareMinor;
    for (const c of a.claims) {
      const it = b.items.find((i) => i.id === c.itemId);
      if (it) it.claimedQty = Math.max(0, it.claimedQty - c.qty);
    }
  }
}

/** capture_attempt: idempotent; late capture of a released attempt still records the money. */
export function capture(db: FakeDb, a: AttemptRow, method: PayMethod) {
  if (a.status === 'captured') return;
  const b = a.billId ? db.bills[a.billId] : undefined;
  if (b) {
    if ((HOLDS_AMOUNT as readonly string[]).includes(a.status)) b.reservedMinor -= a.shareMinor;
    b.paidMinor += a.shareMinor;
    b.status = statusFor(b.totalMinor, b.paidMinor);
    if (b.status === 'paid') delete db.openBillByTable[b.tableId ?? ''];
  }
  if (a.linkId) {
    const l = db.links[a.linkId];
    if (l) {
      l.paidMinor += a.shareMinor;
      if (l.amountMinor !== null && l.paidMinor >= l.amountMinor) l.status = 'paid';
    }
  }
  a.status = 'captured';
  a.method = method;
  a.cardLast4 = method === 'card' ? '4242' : null;
  a.capturedAt = now();
  a.receiptNo = nextReceiptNo(db);
  if (a.dinerId && a.pointsRedeemed && !db.rewards.points.some((x) => x.key === `redeem:${a.id}`)) {
    db.rewards.points.push({ id: `pt-${++db.seq}`, dinerId: a.dinerId, delta: -a.pointsRedeemed, reason: 'redeem', attemptId: a.id, key: `redeem:${a.id}`, at: now() });
  }
  if (a.dinerId && !db.rewards.points.some((x) => x.key === `earn:${a.id}`)) {
    // placeholder rule: 1 point per AED 1 of the bill share (set in replica-launch)
    db.rewards.points.push({ id: `pt-${++db.seq}`, dinerId: a.dinerId, delta: Math.floor(a.shareMinor / 100), reason: 'earn_payment', attemptId: a.id, key: `earn:${a.id}`, at: now() });
  }
  const table = db.tables.find((t) => t.id === a.tableId);
  notify_(db, {
    type: a.linkId ? 'link_paid' : 'payment',
    staffId: a.staffId,
    title: a.linkId ? `Payment link paid` : `Table ${table?.label ?? '?'} paid`,
    body: `AED ${(a.amountMinor / 100).toFixed(2)}${a.tipMinor ? ` incl. AED ${(a.tipMinor / 100).toFixed(2)} tip` : ''} · ${a.channel === 'pos' ? 'POS' : a.channel === 'terminal' ? 'terminal' : a.linkId ? 'link' : 'QR'}`,
  });
}

export function notify_(db: FakeDb, n: Omit<NotificationDb, 'id' | 'at' | 'readBy'>) {
  db.notifications.unshift({ ...n, id: `nt-${++db.seq}`, at: now(), readBy: [] });
  if (db.notifications.length > 200) db.notifications.length = 200;
}

export function audit(db: FakeDb, actor: string, action: string, entity: string, detail: string) {
  db.audit.unshift({ id: `au-${++db.seq}`, at: now(), actor, action, entity, detail });
}

/** Webhook ledger: (provider, event_id) unique. Returns false for a duplicate delivery. */
export function recordEvent(db: FakeDb, eventId: string): boolean {
  if (db.events[eventId]) return false;
  db.events[eventId] = true;
  return true;
}

/** apply_bill_totals: bump version, recompute, shed newest reservations if the new total can't hold them. */
export function applyItems(db: FakeDb, b: Bill, items: BillItem[]) {
  const net = items.filter((i) => !i.voided).reduce((t, i) => t + i.lineTotalMinor, 0);
  const totals = computeTotals(items, db.charges, { rateBp: db.venue.vatRateBp, pricesIncludeVat: db.venue.pricesIncludeVat }, orderDiscountMinor(net, db.billDiscounts?.[b.id] ?? null));
  b.items = items;
  const holders = Object.values(db.attempts)
    .filter((a) => a.billId === b.id && (a.status === 'reserved' || a.status === 'pending'))
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt) || y.id.localeCompare(x.id));
  for (const a of holders) {
    if (b.paidMinor + b.reservedMinor <= totals.totalMinor) break;
    release(db, a, 'cancelled', 'BILL_CHANGED');
  }
  Object.assign(b, totals);
  b.version += 1;
  b.status = statusFor(b.totalMinor, b.paidMinor);
}

// ---------- Fake POS controls (dev page) ----------
export const fakePos = {
  get tables() {
    return read((db) => db.tables.map(({ id, label, qrToken, serverFirstName }) => ({ id, label, qrToken, serverFirstName })));
  },
  catalog: POS_CATALOG,
  async addItem(tableId: string, catalogIndex: number) {
    await tx((db) => {
      const p = POS_CATALOG[catalogIndex];
      if (!p) return;
      const billId = db.openBillByTable[tableId];
      const b = billId ? db.bills[billId] : newBill(db, tableId, []);
      if (!b) return;
      const item: BillItem = { id: `pos-${++db.seq}`, name: p.name, nameAr: p.nameAr, qty: 1, unitPriceMinor: p.unit, lineTotalMinor: p.unit, modifiers: [], voided: false, claimedQty: 0 };
      applyItems(db, b, [...b.items, item]);
    });
  },
  async voidLastItem(tableId: string) {
    await tx((db) => {
      const b = db.bills[db.openBillByTable[tableId] ?? ''];
      if (!b) return;
      const idx = [...b.items].reverse().findIndex((i) => !i.voided && i.claimedQty === 0);
      if (idx < 0) return;
      const realIdx = b.items.length - 1 - idx;
      applyItems(db, b, b.items.map((i, k) => (k === realIdx ? { ...i, voided: true } : i)));
    });
  },
  async discount(tableId: string, pctBp: number) {
    await tx((db) => {
      const b = db.bills[db.openBillByTable[tableId] ?? ''];
      if (!b) return;
      const disc = Math.round((b.subtotalMinor * pctBp) / 10_000);
      const totals = computeTotals(b.items, db.charges, { rateBp: db.venue.vatRateBp, pricesIncludeVat: true }, disc);
      applyItems(db, b, b.items);
      Object.assign(b, totals);
      b.status = statusFor(b.totalMinor, b.paidMinor);
    });
  },
  async closeBill(tableId: string) {
    await tx((db) => {
      const id = db.openBillByTable[tableId];
      if (!id || !db.bills[id]) return;
      for (const a of Object.values(db.attempts)) if (a.billId === id) release(db, a, 'cancelled', 'BILL_CLOSED');
      db.bills[id]!.status = 'closed';
      delete db.openBillByTable[tableId];
    });
  },
  snapshot() {
    return read((db) => Object.values(db.bills).filter((b) => db.openBillByTable[b.tableId ?? ''] === b.id));
  },
  reset: resetDb,
};

// ---------- Fake PSP controls (hosted checkout stand-in) ----------
export const fakePsp = {
  async approve(attemptId: string, opts: { duplicateWebhook?: boolean } = {}) {
    const deliver = () =>
      tx((db) => {
        const a = db.attempts[attemptId];
        if (!a) throw new PayError('NOT_FOUND');
        if (!recordEvent(db, `evt_${attemptId}_captured`)) return; // duplicate delivery -> no-op
        capture(db, a, a.method ?? 'card');
      });
    await deliver();
    if (opts.duplicateWebhook) await deliver();
  },
  async decline(attemptId: string) {
    await tx((db) => {
      const a = db.attempts[attemptId];
      if (!a || !recordEvent(db, `evt_${attemptId}_failed`)) return;
      release(db, a, 'failed', 'card_declined');
    });
  },
  async timeout(attemptId: string) {
    await tx((db) => {
      const a = db.attempts[attemptId];
      if (a && a.status === 'pending') a.status = 'unknown';
    });
  },
};

/** A menu item with its effective schedule (item, else category): what pricing and guests must use. */
export function findMenuItem(db: FakeDb, id: string): import('../types').MenuItem | null {
  for (const c of db.menu.categories) {
    const it = c.items.find((i) => i.id === id);
    if (it) return { ...it, schedule: effectiveSchedule(it, c) };
  }
  return null;
}

/** The menu guests and the register see: effective schedules on every item. */
export function guestMenu(db: FakeDb): import('../types').Menu {
  const m = structuredClone(db.menu);
  for (const c of m.categories) for (const it of c.items) it.schedule = effectiveSchedule(it, c);
  return m;
}
