import { mulBp, type Minor } from './money';

export interface OfferWindow { days: number[]; from: string; to: string }

/** Day of week (0 = Sunday) and "HH:MM" at `at` in a venue's time zone. */
export function venueClock(at: Date = new Date(), timeZone = 'Asia/Dubai'): { day: number; hm: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(at);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')?.value ?? '');
  const h = parts.find((p) => p.type === 'hour')?.value ?? '00';
  return { day, hm: `${h === '24' ? '00' : h}:${parts.find((p) => p.type === 'minute')?.value ?? '00'}` };
}

/**
 * Is `at` inside the window? `from` > `to` means it runs past midnight (22:00–02:00): the early-morning
 * part belongs to the day the window started.
 */
export function windowOpen(w: OfferWindow, at: Date = new Date(), timeZone = 'Asia/Dubai'): boolean {
  const { day, hm } = venueClock(at, timeZone);
  if (w.from <= w.to) return w.days.includes(day) && hm >= w.from && hm < w.to;
  return (w.days.includes(day) && hm >= w.from) || (w.days.includes((day + 6) % 7) && hm < w.to);
}

/** Is an offer valid at `at`, in Dubai time? (days: 0 = Sunday) */
export function offerValidNow(o: { schedule: OfferWindow | null; validTo: string | null }, at: Date = new Date()): boolean {
  if (o.validTo && Date.parse(o.validTo) < at.getTime()) return false;
  if (!o.schedule) return true;
  return windowOpen(o.schedule, at);
}

/** Venue-funded member discount on a share: % of share, capped per offer, never below AED 1 payable. */
export function memberDiscountMinor(shareMinor: Minor, pctBp: number, maxDiscountMinor: Minor | null): Minor {
  return Math.max(0, Math.min(mulBp(shareMinor, pctBp), maxDiscountMinor ?? Number.MAX_SAFE_INTEGER, shareMinor - 100));
}
