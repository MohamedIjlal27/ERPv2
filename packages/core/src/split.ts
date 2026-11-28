import { roundHalfEven, sum, type Minor } from './money';
import type { Bill, BillItem } from './bill';

export type SplitMode = 'full' | 'equal' | 'items' | 'custom';

export type SplitError =
  | { code: 'NOTHING_TO_PAY' }
  | { code: 'EXCEEDS_REMAINING'; maxMinor: Minor }
  | { code: 'BELOW_MINIMUM'; minMinor: Minor }
  | { code: 'INVALID_SHARES' }
  | { code: 'ITEM_UNAVAILABLE'; itemId: string }
  | { code: 'NO_ITEMS' };

export type SplitResult = { ok: true; shareMinor: Minor } | { ok: false; error: SplitError };

const ok = (shareMinor: Minor): SplitResult => ({ ok: true, shareMinor });
const fail = (error: SplitError): SplitResult => ({ ok: false, error });

/**
 * Equal split. "people" = how many are splitting the whole bill, "shares" = how many
 * of those this payer covers. Per-person = floor(total / people). Flooring loses at most
 * people-1 fils; whoever would leave fewer than `people` fils behind pays them too, so
 * the bill always closes exactly.
 */
export function equalShare(totalMinor: Minor, remaining: Minor, people: number, shares: number): SplitResult {
  if (!Number.isInteger(people) || !Number.isInteger(shares) || people < 1 || shares < 1 || shares > people)
    return fail({ code: 'INVALID_SHARES' });
  if (remaining <= 0) return fail({ code: 'NOTHING_TO_PAY' });
  const perPerson = Math.floor(totalMinor / people);
  let share = Math.min(perPerson * shares, remaining);
  const leftover = remaining - share;
  if (leftover > 0 && leftover < people) share = remaining;
  return ok(share);
}

export interface ItemClaim {
  itemId: string;
  qty: number; // may be fractional (one dish shared by three: 1/3)
}

export interface ItemSplitLine extends ItemClaim {
  amountMinor: Minor;
}

/**
 * Pay for specific items. Each claimed item contributes lineTotal × qty/itemQty, and the
 * payer also carries the same proportion of charges and discount, so splitting every
 * item across guests adds up to the bill total (to within a few fils, closed by the last payer).
 */
export function itemsShare(
  bill: Pick<Bill, 'items' | 'subtotalMinor' | 'chargesMinor' | 'discountMinor' | 'totalMinor'>,
  remaining: Minor,
  claims: readonly ItemClaim[],
): { result: SplitResult; lines: ItemSplitLine[] } {
  if (claims.length === 0) return { result: fail({ code: 'NO_ITEMS' }), lines: [] };
  if (remaining <= 0) return { result: fail({ code: 'NOTHING_TO_PAY' }), lines: [] };
  const lines: ItemSplitLine[] = [];
  for (const c of claims) {
    const item: BillItem | undefined = bill.items.find((i) => i.id === c.itemId);
    if (!item || item.voided || c.qty <= 0 || item.claimedQty + c.qty > item.qty + 1e-9)
      return { result: fail({ code: 'ITEM_UNAVAILABLE', itemId: c.itemId }), lines: [] };
    lines.push({ ...c, amountMinor: roundHalfEven((item.lineTotalMinor * c.qty) / item.qty) });
  }
  const itemsPart = sum(lines.map((l) => l.amountMinor));
  const extras = bill.totalMinor - (bill.subtotalMinor - bill.discountMinor); // charges + exclusive VAT - nothing for inclusive
  const proRata = bill.subtotalMinor > 0 ? roundHalfEven((itemsPart * extras) / bill.subtotalMinor) : 0;
  const discountPart = bill.subtotalMinor > 0 ? roundHalfEven((itemsPart * bill.discountMinor) / bill.subtotalMinor) : 0;
  let share = itemsPart + proRata - discountPart;
  // Everything left is now claimed -> close the bill exactly.
  const allClaimedAfter = bill.items
    .filter((i) => !i.voided)
    .every((i) => i.claimedQty + sum(claims.filter((c) => c.itemId === i.id).map((c) => c.qty)) >= i.qty - 1e-9);
  if (allClaimedAfter || share > remaining) share = remaining;
  return { result: ok(share), lines };
}

export function customShare(amountMinor: Minor, remaining: Minor, minPaymentMinor: Minor): SplitResult {
  if (remaining <= 0) return fail({ code: 'NOTHING_TO_PAY' });
  if (amountMinor > remaining) return fail({ code: 'EXCEEDS_REMAINING', maxMinor: remaining });
  const min = Math.min(minPaymentMinor, remaining);
  if (amountMinor < min) return fail({ code: 'BELOW_MINIMUM', minMinor: min });
  return ok(amountMinor);
}

export function fullShare(remaining: Minor): SplitResult {
  return remaining > 0 ? ok(remaining) : fail({ code: 'NOTHING_TO_PAY' });
}
