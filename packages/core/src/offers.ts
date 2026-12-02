import { mulBp, type Minor } from './money';

export interface OfferWindow { days: number[]; from: string; to: string }

/** Is an offer valid at `at`, in Dubai time? (days: 0 = Sunday) */
export function offerValidNow(o: { schedule: OfferWindow | null; validTo: string | null }, at: Date = new Date()): boolean {
  if (o.validTo && Date.parse(o.validTo) < at.getTime()) return false;
  if (!o.schedule) return true;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(at);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')?.value ?? '');
  const hm = `${parts.find((p) => p.type === 'hour')?.value ?? '00'}:${parts.find((p) => p.type === 'minute')?.value ?? '00'}`;
  return o.schedule.days.includes(wd) && hm >= o.schedule.from && hm < o.schedule.to;
}

/** Venue-funded member discount on a share: % of share, capped per offer, never below AED 1 payable. */
export function memberDiscountMinor(shareMinor: Minor, pctBp: number, maxDiscountMinor: Minor | null): Minor {
  return Math.max(0, Math.min(mulBp(shareMinor, pctBp), maxDiscountMinor ?? Number.MAX_SAFE_INTEGER, shareMinor - 100));
}
