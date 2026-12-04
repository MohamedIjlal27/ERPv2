import { can, canMoveOrder, nextPickupNumber, PayError, priceLine, type BillItem } from '@app/core';
import type { GuestOrder, OrderRow, OrdersApi } from '../types';
import { fakeDashboard } from './dashboard';
import { applyItems, audit, consumeStock, findMenuItem, newBill, notify_, read, tx, type FakeDb, type OrderDb } from './store';

const dubaiDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
const wait = (ms = 150 + Math.random() * 150) => new Promise((r) => setTimeout(r, ms));

function toGuest(db: FakeDb, o: OrderDb): GuestOrder {
  return {
    id: o.id, status: o.status, payMode: o.payMode, totalMinor: o.totalMinor, lines: o.lines, billLineIds: o.billLineIds,
    tableLabel: db.tables.find((t) => t.id === o.tableId)?.label ?? '', pickupNumber: o.pickupNumber ?? null, createdAt: o.createdAt, refundNeeded: o.refundNeeded,
  };
}

export const fakeOrders: OrdersApi = {
  async placeOrder(tableId, lines, payMode, idempotencyKey) {
    await wait();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new PayError('OFFLINE');
    return tx((db) => {
      const prior = db.idem[`order:${idempotencyKey}`];
      if (prior && db.orders[prior]) return toGuest(db, db.orders[prior]);
      const table = db.tables.find((t) => t.id === tableId);
      if (!table) throw new PayError('NOT_FOUND');
      if (!lines.length) throw new PayError('BELOW_MINIMUM');
      const priced = lines.map((l) => {
        const item = findMenuItem(db, l.menuItemId);
        if (!item) throw new PayError('ITEM_UNAVAILABLE', { menuItemId: l.menuItemId });
        const r = priceLine(item, l.modifierIds, l.qty);
        if (!r.ok) throw new PayError('ITEM_UNAVAILABLE', { menuItemId: l.menuItemId, errors: r.errors });
        const mods = item.groups.flatMap((g) => g.modifiers).filter((m) => l.modifierIds.includes(m.id));
        return { item, line: l, unitMinor: r.unitMinor, mods };
      });
      const orderId = `ord-${++db.seq}`;
      const billItems: BillItem[] = priced.map((p, i) => ({
        id: `${orderId}-${i}`, name: p.item.name.en, nameAr: p.item.name.ar ?? null, qty: p.line.qty, unitPriceMinor: p.unitMinor,
        lineTotalMinor: p.unitMinor * p.line.qty, modifiers: p.mods.map((m) => ({ name: m.name.en, priceDeltaMinor: m.priceDeltaMinor })),
        voided: false, claimedQty: 0,
      }));
      const billId = db.openBillByTable[tableId];
      const bill = billId && db.bills[billId] ? db.bills[billId] : newBill(db, tableId, []);
      applyItems(db, bill, [...bill.items, ...billItems]); // POS push in the real adapter; bumps bill version
      const o: OrderDb = {
        id: orderId, tableId, billId: bill.id, status: 'placed', payMode,
        totalMinor: billItems.reduce((s, b) => s + b.lineTotalMinor, 0),
        lines: priced.map((p) => ({ menuItemId: p.item.id, name: p.item.name, qty: p.line.qty, unitPriceMinor: p.unitMinor, modifiers: p.mods.map((m) => m.name), note: p.line.note?.trim() || null })),
        billLineIds: billItems.map((b) => b.id), createdAt: new Date().toISOString(), refundNeeded: false,
        pickupNumber: table.kind === 'counter' ? nextPickupNumber(Object.values(db.orders).filter((x) => x.pickupNumber && dubaiDay(x.createdAt) === dubaiDay(new Date().toISOString())).map((x) => x.pickupNumber!)) : null,
      };
      db.orders[orderId] = o;
      db.idem[`order:${idempotencyKey}`] = orderId;
      notify_(db, { type: 'order', staffId: table.staffId, title: table.kind === 'counter' ? `New order #${o.pickupNumber} · ${table.label}` : `New order · table ${table.label}`, body: o.lines.map((l) => `${l.qty}× ${l.name.en}`).join(', ') + (payMode === 'now' ? ' · paying now' : '') });
      return toGuest(db, o);
    });
  },

  async getOrder(orderId) {
    await wait(80);
    return read((db) => {
      const o = db.orders[orderId];
      if (!o) throw new PayError('NOT_FOUND');
      return toGuest(db, o);
    });
  },

  async listOrders({ scope }) {
    const s = fakeDashboard.session();
    if (!s || !can(s.role, 'payments.view')) throw new PayError('FORBIDDEN');
    await wait();
    return read((db) =>
      Object.values(db.orders)
        .filter((o) => scope === 'all' || ['placed', 'accepted', 'preparing', 'ready'].includes(o.status))
        .filter((o) => s.role !== 'waiter' || db.tables.find((t) => t.id === o.tableId)?.staffId === s.staffId)
        .map((o): OrderRow => {
          const bill = db.bills[o.billId];
          const paid = bill ? bill.items.filter((i) => o.billLineIds.includes(i.id)).reduce((x, i) => x + Math.round((i.lineTotalMinor * i.claimedQty) / i.qty), 0) : 0;
          return { ...toGuest(db, o), tableId: o.tableId, staffName: db.staff.find((st) => st.id === db.tables.find((t) => t.id === o.tableId)?.staffId)?.name ?? null, paidMinor: paid };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  },

  async setOrderStatus(orderId, status) {
    const s = fakeDashboard.session();
    if (!s || !can(s.role, 'menu.toggle_availability')) throw new PayError('FORBIDDEN');
    await tx((db) => {
      const o = db.orders[orderId];
      if (!o) throw new PayError('NOT_FOUND');
      if (!canMoveOrder(o.status, status)) throw new PayError('BILL_NOT_PAYABLE', { from: o.status, to: status });
      o.status = status;
      if (status === 'accepted') for (const l of o.lines) if (l.menuItemId) consumeStock(db, l.menuItemId, l.qty, s.name, `order ${o.id}`);
      if (status === 'rejected' || status === 'cancelled') {
        const bill = db.bills[o.billId];
        if (bill) {
          // void lines nobody has paid for; paid lines stay and need a refund
          const paidLines = bill.items.filter((i) => o.billLineIds.includes(i.id) && i.claimedQty > 0);
          o.refundNeeded = paidLines.length > 0;
          applyItems(db, bill, bill.items.map((i) => (o.billLineIds.includes(i.id) && i.claimedQty === 0 ? { ...i, voided: true } : i)));
        }
      }
      audit(db, s.name, `order.${status}`, 'order', `${o.id} table ${db.tables.find((t) => t.id === o.tableId)?.label ?? ''}`);
    });
  },
};
