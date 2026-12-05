/** Generic date helpers for UAE business apps. Dubai is UTC+4 with no daylight saving; store UTC, show Asia/Dubai. */
export const DUBAI_TZ = 'Asia/Dubai';
export type Ymd = string; // 'YYYY-MM-DD', a calendar day with no time zone (close dates, due dates, leave dates)

const pad = (n: number) => String(n).padStart(2, '0');

export function isValidYmd(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!;
}
const toUtc = (s: Ymd) => { if (!isValidYmd(s)) throw new Error('INVALID_DATE'); const [y, m, d] = s.split('-').map(Number); return Date.UTC(y!, m! - 1, d!); };
const fromUtc = (ms: number): Ymd => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };

/** The calendar day it is in Dubai at this instant. */
export function dubaiDate(at: Date | number | string = new Date()): Ymd {
  return new Date(at).toLocaleDateString('en-CA', { timeZone: DUBAI_TZ });
}
/** UTC instant at which a Dubai calendar day starts (00:00 Dubai = 20:00 UTC the day before). */
export const startOfDubaiDay = (ymd: Ymd): Date => new Date(toUtc(ymd) - 4 * 3_600_000);
export const addDays = (ymd: Ymd, n: number): Ymd => fromUtc(toUtc(ymd) + n * 86_400_000);
export const daysBetween = (from: Ymd, to: Ymd): number => Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
export const weekday = (ymd: Ymd): number => new Date(toUtc(ymd)).getUTCDay(); // 0 = Sunday

export function addMonths(ymd: Ymd, n: number): Ymd {
  const [y, m, d] = ymd.split('-').map(Number);
  const total = y! * 12 + (m! - 1) + n;
  const ny = Math.floor(total / 12); const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${pad(nm + 1)}-${pad(Math.min(d!, last))}`;
}
export const monthOf = (ymd: Ymd): string => ymd.slice(0, 7);
export function quarterOf(ymd: Ymd): string { const [y, m] = ymd.split('-').map(Number); return `${y}-Q${Math.floor((m! - 1) / 3) + 1}`; }
export function periodRange(period: string): { from: Ymd; to: Ymd } {
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  if (q) { const from = `${q[1]}-${pad((+q[2]! - 1) * 3 + 1)}-01`; return { from, to: addDays(addMonths(from, 3), -1) }; }
  if (/^\d{4}-\d{2}$/.test(period)) { const from = `${period}-01`; return { from, to: addDays(addMonths(from, 1), -1) }; }
  throw new Error('INVALID_PERIOD');
}
/** Accept Arabic-Indic and Persian digits and convert to Western digits. */
export const westernDigits = (s: string): string => s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
export function formatDateTime(at: Date | string, locale: 'en' | 'ar'): string {
  return new Intl.DateTimeFormat(`${locale}-AE`, { dateStyle: 'medium', timeStyle: 'short', timeZone: DUBAI_TZ, numberingSystem: 'latn' }).format(new Date(at));
}
