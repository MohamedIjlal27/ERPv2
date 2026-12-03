import { activeCurrency, CURRENCIES, currencyInfo, minorPerMajor } from './currency';
import { mulBp, type Minor } from './money';
import type { StaffRole } from './permissions';

/**
 * Halabill POS rules (pure; shared by the register, the fake backend and the server).
 * A POS ticket IS the table's bill: lines added here are bill items guests can pay by QR.
 */

export type Station = 'kitchen' | 'bar' | 'none';
export type LineState = 'new' | 'held' | 'sent' | 'void';
export type TicketKind = 'dine_in' | 'takeaway' | 'quick';

export interface LineDiscount {
  kind: 'pct' | 'amount' | 'comp';
  /** basis points for pct, fils for amount, ignored for comp */
  value: number;
  reason: string;
}

export interface PosLineCalc {
  unitMinor: Minor;
  qty: number;
  discount: LineDiscount | null;
  state: LineState;
}

/** Discount on one line, never more than the line. */
export function lineDiscountMinor(l: Pick<PosLineCalc, 'unitMinor' | 'qty' | 'discount'>): Minor {
  const gross = l.unitMinor * l.qty;
  if (!l.discount) return 0;
  if (l.discount.kind === 'comp') return gross;
  if (l.discount.kind === 'pct') return Math.min(gross, mulBp(gross, Math.max(0, Math.min(10_000, l.discount.value))));
  return Math.min(gross, Math.max(0, Math.round(l.discount.value)));
}

export function lineNetMinor(l: PosLineCalc): Minor {
  if (l.state === 'void') return 0;
  return l.unitMinor * l.qty - lineDiscountMinor(l);
}

/** Order-level discount on the net of all lines. */
export function orderDiscountMinor(netMinor: Minor, d: Omit<LineDiscount, 'reason'> | null): Minor {
  if (!d) return 0;
  if (d.kind === 'comp') return netMinor;
  if (d.kind === 'pct') return Math.min(netMinor, mulBp(netMinor, Math.max(0, Math.min(10_000, d.value))));
  return Math.min(netMinor, Math.max(0, Math.round(d.value)));
}

// ---------------------------------------------------------------- approvals
export type PosAction =
  | 'line.void_unsent'
  | 'line.void_sent'
  | 'discount.small'      // up to 10%
  | 'discount.large'      // over 10%, fixed amounts, comps
  | 'drawer.no_sale'
  | 'cash.paid_out'
  | 'shift.close_other'
  | 'refund';

const POS_MATRIX: Record<PosAction, readonly StaffRole[]> = {
  'line.void_unsent': ['owner', 'manager', 'cashier', 'waiter'],
  'line.void_sent': ['owner', 'manager'],
  'discount.small': ['owner', 'manager', 'cashier'],
  'discount.large': ['owner', 'manager'],
  'drawer.no_sale': ['owner', 'manager'],
  'cash.paid_out': ['owner', 'manager', 'cashier'],
  'shift.close_other': ['owner', 'manager'],
  refund: ['owner', 'manager'],
};

export const SMALL_DISCOUNT_MAX_BP = 1000;

export function discountAction(d: Omit<LineDiscount, 'reason'>): PosAction {
  return d.kind === 'pct' && d.value <= SMALL_DISCOUNT_MAX_BP ? 'discount.small' : 'discount.large';
}

/** Can this role do it alone? If not, the register asks for a manager PIN. */
export function posCan(role: StaffRole | null | undefined, action: PosAction): boolean {
  return !!role && POS_MATRIX[action].includes(role);
}

/** Approval check: the actor can, or an approver with the right role was given. */
export function posAllowed(actor: StaffRole, action: PosAction, approver?: StaffRole | null): boolean {
  return posCan(actor, action) || posCan(approver, action);
}

// ---------------------------------------------------------------- kitchen routing
export interface RoutableLine { id: string; station: Station; course: number; state: LineState }

/**
 * Which lines go to which station when the server taps Send.
 * Course 1 (and any course already fired) goes now; later courses are held until "Fire course N".
 */
export function routeLines(lines: readonly RoutableLine[], firedCourses: readonly number[]): { station: Exclude<Station, 'none'>; course: number; lineIds: string[] }[] {
  const out = new Map<string, { station: Exclude<Station, 'none'>; course: number; lineIds: string[] }>();
  for (const l of lines) {
    if (l.state !== 'new' && l.state !== 'held') continue;
    if (l.station === 'none') continue;
    if (l.course > 1 && !firedCourses.includes(l.course)) continue;
    const k = `${l.station}:${l.course}`;
    const g = out.get(k) ?? { station: l.station, course: l.course, lineIds: [] };
    g.lineIds.push(l.id);
    out.set(k, g);
  }
  return [...out.values()].sort((a, b) => a.course - b.course || a.station.localeCompare(b.station));
}

/** Kitchen display urgency by ticket age. */
export function ticketUrgency(ageMs: number, targetMinutes = 12): 'ok' | 'soon' | 'late' {
  const m = ageMs / 60_000;
  if (m >= targetMinutes) return 'late';
  if (m >= targetMinutes * 0.66) return 'soon';
  return 'ok';
}

// ---------------------------------------------------------------- cash
export function changeDue(dueMinor: Minor, tenderedMinor: Minor): Minor | null {
  return tenderedMinor >= dueMinor ? tenderedMinor - dueMinor : null;
}

/** Quick-tender buttons: exact, then the next round amounts guests usually hand over (the currency's notes). */
export function quickTenders(dueMinor: Minor, currency: string = activeCurrency()): Minor[] {
  const per = minorPerMajor(currency);
  const notes = currencyInfo(currency).cash.filter((n) => n >= per).sort((a, b) => a - b);
  const out = new Set<Minor>([dueMinor]);
  for (const step of [5 * per, 10 * per, 50 * per]) out.add(Math.ceil(dueMinor / step) * step);
  for (const n of notes) if (n > dueMinor) out.add(n);
  return [...out].filter((v) => v >= dueMinor).sort((a, b) => a - b).slice(0, 5);
}

export interface CashMovement { kind: 'float' | 'sale' | 'refund' | 'paid_in' | 'paid_out'; amountMinor: Minor }

/** Cash the drawer should hold. */
export function expectedCash(moves: readonly CashMovement[]): Minor {
  return moves.reduce((s, m) => s + (m.kind === 'refund' || m.kind === 'paid_out' ? -m.amountMinor : m.amountMinor), 0);
}

/** Over (+) / short (-) after a blind count. */
export function cashVariance(moves: readonly CashMovement[], countedMinor: Minor): Minor {
  return countedMinor - expectedCash(moves);
}

/** UAE note and coin denominations for the counting sheet (fils). */
export const AED_DENOMINATIONS: readonly Minor[] = CURRENCIES.AED.cash;
/** Notes and coins for the counting sheet in the venue's currency. */
export const denominations = (currency: string = activeCurrency()): readonly Minor[] => currencyInfo(currency).cash;

export function countTotal(counts: Readonly<Record<string, number>>, currency: string = activeCurrency()): Minor {
  return denominations(currency).reduce((s, d) => s + d * Math.max(0, Math.floor(counts[String(d)] ?? 0)), 0);
}
