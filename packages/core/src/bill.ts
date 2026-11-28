import { mulBp, roundHalfEven, sum, type Minor } from './money';

export type BillStatus = 'open' | 'part_paid' | 'paid' | 'closed' | 'void' | 'needs_attention';

export interface BillItem {
  id: string;
  name: string;
  nameAr?: string | null;
  qty: number;
  unitPriceMinor: Minor;
  lineTotalMinor: Minor;
  modifiers: { name: string; priceDeltaMinor: Minor }[];
  voided: boolean;
  claimedQty: number;
}

export interface ChargeRule {
  code: string;
  label: { en: string; ar?: string };
  rateBp: number;
  vatable: boolean;
}

export interface ChargeLine {
  code: string;
  label: { en: string; ar?: string };
  amountMinor: Minor;
}

export interface BillTotals {
  subtotalMinor: Minor;
  charges: ChargeLine[];
  chargesMinor: Minor;
  discountMinor: Minor;
  vatMinor: Minor;
  totalMinor: Minor;
}

export interface Bill extends BillTotals {
  id: string;
  venueId: string;
  tableId: string | null;
  version: number;
  status: BillStatus;
  currency: string;
  items: BillItem[];
  paidMinor: Minor;
  reservedMinor: Minor;
  openedAt: string;
}

export interface VatConfig {
  rateBp: number; // 500 = 5%
  pricesIncludeVat: boolean;
}

/** VAT contained in a VAT-inclusive amount: total × r/(1+r). */
export function vatIncluded(totalMinor: Minor, rateBp: number): Minor {
  return roundHalfEven((totalMinor * rateBp) / (10_000 + rateBp));
}

/**
 * Totals for a bill. Charges are a percentage of the item subtotal after discount.
 * Inclusive pricing (UAE consumer default): VAT is shown, not added.
 * Exclusive pricing: VAT is added on items + vatable charges.
 */
export function computeTotals(
  items: readonly Pick<BillItem, 'lineTotalMinor' | 'voided'>[],
  rules: readonly ChargeRule[],
  vat: VatConfig,
  discountMinor: Minor = 0,
): BillTotals {
  const subtotalMinor = sum(items.filter((i) => !i.voided).map((i) => i.lineTotalMinor));
  const base = Math.max(0, subtotalMinor - discountMinor);
  const charges = rules.map((r) => ({ code: r.code, label: r.label, amountMinor: mulBp(base, r.rateBp) }));
  const chargesMinor = sum(charges.map((c) => c.amountMinor));
  const vatableCharges = sum(charges.filter((_, i) => rules[i]?.vatable).map((c) => c.amountMinor));
  const vatBase = base + vatableCharges;
  if (vat.pricesIncludeVat) {
    const totalMinor = base + chargesMinor;
    return { subtotalMinor, charges, chargesMinor, discountMinor, vatMinor: vatIncluded(vatBase, vat.rateBp), totalMinor };
  }
  const vatMinor = mulBp(vatBase, vat.rateBp);
  return { subtotalMinor, charges, chargesMinor, discountMinor, vatMinor, totalMinor: base + chargesMinor + vatMinor };
}

export function remainingMinor(b: Pick<Bill, 'totalMinor' | 'paidMinor' | 'reservedMinor'>): Minor {
  return Math.max(0, b.totalMinor - b.paidMinor - b.reservedMinor);
}

/** Left to pay ignoring other guests' in-flight reservations (what the bill card shows as "left"). */
export function unpaidMinor(b: Pick<Bill, 'totalMinor' | 'paidMinor'>): Minor {
  return Math.max(0, b.totalMinor - b.paidMinor);
}

export function statusFor(totalMinor: Minor, paidMinor: Minor): BillStatus {
  if (paidMinor > totalMinor) return 'needs_attention';
  if (totalMinor > 0 && paidMinor === totalMinor) return 'paid';
  if (paidMinor > 0) return 'part_paid';
  return 'open';
}

export function isPayable(b: Pick<Bill, 'status'>): boolean {
  return b.status === 'open' || b.status === 'part_paid';
}
