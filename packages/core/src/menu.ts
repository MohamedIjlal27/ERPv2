import type { Minor } from './money';

/** Structural menu types (the api package's Menu types satisfy these). */
export interface PricedModifier { id: string; priceDeltaMinor: Minor; available: boolean }
export interface PricedGroup { id: string; min: number; max: number; modifiers: PricedModifier[] }
export interface PricedItem { id: string; priceMinor: Minor; available: boolean; groups: PricedGroup[] }

export type CartLineError =
  | { code: 'ITEM_UNAVAILABLE' }
  | { code: 'MODIFIER_UNAVAILABLE'; modifierId: string }
  | { code: 'UNKNOWN_MODIFIER'; modifierId: string }
  | { code: 'GROUP_MIN'; groupId: string; min: number }
  | { code: 'GROUP_MAX'; groupId: string; max: number }
  | { code: 'BAD_QTY' };

export const MAX_QTY_PER_LINE = 20;

/**
 * Prices one cart line from the LIVE menu and validates its modifiers. Used by the guest UI
 * for instant feedback and again by the server (order-place) so client prices are never trusted.
 */
export function priceLine(item: PricedItem, modifierIds: readonly string[], qty: number):
  { ok: true; unitMinor: Minor; totalMinor: Minor } | { ok: false; errors: CartLineError[] } {
  const errors: CartLineError[] = [];
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) errors.push({ code: 'BAD_QTY' });
  if (!item.available) errors.push({ code: 'ITEM_UNAVAILABLE' });
  const all = new Map(item.groups.flatMap((g) => g.modifiers.map((m) => [m.id, m] as const)));
  for (const id of new Set(modifierIds)) {
    const m = all.get(id);
    if (!m) errors.push({ code: 'UNKNOWN_MODIFIER', modifierId: id });
    else if (!m.available) errors.push({ code: 'MODIFIER_UNAVAILABLE', modifierId: id });
  }
  for (const g of item.groups) {
    const picked = g.modifiers.filter((m) => modifierIds.includes(m.id)).length;
    if (picked < g.min) errors.push({ code: 'GROUP_MIN', groupId: g.id, min: g.min });
    if (picked > g.max) errors.push({ code: 'GROUP_MAX', groupId: g.id, max: g.max });
  }
  if (errors.length) return { ok: false, errors };
  const unitMinor = item.priceMinor + [...new Set(modifierIds)].reduce((s, id) => s + (all.get(id)?.priceDeltaMinor ?? 0), 0);
  return { ok: true, unitMinor, totalMinor: unitMinor * qty };
}

export type OrderStatus = 'placed' | 'accepted' | 'preparing' | 'served' | 'rejected' | 'cancelled';

export const ORDER_NEXT: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  placed: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'served', 'rejected'],
  preparing: ['served'],
  served: [],
  rejected: [],
  cancelled: [],
};

export function canMoveOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_NEXT[from].includes(to);
}
