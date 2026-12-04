import { pintAeCreditNoteXml, allocateTips, can, isPairingCode, maskReceiptTarget, normalizeReceiptTarget, PAIRING_TTL_MS, type ReceiptChannel, DEFAULT_TIP_RULES, validateTipRules, isCurrency, validAccent, validateMenuItem, validateSchedule, isTrn, mulBp, PayError, pintAeInvoiceXml, portionsLeft, stockStatus, validStockQty, PLACEHOLDER_FEE_BP, refundableMinor, rescaleMinor, setActiveCurrency, validateSettings, type Action, type StaffRole } from '@app/core';
import type { DashboardApi, DeviceRow, ReceiptDelivery, PaymentDetail, PaymentRow, PosProviderInfo, PosSettings, Range, ReconDay, StaffSession, StockView } from '../types';
import { ORG_STAFF, POS_CATALOG, VENUES } from './seed';
import { audit, getActiveVenue, read, refreshAvailability, seedStock, setActiveVenue, subscribe, tx, type AttemptRow, type FakeDb } from './store';

/** POS systems shown in S65. Only the fake one connects in the demo; the rest need a partner agreement. */
const POS_PROVIDERS: PosProviderInfo[] = [
  { id: 'fake', name: 'Demo POS (fake)', availability: 'demo', auth: 'none' },
  { id: 'foodics', name: 'Foodics', availability: 'partner_required', auth: 'oauth' },
  { id: 'oracle_simphony', name: 'Oracle Simphony', availability: 'partner_required', auth: 'on_prem_agent' },
  { id: 'toast', name: 'Toast', availability: 'partner_required', auth: 'api_key' },
  { id: 'lightspeed', name: 'Lightspeed Restaurant', availability: 'partner_required', auth: 'oauth' },
  { id: 'revel', name: 'Revel', availability: 'partner_required', auth: 'api_key' },
];

/** Session for one staff member at one venue, built from org-level roles. */
function sessionFor(staffId: string, venueId?: string): StaffSession {
  const st = ORG_STAFF.find((x) => x.id === staffId && x.active);
  if (!st) throw new PayError('FORBIDDEN');
  const venues = VENUES.filter((v) => st.roles[v.venue.id]).map((v) => ({ venueId: v.venue.id, name: v.venue.name.en, role: st.roles[v.venue.id]! }));
  const pick = venues.find((v) => v.venueId === venueId) ?? venues[0];
  if (!pick) throw new PayError('FORBIDDEN');
  return { staffId: st.id, name: st.name, role: pick.role, venueId: pick.venueId, venueName: pick.name, venues };
}

function persist(s: StaffSession | null) {
  cached = s;
  if (s) setActiveVenue(s.venueId);
  try {
    if (s) window.localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else window.localStorage.removeItem(SESSION_KEY);
  } catch {
    /* in-memory only */
  }
}

const SESSION_KEY = 'fake-staff-session:v2';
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
  if (cached) setActiveVenue(cached.venueId); // every read below is scoped to this venue
  return cached;
}

function guard(action: Action): StaffSession {
  const s = currentSession();
  if (!s) throw new PayError('FORBIDDEN', { reason: 'signed_out' });
  if (getActiveVenue() !== s.venueId) setActiveVenue(s.venueId);
  if (!can(s.role, action)) throw new PayError('FORBIDDEN', { action });
  return s;
}

/** Receipts are queued and logged; the demo never sends anything. A real provider (email/SMS) drains the queue. */
export function queueReceipt(db: FakeDb, attemptId: string, channel: ReceiptChannel, raw: string, by: string): ReceiptDelivery {
  const a = db.attempts[attemptId];
  if (!a || a.status !== 'captured') throw new PayError('NOT_FOUND');
  const target = normalizeReceiptTarget(channel, raw);
  if (!target) throw new PayError('INVALID_INPUT', { field: channel === 'email' ? 'email' : 'phone' });
  db.receiptLog ??= [];
  // the same receipt to the same place within a minute is a double click, not a second message
  const recent = db.receiptLog.find((r) => r.attemptId === attemptId && r.channel === channel && r.to === maskReceiptTarget(channel, target) && Date.now() - Date.parse(r.at) < 60_000);
  if (recent) return recent;
  const row = { id: `rcp-${++db.seq}`, attemptId, at: new Date().toISOString(), channel, to: maskReceiptTarget(channel, target), by, status: 'queued' as const };
  db.receiptLog.unshift(row);
  if (channel === 'email') a.receiptEmail = target;
  return row;
}

const code6 = (db: FakeDb) => {
  const taken = new Set((db.devices ?? []).map((d) => d.pairingCode));
  for (;;) { const c = String(100000 + Math.floor(Math.random() * 900000)); if (!taken.has(c)) return c; }
};
export function seedDevices(): DeviceRow[] {
  const at = new Date(Date.now() - 2 * 3_600_000).toISOString();
  return [
    { id: 'dev-1', name: 'Front phone (demo terminal)', kind: 'softpos_phone', platform: 'android', status: 'active', pairingCode: null, pairingExpiresAt: null, lastSeenAt: at, adapter: 'fake', createdAt: at },
    { id: 'dev-2', name: 'Counter receipt printer', kind: 'printer', platform: 'web', status: 'active', pairingCode: null, pairingExpiresAt: null, lastSeenAt: at, adapter: 'escpos', createdAt: at },
  ];
}
export function pairDeviceDb(db: FakeDb, code: string, platform: 'ios' | 'android' | 'web', now = Date.now()): DeviceRow {
  if (!isPairingCode(code)) throw new PayError('INVALID_INPUT', { field: 'code' });
  const d = (db.devices ?? []).find((x) => x.status === 'pairing' && x.pairingCode === code);
  if (!d || (d.pairingExpiresAt && Date.parse(d.pairingExpiresAt) < now)) throw new PayError('NOT_FOUND', { reason: 'bad_or_expired_code' });
  d.status = 'active'; d.platform = platform; d.pairingCode = null; d.pairingExpiresAt = null; d.lastSeenAt = new Date(now).toISOString();
  return structuredClone(d);
}

function stockView(db: FakeDb): StockView {
  db.stock ??= seedStock();
  const onHand = Object.fromEntries(db.stock.items.map((i) => [i.id, i.onHand]));
  return {
    items: db.stock.items.map((i) => ({ ...i, status: stockStatus(i.onHand, i.par) })),
    dishes: db.menu.categories.flatMap((c) => c.items).map((it) => {
      const recipe = db.stock.recipes[it.id] ?? [];
      const left = portionsLeft(recipe, onHand);
      return { menuItemId: it.id, name: it.name.en, recipe, portionsLeft: Number.isFinite(left) ? left : null, autoSoldOut: db.stock.autoOut.includes(it.id) };
    }),
    moves: db.stock.moves.slice(0, 40),
  };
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
    refundedMinor: a.refundedMinor, staffName: staff?.name ?? null, receiptNo: a.receiptNo, cardLast4: a.cardLast4, rating: a.rating, currency: a.currency ?? 'AED',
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
    // org-level list: the role shown is the person's role at their first venue
    return ORG_STAFF.filter((s) => s.active).map((s) => ({ staffId: s.id, name: s.name, role: Object.values(s.roles)[0]! }));
  },

  async signIn(staffId) {
    await wait();
    const s = sessionFor(staffId);
    persist(s);
    return s;
  },

  async issueBusinessInvoice(paymentId, buyer) {
    const s = guard('payments.refund'); // owner/manager: tax documents
    if (!isTrn(buyer.trn)) throw new PayError('INVALID_INPUT', { field: 'trn' });
    if (buyer.legalName.trim().length < 2 || buyer.street.trim().length < 2 || buyer.city.trim().length < 2) throw new PayError('INVALID_INPUT', { field: 'buyer' });
    await wait();
    return tx((db) => {
      db.einvoices ??= [];
      const a = db.attempts[paymentId];
      if (!a || a.status !== 'captured' || !a.billId) throw new PayError('NOT_FOUND');
      const existing = db.einvoices.find((x) => x.paymentId === paymentId && x.status !== 'rejected');
      if (existing) return structuredClone(existing);
      const b = db.bills[a.billId]!;
      // a business invoice covers what this payment paid for: the bill when it paid it all, otherwise its share as one line
      const whole = a.shareMinor === b.totalMinor;
      const share = a.shareMinor;
      const vat = whole ? b.vatMinor : Math.round((share * db.venue.vatRateBp) / (10_000 + db.venue.vatRateBp));
      const year = new Date().getUTCFullYear();
      const seq = db.einvoices.filter((x) => x.number.startsWith(`INV-${year}-`)).length + 1;
      const number = `INV-${year}-${String(seq).padStart(6, '0')}`;
      const input = {
        number, uuid: crypto.randomUUID(), issueDate: new Date().toISOString().slice(0, 10), currency: b.currency, vatRateBp: db.venue.vatRateBp,
        seller: { legalName: db.venue.legalName, trn: db.venue.trn, ...db.sellerAddress },
        buyer: { ...buyer, legalName: buyer.legalName.trim(), street: buyer.street.trim(), city: buyer.city.trim() },
        paymentMeans: a.method === 'cash' ? 'cash' as const : 'card' as const,
        lines: whole ? b.items.filter((i) => !i.voided).map((i) => ({ name: i.name, qty: i.qty, amountMinor: i.lineTotalMinor })) : [{ name: `Share of bill ${a.receiptNo ?? ''}`.trim(), qty: 1, amountMinor: share }],
        chargesMinor: whole ? b.chargesMinor : 0, discountMinor: whole ? b.discountMinor : 0, vatMinor: vat, totalMinor: share,
      };
      const xml = pintAeInvoiceXml(input);
      // demo ASP: accepts anything that passed our validation. A real ASP validates against PINT AE and the FTA.
      const inv = { number, paymentId, issuedAt: new Date().toISOString(), buyer: input.buyer, totalMinor: share, currency: b.currency, status: 'accepted' as const, aspRef: `DEMO-ASP-${seq}`, aspMessage: 'Accepted by the demo ASP (not the FTA)', xml };
      db.einvoices.unshift(inv);
      audit(db, s.name, 'einvoice.issue', 'payment', `${number} for ${input.buyer.legalName} (TRN ${input.buyer.trn})`);
      return structuredClone(inv);
    });
  },

  async issueCreditNote(invoiceNumber, amountMinor, reason) {
    const s = guard('payments.refund');
    await wait();
    return tx((db) => {
      const inv = (db.einvoices ?? []).find((x) => x.number === invoiceNumber);
      if (!inv) throw new PayError('NOT_FOUND');
      const a = db.attempts[inv.paymentId]!;
      db.creditNotes ??= [];
      const done = db.creditNotes.filter((c) => c.invoiceNumber === invoiceNumber).reduce((x, c) => x + c.totalMinor, 0);
      // a credit note follows a real refund: it can never hand back more than was refunded on this payment
      if (amountMinor + done > a.refundedMinor) throw new PayError('EXCEEDS_REMAINING', { creditableMinor: Math.max(0, a.refundedMinor - done) });
      const year = new Date().getUTCFullYear();
      const seq = db.creditNotes.filter((c) => c.number.startsWith(`CN-${year}-`)).length + 1;
      const number = `CN-${year}-${String(seq).padStart(6, '0')}`;
      let xml: string;
      try {
        xml = pintAeCreditNoteXml({
          number, uuid: crypto.randomUUID(), issueDate: new Date().toISOString().slice(0, 10), currency: inv.currency, vatRateBp: db.venue.vatRateBp,
          seller: { legalName: db.venue.legalName, trn: db.venue.trn, ...db.sellerAddress }, buyer: inv.buyer,
          original: { number: inv.number, issueDate: inv.issuedAt.slice(0, 10), totalMinor: inv.totalMinor }, alreadyCreditedMinor: done, reason: reason.trim(), creditMinor: amountMinor,
        });
      } catch { throw new PayError('INVALID_INPUT', { field: 'credit' }); }
      const row = { number, invoiceNumber, paymentId: inv.paymentId, issuedAt: new Date().toISOString(), totalMinor: amountMinor, currency: inv.currency, reason: reason.trim(), status: 'accepted' as const, aspRef: `DEMO-ASP-CN-${seq}`, aspMessage: 'Accepted by the demo ASP (not the FTA)', xml };
      db.creditNotes.unshift(row);
      audit(db, s.name, 'einvoice.credit_note', 'payment', `${number} credits ${invoiceNumber}`);
      return structuredClone(row);
    });
  },

  async creditNotes() {
    guard('payments.refund');
    await wait(60);
    return read((db) => structuredClone(db.creditNotes ?? []));
  },

  async businessInvoices() {
    guard('payments.refund');
    await wait(60);
    return read((db) => structuredClone(db.einvoices ?? []));
  },

  async stock() {
    guard('menu.toggle_availability');
    await wait(80);
    return read((db) => stockView(db));
  },

  async stockAdjust(itemId, kind, qty, reason) {
    const s = guard('menu.manage');
    if (!validStockQty(qty) || (kind !== 'count' && qty === 0)) throw new PayError('INVALID_INPUT', { field: 'qty' });
    if ((kind === 'waste' || kind === 'count') && reason.trim().length < 3) throw new PayError('INVALID_INPUT', { field: 'reason' });
    await wait();
    return tx((db) => {
      db.stock ??= seedStock();
      const it = db.stock.items.find((x) => x.id === itemId);
      if (!it) throw new PayError('NOT_FOUND');
      const delta = kind === 'receive' ? qty : kind === 'waste' ? -Math.min(qty, it.onHand) : qty - it.onHand;
      it.onHand = Math.max(0, it.onHand + delta);
      db.stock.moves.unshift({ at: new Date().toISOString(), itemId, itemName: it.name, kind, delta, reason: reason.trim() || null, by: s.name });
      refreshAvailability(db);
      audit(db, s.name, `stock.${kind}`, 'stock', `${it.name} ${delta >= 0 ? '+' : ''}${delta} ${it.unit}${reason.trim() ? ` (${reason.trim()})` : ''}`);
      return stockView(db);
    });
  },

  async saveStockItem(i) {
    const s = guard('menu.manage');
    const name = i.name.trim();
    if (name.length < 2 || !['g', 'ml', 'pcs', 'portion'].includes(i.unit) || !validStockQty(i.par) || (i.onHand !== undefined && !validStockQty(i.onHand))) throw new PayError('INVALID_INPUT');
    await wait();
    return tx((db) => {
      db.stock ??= seedStock();
      const ex = i.id ? db.stock.items.find((x) => x.id === i.id) : undefined;
      if (ex) { ex.name = name.slice(0, 60); ex.unit = i.unit; ex.par = i.par; }
      else db.stock.items.push({ id: `st-${++db.seq}`, name: name.slice(0, 60), unit: i.unit, par: i.par, onHand: i.onHand ?? 0 });
      refreshAvailability(db);
      audit(db, s.name, 'stock.item', 'stock', name);
      return stockView(db);
    });
  },

  async setRecipe(menuItemId, lines) {
    const s = guard('menu.manage');
    if (lines.some((l) => !Number.isInteger(l.qty) || l.qty <= 0 || l.qty > 100_000)) throw new PayError('INVALID_INPUT', { field: 'qty' });
    await wait();
    return tx((db) => {
      db.stock ??= seedStock();
      if (!db.menu.categories.some((c) => c.items.some((x) => x.id === menuItemId))) throw new PayError('NOT_FOUND');
      if (lines.some((l) => !db.stock.items.some((x) => x.id === l.stockItemId))) throw new PayError('NOT_FOUND', { field: 'stockItemId' });
      if (lines.length) db.stock.recipes[menuItemId] = lines.map((l) => ({ stockItemId: l.stockItemId, qty: l.qty }));
      else delete db.stock.recipes[menuItemId];
      refreshAvailability(db);
      audit(db, s.name, 'stock.recipe', 'stock', `${menuItemId}: ${lines.length} ingredient(s)`);
      return stockView(db);
    });
  },

  async switchVenue(venueId) {
    await wait(80);
    const cur = currentSession();
    if (!cur) throw new PayError('FORBIDDEN', { reason: 'signed_out' });
    if (!cur.venues.some((v) => v.venueId === venueId)) throw new PayError('FORBIDDEN'); // not staff there
    const next = sessionFor(cur.staffId, venueId);
    persist(next);
    return next;
  },

  posProviders: () => POS_PROVIDERS,

  async posSettings() {
    guard('pos.manage');
    await wait(80);
    return read((db) => structuredClone(db.pos) as PosSettings);
  },

  async posConnect(provider, locationRef) {
    const s = guard('pos.connect');
    await wait();
    const info = POS_PROVIDERS.find((p) => p.id === provider);
    if (!info) throw new PayError('NOT_FOUND');
    const ref = locationRef.trim();
    if (!/^[A-Za-z0-9._-]{3,64}$/.test(ref)) throw new PayError('INVALID_INPUT', { field: 'locationRef' });
    return tx((db) => {
      const at = new Date().toISOString();
      if (info.availability !== 'demo') {
        // interface exists, adapter does not: record it honestly instead of pretending
        db.pos.log.unshift({ at, level: 'error', text: `${info.name}: needs a partner agreement and credentials. Not connected.` });
        db.pos.status = db.pos.provider === 'none' ? 'not_connected' : db.pos.status;
        audit(db, s.name, 'pos.connect_failed', 'pos', `${info.name} (partner required)`);
        throw new PayError('PARTNER_REQUIRED', { provider });
      }
      db.pos = { ...db.pos, provider, status: 'connected', locationRef: ref, connectedAt: at, lastSyncAt: at };
      db.pos.log.unshift({ at, level: 'info', text: `Connected to ${info.name}, location ${ref}` });
      audit(db, s.name, 'pos.connect', 'pos', `${info.name} ${ref}`);
      return structuredClone(db.pos) as PosSettings;
    });
  },

  async posDisconnect() {
    const s = guard('pos.connect');
    await wait();
    return tx((db) => {
      const at = new Date().toISOString();
      const was = POS_PROVIDERS.find((p) => p.id === db.pos.provider)?.name ?? db.pos.provider;
      db.pos = { ...db.pos, provider: 'none', status: 'not_connected', locationRef: null, connectedAt: null };
      db.pos.log.unshift({ at, level: 'info', text: `Disconnected from ${was}. Bills are now built in the staff app.` });
      audit(db, s.name, 'pos.disconnect', 'pos', was);
      return structuredClone(db.pos) as PosSettings;
    });
  },

  async posSetOptions(o) {
    const s = guard('pos.manage');
    await wait(100);
    return tx((db) => {
      db.pos.options = { autoCloseWhenPaid: !!o.autoCloseWhenPaid, postTipsToPos: !!o.postTipsToPos, syncMenu: !!o.syncMenu };
      audit(db, s.name, 'pos.options', 'pos', Object.entries(db.pos.options).map(([k, v]) => `${k}=${v ? 'on' : 'off'}`).join(', '));
      return structuredClone(db.pos) as PosSettings;
    });
  },

  async posSyncNow() {
    const s = guard('pos.manage');
    await wait();
    return tx((db) => {
      if (db.pos.status !== 'connected') throw new PayError('POS_NOT_CONNECTED');
      const at = new Date().toISOString();
      const open = Object.keys(db.openBillByTable).length;
      db.pos.lastSyncAt = at;
      db.pos.log.unshift({ at, level: 'info', text: `Synced: ${open} open bills${db.pos.options.syncMenu ? `, ${POS_CATALOG.length} POS menu items` : ''}` });
      db.pos.log = db.pos.log.slice(0, 20);
      audit(db, s.name, 'pos.sync', 'pos', `${open} open bills`);
      return structuredClone(db.pos) as PosSettings;
    });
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
      const rules = db.tipRules ?? DEFAULT_TIP_RULES;
      const groups = new Map<string | null, AttemptRow[]>();
      list.forEach((a) => groups.set(a.staffId ?? null, [...(groups.get(a.staffId ?? null) ?? []), a]));
      const own = (id: string | null) => (groups.get(id) ?? []).reduce((x, a) => x + a.tipMinor, 0);
      const attributed = [...groups.keys()].map((staffId) => ({ staffId, amountMinor: own(staffId) }));
      const eligible = db.staff.filter((m) => m.active).map((m) => ({ staffId: m.id, role: m.role }));
      const rows = allocateTips(attributed, eligible, rules).map((a) => {
        const mine = groups.get(a.staffId) ?? [];
        const base = mine.reduce((x, p) => x + p.shareMinor, 0);
        return {
          staffId: a.staffId, name: db.staff.find((x) => x.id === a.staffId)?.name ?? 'Team pool', payments: mine.length,
          tipsMinor: a.amountMinor, ownTipsMinor: own(a.staffId), tipRateBp: base ? Math.round((own(a.staffId) / base) * 10_000) : 0,
        };
      });
      return rows.filter((r) => can(s.role, 'tips.view_all') || r.staffId === s.staffId).sort((a, b) => b.tipsMinor - a.tipsMinor);
    });
  },

  async sendPaymentReceipt(paymentId, channel, target) {
    const s = guard('payments.view');
    await wait();
    return tx((db) => queueReceipt(db, paymentId, channel, target, s.name));
  },

  async receiptDeliveries(paymentId) {
    guard('payments.view');
    await wait();
    return read((db) => (db.receiptLog ?? []).filter((r) => r.attemptId === paymentId).map(({ attemptId: _a, ...r }) => r));
  },

  async devices() {
    guard('pos.manage');
    await wait();
    return read((db) => structuredClone(db.devices ?? seedDevices()).map((d) => (d.status === 'pairing' && d.pairingExpiresAt && Date.parse(d.pairingExpiresAt) < Date.now() ? { ...d, pairingCode: null } : d)));
  },

  async registerDevice(name, kind) {
    const s = guard('pos.manage');
    const n = name.trim();
    if (n.length < 2 || n.length > 60) throw new PayError('INVALID_INPUT', { field: 'name' });
    return tx((db) => {
      db.devices ??= seedDevices();
      const d: DeviceRow = { id: `dev-${++db.seq}`, name: n, kind, platform: null, status: 'pairing', pairingCode: code6(db), pairingExpiresAt: new Date(Date.now() + PAIRING_TTL_MS).toISOString(), lastSeenAt: null, adapter: kind === 'card_reader' ? 'stripe_terminal' : kind === 'printer' ? 'escpos' : 'fake', createdAt: new Date().toISOString() };
      db.devices.push(d);
      audit(db, s.name, 'device.register', 'device', `${n} (${kind})`);
      return structuredClone(d);
    });
  },

  async renameDevice(id, name) {
    const s = guard('pos.manage');
    const n = name.trim();
    if (n.length < 2 || n.length > 60) throw new PayError('INVALID_INPUT', { field: 'name' });
    await tx((db) => {
      const d = (db.devices ??= seedDevices()).find((x) => x.id === id);
      if (!d) throw new PayError('NOT_FOUND');
      audit(db, s.name, 'device.rename', 'device', `${d.name} → ${n}`);
      d.name = n;
    });
  },

  async setDeviceStatus(id, status) {
    const s = guard('pos.manage');
    await tx((db) => {
      const d = (db.devices ??= seedDevices()).find((x) => x.id === id);
      if (!d) throw new PayError('NOT_FOUND');
      if (d.status === 'pairing') throw new PayError('INVALID_INPUT', { reason: 'not_paired_yet' });
      d.status = status;
      audit(db, s.name, status === 'disabled' ? 'device.disable' : 'device.enable', 'device', d.name);
    });
  },

  async removeDevice(id) {
    const s = guard('pos.manage');
    await tx((db) => {
      const devices = (db.devices ??= seedDevices());
      const d = devices.find((x) => x.id === id);
      if (!d) throw new PayError('NOT_FOUND');
      db.devices = devices.filter((x) => x.id !== id);
      audit(db, s.name, 'device.remove', 'device', d.name);
    });
  },

  async tipRules() {
    guard('tips.view_own');
    await wait();
    return read((db) => structuredClone(db.tipRules ?? DEFAULT_TIP_RULES));
  },

  async saveTipRules(r) {
    const s = guard('settings.manage');
    const errors = validateTipRules(r);
    if (errors.length) throw new PayError('INVALID_INPUT', { errors });
    await tx((db) => {
      db.tipRules = structuredClone(r);
      db.venue.tipMode = r.mode === 'individual' ? 'individual' : 'pooled'; // the guest tip screen says who the tip goes to
      audit(db, s.name, 'tips.rules', 'venue', r.mode === 'pooled_weighted' ? `weighted: ${Object.entries(r.weights).map(([k, v]) => `${k} ${v}`).join(', ')}` : r.mode);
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
          id: t.id, label: t.label, area: t.area, kind: t.kind ?? 'table', qrToken: t.qrToken, staffId: t.staffId, staffName: db.staff.find((s) => s.id === t.staffId)?.name ?? null,
          openBill: bill ? { totalMinor: bill.totalMinor, paidMinor: bill.paidMinor, status: bill.status } : null,
        };
      }),
    );
  },

  async addTable(label, area, kind = 'table') {
    const s = guard('tables.manage');
    await wait();
    await tx((db) => {
      const clean = label.trim();
      if (!clean || clean.length > 12) throw new PayError('BELOW_MINIMUM', { field: 'label' });
      if (db.tables.some((t) => t.label.toLowerCase() === clean.toLowerCase())) throw new PayError('EXCEEDS_REMAINING', { field: 'label', reason: 'duplicate' });
      const id = `table-x${++db.seq}`;
      // the prefix is how a guest's QR finds its venue in the demo (the real backend looks the token up)
      const token = `${VENUES.find((v) => v.venue.id === db.venue.id)?.tokenPrefix ?? 'demo-'}${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 6)}`;
      db.tables.push({ id, label: clean, qrToken: token, serverFirstName: null, staffId: null, area: area.trim() || 'Indoor', kind });
      audit(db, s.name, 'table.create', 'table', `${kind === 'counter' ? 'Counter' : 'Table'} ${clean} (${area || 'Indoor'})`);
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
      currency: db.venue.currency, vatRateBp: db.venue.vatRateBp, branding: db.venue.branding ?? null,
      currencyLockedReason: Object.keys(db.openBillByTable).length || Object.values(db.bills).some((b) => !b.tableId && (b.status === 'open' || b.status === 'part_paid') && b.items.length) ? 'open_bills' as const : null,
    }));
  },

  async setCurrency(currency, vatRateBp) {
    const s = guard('venue.currency');
    if (!isCurrency(currency)) throw new PayError('INVALID_INPUT', { field: 'currency' });
    if (!Number.isInteger(vatRateBp) || vatRateBp < 0 || vatRateBp > 3000) throw new PayError('INVALID_INPUT', { field: 'vatRateBp' });
    await wait();
    return tx((db) => {
      const open = Object.values(db.bills).some((b) => (b.status === 'open' || b.status === 'part_paid' || b.status === 'needs_attention') && (b.items.length || b.reservedMinor));
      const from = db.venue.currency;
      if (open && from !== currency) throw new PayError('CURRENCY_LOCKED', { reason: 'open_bills' });
      let rescaledItems = 0;
      if (from !== currency) {
        // keep face values when decimals change (42.00 -> 42.000); never apply exchange rates
        for (const cat of db.menu.categories) for (const it of cat.items) {
          it.priceMinor = rescaleMinor(it.priceMinor, from, currency); rescaledItems++;
          for (const g of it.groups) for (const m of g.modifiers) m.priceDeltaMinor = rescaleMinor(m.priceDeltaMinor, from, currency);
        }
        db.venue.minPaymentMinor = rescaleMinor(db.venue.minPaymentMinor, from, currency);
        db.menu.version += 1;
      }
      db.venue.currency = currency;
      db.venue.vatRateBp = vatRateBp;
      setActiveCurrency(currency);
      audit(db, s.name, 'venue.currency', 'venue', `${from} → ${currency}, VAT ${vatRateBp / 100}%${from !== currency ? `, ${rescaledItems} menu prices kept at face value` : ''}`);
      return { rescaledItems };
    });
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

  async menuAdmin() {
    guard('menu.toggle_availability');
    await wait();
    return read((db) => structuredClone(db.menu));
  },

  async saveMenuItem(categoryId, draft) {
    const s = guard('menu.manage');
    const errors = validateMenuItem(draft);
    if (errors.length) throw new PayError('INVALID_INPUT', { errors });
    return tx((db) => {
      const cat = db.menu.categories.find((c) => c.id === categoryId);
      if (!cat) throw new PayError('NOT_FOUND');
      const all = db.menu.categories.flatMap((c) => c.items);
      const upsellIds = (draft.upsellIds ?? []).filter((u) => all.some((i) => i.id === u));
      const existing = draft.id ? all.find((i) => i.id === draft.id) : undefined;
      if (draft.id && !existing) throw new PayError('NOT_FOUND');
      const id = existing?.id ?? `i-${++db.seq}`;
      // keep modifier ids stable by position so open carts and recipes still match
      const groups = draft.groups.map((g, gi) => {
        const old = existing?.groups[gi];
        return {
          id: old?.id ?? `g-${id}-${++db.seq}`, name: { en: g.name.en.trim(), ar: g.name.ar?.trim() || undefined }, min: g.min, max: g.max,
          modifiers: g.modifiers.map((m, mi) => ({
            id: old?.modifiers[mi]?.id ?? `m-${id}-${++db.seq}`, name: { en: m.name.en.trim(), ar: m.name.ar?.trim() || undefined },
            priceDeltaMinor: m.priceDeltaMinor, available: old?.modifiers[mi]?.available ?? true,
          })),
        };
      });
      const item = {
        id, name: { en: draft.name.en.trim(), ar: draft.name.ar?.trim() || undefined },
        description: { en: draft.description?.en.trim() ?? '', ar: draft.description?.ar?.trim() || undefined },
        priceMinor: draft.priceMinor, allergens: existing?.allergens ?? [], tags: existing?.tags ?? [], available: existing?.available ?? true,
        groups, photoUrl: draft.photoUrl || null, schedule: draft.schedule?.length ? draft.schedule : null, upsellIds,
      };
      if (existing) {
        const from = db.menu.categories.find((c) => c.items.includes(existing))!;
        const idx = from.items.indexOf(existing);
        if (from === cat) from.items[idx] = item;
        else { from.items.splice(idx, 1); cat.items.push(item); }
      } else cat.items.push(item);
      db.menu.version += 1;
      audit(db, s.name, existing ? 'menu_item.update' : 'menu_item.create', 'menu', `${item.name.en} ${aed(item.priceMinor)}${item.schedule ? ', scheduled' : ''}`);
      return { id };
    });
  },

  async deleteMenuItem(itemId) {
    const s = guard('menu.manage');
    await tx((db) => {
      const cat = db.menu.categories.find((c) => c.items.some((i) => i.id === itemId));
      if (!cat) throw new PayError('NOT_FOUND');
      const item = cat.items.find((i) => i.id === itemId)!;
      cat.items = cat.items.filter((i) => i.id !== itemId);
      for (const c of db.menu.categories) for (const i of c.items) if (i.upsellIds) i.upsellIds = i.upsellIds.filter((u) => u !== itemId);
      delete db.stock.recipes[itemId];
      db.menu.version += 1;
      audit(db, s.name, 'menu_item.delete', 'menu', item.name.en);
    });
  },

  async saveCategory(c) {
    const s = guard('menu.manage');
    const name = c.name.en.trim();
    if (name.length < 2 || name.length > 60) throw new PayError('INVALID_INPUT', { errors: ['NAME'] });
    if (!validateSchedule(c.schedule)) throw new PayError('INVALID_INPUT', { errors: ['SCHEDULE'] });
    return tx((db) => {
      const schedule = c.schedule?.length ? c.schedule : null;
      if (c.id) {
        const cat = db.menu.categories.find((x) => x.id === c.id);
        if (!cat) throw new PayError('NOT_FOUND');
        cat.name = { en: name, ar: c.name.ar?.trim() || undefined };
        cat.schedule = schedule;
        db.menu.version += 1;
        audit(db, s.name, 'menu_category.update', 'menu', `${name}${schedule ? ', scheduled' : ''}`);
        return { id: cat.id };
      }
      const id = `c-${++db.seq}`;
      db.menu.categories.push({ id, name: { en: name, ar: c.name.ar?.trim() || undefined }, items: [], schedule });
      db.menu.version += 1;
      audit(db, s.name, 'menu_category.create', 'menu', name);
      return { id };
    });
  },

  async deleteCategory(categoryId) {
    const s = guard('menu.manage');
    await tx((db) => {
      const cat = db.menu.categories.find((c) => c.id === categoryId);
      if (!cat) throw new PayError('NOT_FOUND');
      if (cat.items.length) throw new PayError('INVALID_INPUT', { errors: ['CATEGORY_NOT_EMPTY'] });
      db.menu.categories = db.menu.categories.filter((c) => c.id !== categoryId);
      db.menu.version += 1;
      audit(db, s.name, 'menu_category.delete', 'menu', cat.name.en);
    });
  },

  async moveMenuEntry(kind, id, dir) {
    guard('menu.manage');
    await tx((db) => {
      const list: { id: string }[] | undefined = kind === 'category' ? db.menu.categories : db.menu.categories.find((c) => c.items.some((i) => i.id === id))?.items;
      if (!list) throw new PayError('NOT_FOUND');
      const i = list.findIndex((x) => x.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j]!, list[i]!];
      db.menu.version += 1;
    });
  },

  async saveBranding(b) {
    const s = guard('settings.manage');
    if (b) {
      const errors: string[] = [];
      if (!validAccent(b.accent)) errors.push('ACCENT_CONTRAST');
      for (const [k, u] of [['COVER_URL', b.coverUrl], ['LOGO_URL', b.logoUrl]] as const) if (u && !/^https:\/\/[^\s"'<>]+$/.test(u)) errors.push(k);
      if ((b.tagline?.en ?? '').length > 80 || (b.tagline?.ar ?? '').length > 80) errors.push('TAGLINE');
      if (errors.length) throw new PayError('INVALID_INPUT', { errors });
    }
    await tx((db) => {
      db.venue.branding = b ? { accent: b.accent.toLowerCase(), tagline: b.tagline?.en.trim() ? { en: b.tagline.en.trim(), ar: b.tagline.ar?.trim() || undefined } : null, coverUrl: b.coverUrl || null, logoUrl: b.logoUrl || null } : null;
      audit(db, s.name, 'venue.branding', 'venue', b ? `accent ${b.accent}` : 'reset to default');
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
