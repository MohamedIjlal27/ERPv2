import { useEffect, useState } from 'react';
import {
  computeTotals, isRetryable, newIdempotencyKey, Outbox, PayError, remainingMinor,
  type ChargeRule, type OutboxOp, type ReceiptDoc,
} from '@app/core';
import { pos, type Menu, type OpenTicketInput, type PosTicket, type PosTicketLine, type PrinterConfig } from '@app/api';
import { printKitchen, printReceipt } from './printing';

/**
 * Offline mode for the register. When the device has no connection (or "Work offline" is switched on to
 * try it), ring-in, Send, new tickets and cash payments go to an outbox on this device and replay in
 * order when the connection is back. Cards, guest QR, voids and discounts need the server and wait.
 */
const store = (k: string) => ({
  get: () => { try { return window.localStorage.getItem(k); } catch { return null; } },
  set: (v: string) => { try { window.localStorage.setItem(k, v); } catch { /* full or blocked */ } },
});
export const outbox = new Outbox(store('pos-outbox:v1'));
const cache = store('pos-offline-cache:v1');
const SIM_KEY = 'pos-work-offline';

type Cache = { menu?: Menu; pricing?: Awaited<ReturnType<typeof pos.pricing>>; printers?: PrinterConfig[]; tickets: Record<string, PosTicket> };
const readCache = (): Cache => { try { const c = JSON.parse(cache.get() ?? '{}') as Partial<Cache>; return { ...c, tickets: c.tickets ?? {} }; } catch { return { tickets: {} }; } };
const writeCache = (c: Cache) => cache.set(JSON.stringify(c));
export function remember(part: Partial<Omit<Cache, 'tickets'>> & { ticket?: PosTicket }) {
  const c = readCache();
  if (part.menu) c.menu = part.menu;
  if (part.pricing) c.pricing = part.pricing;
  if (part.printers) c.printers = part.printers;
  if (part.ticket) c.tickets[part.ticket.id] = part.ticket;
  writeCache(c);
}
export const cached = readCache;

// ---------------------------------------------------------------- connectivity
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
let simulated = (() => { try { return window.localStorage.getItem(SIM_KEY) === '1'; } catch { return false; } })();
export function isOffline() { return simulated || (typeof navigator !== 'undefined' && navigator.onLine === false); }
export function setWorkOffline(on: boolean) {
  simulated = on;
  try { window.localStorage.setItem(SIM_KEY, on ? '1' : '0'); } catch { /* ignore */ }
  emit();
  if (!on) void sync();
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { emit(); void sync(); });
  window.addEventListener('offline', emit);
}

export function useConnectivity() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((x) => x + 1); listeners.add(f); const t = setInterval(() => { if (!isOffline() && outbox.pending().length) void sync(); }, 15_000); return () => { listeners.delete(f); clearInterval(t); }; }, []);
  return { offline: isOffline(), simulated, pending: outbox.pending(), failed: outbox.failed(), syncing, lastSync };
}

// ---------------------------------------------------------------- queue actions
const opId = () => `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function queueOpenTicket(i: OpenTicketInput, label: string): string {
  const id = `local-${Math.random().toString(36).slice(2, 10)}`;
  outbox.enqueue({ id: opId(), kind: 'openTicket', payload: { input: i, label }, ticketId: id, idempotencyKey: newIdempotencyKey() });
  emit();
  return id;
}

export function queueAddLine(ticketId: string, input: Parameters<typeof pos.addLine>[1], snapshot: { name: string; unitMinor: number; modifiers: string[]; station: 'kitchen' | 'bar' }) {
  outbox.enqueue({ id: opId(), kind: 'addLine', payload: { input, snapshot }, ticketId, idempotencyKey: newIdempotencyKey() });
  emit();
}

/** Send while offline: kitchen tickets print here and now; the server records it on replay (no reprint). */
export async function queueSend(ticketId: string, label: string, server: string) {
  const lines = pendingLines(ticketId).filter((l) => l.state === 'new');
  const printers = readCache().printers ?? [];
  const at = new Date().toISOString();
  const byStation = (['kitchen', 'bar'] as const).map((station) => ({ station, items: lines.filter((l) => l.station === station) })).filter((g) => g.items.length);
  await printKitchen(printers, byStation.map((g, i) => ({
    id: `offline-${i}`, ticketId, label: `${label} (offline)`, station: g.station, course: 1, createdAt: at, bumpedAt: null, server,
    items: g.items.map((l) => ({ name: l.name, qty: l.qty, modifiers: l.modifiers, note: l.note, seat: l.seat })),
  })));
  outbox.enqueue({ id: opId(), kind: 'send', payload: {}, ticketId, idempotencyKey: newIdempotencyKey(), printedLocally: true });
  emit();
}

/** Cash while offline: the drawer opens and a receipt prints now (marked offline); the payment syncs later. */
export async function queueCash(ticket: PosTicket, amountMinor: number, tenderedMinor: number) {
  // without the venue's charges and VAT the offline total could be wrong: never take money on a guess
  if (!readCache().pricing) throw new PayError('FORBIDDEN', { reason: 'no_offline_pricing' });
  const key = newIdempotencyKey();
  outbox.enqueue({ id: opId(), kind: 'payCash', payload: { amountMinor, tenderedMinor }, ticketId: ticket.id, idempotencyKey: key, printedLocally: true });
  const p = readCache().pricing;
  const doc: ReceiptDoc = {
    venueName: p?.venueName ?? '', legalName: p?.legalName ?? '', trn: p?.trn ?? '', receiptNo: `OFFLINE-${key.slice(0, 6).toUpperCase()}`, at: new Date().toISOString(),
    label: ticket.label, currency: p?.currency ?? 'AED', lines: ticket.lines.filter((l) => l.state !== 'void').map((l) => ({ qty: l.qty, name: l.name, amountMinor: l.netMinor, notes: l.modifiers })),
    subtotalMinor: ticket.subtotalMinor, discountMinor: ticket.discountMinor, chargesMinor: ticket.chargesMinor, vatMinor: ticket.vatMinor, vatRateBp: p?.vatRateBp ?? 500, totalMinor: ticket.totalMinor,
    paid: [{ method: 'Cash', amountMinor, tipMinor: 0 }], changeMinor: tenderedMinor - amountMinor,
    footer: 'Taken offline. Tax invoice number follows when the register reconnects.',
  };
  await printReceipt(readCache().printers ?? [], doc, { cash: true });
  emit();
}

// ---------------------------------------------------------------- local view of a ticket
function pendingLines(ticketId: string): PosTicketLine[] {
  const ops = outbox.pending().filter((o) => o.ticketId === ticketId);
  const sentUpTo = ops.map((o) => o.kind).lastIndexOf('send');
  return ops.flatMap((o, i) => {
    if (o.kind !== 'addLine') return [];
    const { input, snapshot } = o.payload as { input: Parameters<typeof pos.addLine>[1]; snapshot: { name: string; unitMinor: number; modifiers: string[]; station: 'kitchen' | 'bar' } };
    return [{
      id: `pending-${o.id}`, menuItemId: input.menuItemId, name: snapshot.name, qty: input.qty, unitMinor: snapshot.unitMinor, modifiers: snapshot.modifiers,
      note: input.note ?? null, seat: input.seat ?? null, course: input.course ?? 1, station: snapshot.station, state: i < sentUpTo ? 'sent' as const : 'new' as const,
      discount: null, netMinor: snapshot.unitMinor * input.qty, external: false, pending: true,
    }];
  });
}

/** The ticket as this device sees it: last known server copy plus everything waiting in the outbox. */
export function localTicket(id: string): PosTicket | null {
  const c = readCache();
  const open = outbox.pending().find((o) => o.kind === 'openTicket' && o.ticketId === id);
  const base: PosTicket | null = c.tickets[id] ?? (open ? {
    id, kind: (open.payload as { input: OpenTicketInput }).input.kind, label: (open.payload as { label: string }).label, tableId: null, version: 0, guests: 1, status: 'open',
    lines: [], orderDiscount: null, subtotalMinor: 0, discountMinor: 0, chargesMinor: 0, vatMinor: 0, totalMinor: 0, paidMinor: 0, reservedMinor: 0, remainingMinor: 0,
    firedCourses: [1], openedAt: open.createdAt, openedBy: '–', payments: [], guestPayPath: null,
  } : null);
  if (!base) return null;
  const lines = [...base.lines, ...pendingLines(id)];
  const rules: ChargeRule[] = c.pricing?.charges ?? [];
  const t = computeTotals(lines.map((l) => ({ lineTotalMinor: l.netMinor, voided: l.state === 'void' })), rules, { rateBp: c.pricing?.vatRateBp ?? 500, pricesIncludeVat: c.pricing?.pricesIncludeVat ?? true }, base.discountMinor);
  const queuedCash = outbox.pending().filter((o) => o.kind === 'payCash' && o.ticketId === id).reduce((s, o) => s + (o.payload as { amountMinor: number }).amountMinor, 0);
  const paid = base.paidMinor + queuedCash;
  return { ...base, lines, ...t, paidMinor: paid, remainingMinor: remainingMinor({ totalMinor: t.totalMinor, paidMinor: paid, reservedMinor: base.reservedMinor }), status: paid >= t.totalMinor && t.totalMinor > 0 ? 'paid' : base.status };
}

/** Tickets opened offline that are still waiting to be created on the server. */
export function localTickets(): { id: string; label: string }[] {
  return outbox.pending().filter((o) => o.kind === 'openTicket').map((o) => ({ id: o.ticketId!, label: (o.payload as { label: string }).label }));
}

// ---------------------------------------------------------------- replay
let syncing = false;
let lastSync: { at: string; done: number; failed: number } | null = null;

export async function sync() {
  if (syncing || isOffline() || !outbox.pending().length) return;
  syncing = true;
  emit();
  try {
    const r = await outbox.flush(async (op: OutboxOp, ticketId) => {
      try {
        switch (op.kind) {
          case 'openTicket': return { ok: true, realTicketId: (await pos.openTicket((op.payload as { input: OpenTicketInput }).input)).id };
          case 'addLine': await pos.addLine(ticketId!, (op.payload as { input: Parameters<typeof pos.addLine>[1] }).input); return { ok: true };
          case 'send': { const s = await pos.send(ticketId!); if (!op.printedLocally) await printKitchen(await pos.printers(), s.printed); return { ok: true }; }
          case 'payCash': { const { amountMinor, tenderedMinor } = op.payload as { amountMinor: number; tenderedMinor: number }; await pos.payCash(ticketId!, amountMinor, tenderedMinor, op.idempotencyKey); return { ok: true }; }
          default: return { ok: false, retry: false, code: 'UNKNOWN_ACTION' };
        }
      } catch (e) {
        const code = e instanceof PayError ? e.code : e instanceof TypeError ? 'NETWORK' : 'INTERNAL';
        return { ok: false, retry: isRetryable(code), code };
      }
    });
    lastSync = { at: new Date().toISOString(), done: r.done, failed: r.failed };
    // tickets opened offline now have real ids: drop their temp cache entries
    const c = readCache();
    for (const temp of Object.keys(r.idMap)) delete c.tickets[temp];
    writeCache(c);
    lastIdMap = { ...lastIdMap, ...r.idMap };
  } finally {
    syncing = false;
    emit();
  }
}

/** Where a ticket opened offline ended up after sync (so an open screen can follow it). */
export let lastIdMap: Record<string, string> = {};
