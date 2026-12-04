import type { Minor } from './money';
import { venueClock, windowOpen, type OfferWindow } from './offers';

/** Structural menu types (the api package's Menu types satisfy these). */
export interface PricedModifier { id: string; priceDeltaMinor: Minor; available: boolean }
export interface PricedGroup { id: string; min: number; max: number; modifiers: PricedModifier[] }
export interface PricedItem { id: string; priceMinor: Minor; available: boolean; groups: PricedGroup[]; schedule?: import('./offers').OfferWindow[] | null }

export type CartLineError =
  | { code: 'ITEM_UNAVAILABLE' }
  | { code: 'OFF_SCHEDULE' }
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
export function priceLine(item: PricedItem, modifierIds: readonly string[], qty: number, at: Date = new Date()):
  { ok: true; unitMinor: Minor; totalMinor: Minor } | { ok: false; errors: CartLineError[] } {
  const errors: CartLineError[] = [];
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) errors.push({ code: 'BAD_QTY' });
  if (!item.available) errors.push({ code: 'ITEM_UNAVAILABLE' });
  else if (!scheduleOpen(item.schedule, at)) errors.push({ code: 'OFF_SCHEDULE' });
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

export type OrderStatus = 'placed' | 'accepted' | 'preparing' | 'ready' | 'served' | 'rejected' | 'cancelled';

export const ORDER_NEXT: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  placed: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'ready', 'served', 'rejected'],
  preparing: ['ready', 'served'],
  /** counter orders: waiting at the pass for the guest to collect */
  ready: ['served'],
  served: [],
  rejected: [],
  cancelled: [],
};

export function canMoveOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_NEXT[from].includes(to);
}

// ---------------------------------------------------------------- schedules, editing, branding

/** When an item or category can be ordered (any window matches). null or [] = always. */
export type MenuSchedule = OfferWindow[] | null;

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function scheduleOpen(s: MenuSchedule | undefined, at: Date = new Date(), timeZone = 'Asia/Dubai'): boolean {
  if (!s || !s.length) return true;
  return s.some((w) => windowOpen(w, at, timeZone));
}

/** An item's schedule wins over its category's. */
export const effectiveSchedule = (item: { schedule?: MenuSchedule }, category?: { schedule?: MenuSchedule }): MenuSchedule =>
  item.schedule?.length ? item.schedule : category?.schedule?.length ? category.schedule : null;

/** Can a guest or the register order this item right now? (not sold out, inside its time window) */
export function orderableNow(item: { available: boolean; schedule?: MenuSchedule }, at: Date = new Date(), timeZone = 'Asia/Dubai'): boolean {
  return item.available && scheduleOpen(item.schedule, at, timeZone);
}

/** Next time the schedule opens within 7 days, as { day, from } in venue time, for "Available from …". */
export function nextOpening(s: MenuSchedule | undefined, at: Date = new Date(), timeZone = 'Asia/Dubai'): { day: number; from: string; today: boolean } | null {
  if (!s || !s.length) return null;
  const now = venueClock(at, timeZone);
  if (scheduleOpen(s, at, timeZone)) return { day: now.day, from: now.hm, today: true };
  for (let d = 0; d <= 7; d++) {
    const day = (now.day + d) % 7;
    const starts = s.filter((w) => w.days.includes(day)).map((w) => w.from).filter((f) => d > 0 || f > now.hm).sort();
    if (starts.length) return { day, from: starts[0]!, today: d === 0 };
  }
  return null;
}

export type MenuEditError =
  | 'NAME' | 'NAME_TOO_LONG' | 'PRICE' | 'DESCRIPTION_TOO_LONG' | 'PHOTO_URL' | 'SCHEDULE'
  | 'GROUP_NAME' | 'GROUP_RANGE' | 'GROUP_EMPTY' | 'MODIFIER_NAME' | 'MODIFIER_PRICE' | 'TOO_MANY_UPSELLS' | 'UPSELL_SELF';

export interface MenuItemDraft {
  id?: string;
  name: { en: string; ar?: string };
  description?: { en: string; ar?: string };
  priceMinor: Minor;
  photoUrl?: string | null;
  schedule?: MenuSchedule;
  upsellIds?: string[];
  groups: { name: { en: string; ar?: string }; min: number; max: number; modifiers: { name: { en: string; ar?: string }; priceDeltaMinor: Minor }[] }[];
}

export function validateSchedule(s: MenuSchedule | undefined): boolean {
  if (!s) return true;
  if (s.length > 7) return false;
  return s.every((w) => w.days.length > 0 && w.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) && HM.test(w.from) && HM.test(w.to) && w.from !== w.to);
}

/** Shared by the dashboard form and the server: the server never trusts the form. */
export function validateMenuItem(d: MenuItemDraft): MenuEditError[] {
  const e = new Set<MenuEditError>();
  const name = d.name.en.trim();
  if (name.length < 2) e.add('NAME');
  if (name.length > 80 || (d.name.ar ?? '').length > 80) e.add('NAME_TOO_LONG');
  if (!Number.isInteger(d.priceMinor) || d.priceMinor < 0 || d.priceMinor > 100_000_000) e.add('PRICE');
  if ((d.description?.en ?? '').length > 300 || (d.description?.ar ?? '').length > 300) e.add('DESCRIPTION_TOO_LONG');
  if (d.photoUrl && !/^https:\/\/[^\s"'<>]+$/.test(d.photoUrl)) e.add('PHOTO_URL');
  if (!validateSchedule(d.schedule)) e.add('SCHEDULE');
  if ((d.upsellIds ?? []).length > 3) e.add('TOO_MANY_UPSELLS');
  if (d.id && (d.upsellIds ?? []).includes(d.id)) e.add('UPSELL_SELF');
  for (const g of d.groups) {
    if (g.name.en.trim().length < 1) e.add('GROUP_NAME');
    if (!g.modifiers.length) e.add('GROUP_EMPTY');
    if (!Number.isInteger(g.min) || !Number.isInteger(g.max) || g.min < 0 || g.max < 1 || g.min > g.max || g.max > g.modifiers.length) e.add('GROUP_RANGE');
    for (const m of g.modifiers) {
      if (m.name.en.trim().length < 1) e.add('MODIFIER_NAME');
      if (!Number.isInteger(m.priceDeltaMinor) || m.priceDeltaMinor < 0 || m.priceDeltaMinor > 10_000_000) e.add('MODIFIER_PRICE');
    }
  }
  return [...e];
}

/** Upsell suggestions for a cart: what the cart's items suggest, orderable now, not already in it. Max 3. */
export function upsellsFor<T extends { id: string; available: boolean; schedule?: MenuSchedule; upsellIds?: string[] }>(cartItemIds: readonly string[], items: readonly T[], at: Date = new Date()): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: T[] = [];
  for (const id of cartItemIds) for (const u of byId.get(id)?.upsellIds ?? []) {
    const it = byId.get(u);
    if (it && !cartItemIds.includes(u) && !out.includes(it) && orderableNow(it, at)) out.push(it);
  }
  return out.slice(0, 3);
}

/** WCAG relative-luminance contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = hex.replace('#', '');
    const [r, g, bl] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/** A venue accent must carry white button text at WCAG AA (4.5:1). */
export function validAccent(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex) && contrastRatio(hex, '#ffffff') >= 4.5;
}

// ---------------------------------------------------------------- dietary filter
export interface DietFilter {
  /** must carry every one of these tags (vegan, vegetarian, ...) */
  tags: readonly string[];
  /** must contain none of these allergens */
  avoid: readonly string[];
}
export const DIET_TAGS = ['vegan', 'vegetarian'] as const;
export const DIET_ALLERGENS = ['gluten', 'milk', 'eggs', 'nuts', 'sesame', 'fish'] as const;

/**
 * "Vegan" also satisfies "vegetarian". This only reflects what the venue entered: it is a convenience,
 * never a safety promise, and the menu keeps saying "tell staff about allergies".
 */
export function matchesDiet(item: { tags: readonly string[]; allergens: readonly string[] }, f: DietFilter): boolean {
  const has = (t: string) => item.tags.includes(t) || (t === 'vegetarian' && item.tags.includes('vegan'));
  return f.tags.every(has) && !f.avoid.some((a) => item.allergens.includes(a));
}

/** The steps a guest sees: pickup orders end at "ready", table orders at "served". */
export const orderSteps = (pickup: boolean): readonly OrderStatus[] => (pickup ? ['placed', 'accepted', 'preparing', 'ready'] : ['placed', 'accepted', 'preparing', 'served']);

/** Next pickup number for a counter: 1, 2, 3 ... restarting each business day (venue time). */
export function nextPickupNumber(todaysNumbers: readonly number[]): number {
  return todaysNumbers.reduce((m, n) => Math.max(m, n), 0) + 1;
}
