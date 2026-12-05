import { westernDigits } from '@kit/dates';

/** Money is an integer number of fils (1 AED = 100 fils). Never a float. */
export type Fils = number;
export const VAT_RATE_BP = 500; // UAE standard VAT 5%

/** Round half to even ("banker's rounding"), the rule used everywhere money is split. */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return d < 0.5 ? f : f + 1;
}
export const mulBp = (fils: Fils, bp: number): Fils => roundHalfEven((fils * bp) / 10_000);
export const vatOnNet = (netFils: Fils, rateBp = VAT_RATE_BP): Fils => mulBp(netFils, rateBp);

/** "1,234.50", "١٢٣٤٫٥٠", "1234" -> fils, or null if it is not a valid amount (max 2 decimals, not negative). */
export function parseAmount(input: string): Fils | null {
  const s = westernDigits(input).replace(/[\s,٬]/g, '').replace('٫', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [major, minor = ''] = s.split('.');
  const fils = Number(major) * 100 + Number(minor.padEnd(2, '0'));
  return Number.isSafeInteger(fils) ? fils : null;
}

/** "AED 1,234.50". Western digits in both languages; the amount is isolated so it never reorders inside Arabic text. */
export function formatAed(fils: Fils, locale: 'en' | 'ar' = 'en'): string {
  const n = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(fils) / 100);
  const sign = fils < 0 ? '-' : '';
  const body = locale === 'ar' ? `${sign}${n} د.إ` : `${sign}AED ${n}`;
  return `⁦${body}⁩`;
}
export const filsToInput = (fils: Fils): string => (fils / 100).toFixed(2);
