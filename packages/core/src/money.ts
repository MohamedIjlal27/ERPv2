/**
 * Money is always an integer number of minor units (fils: 100 fils = 1 AED).
 * The database uses bigint; TypeScript uses number, guarded to safe integers
 * (max ~90 trillion AED, far beyond any restaurant bill).
 */
export type Minor = number;
export type Locale = 'en' | 'ar';
export type DigitStyle = 'latn' | 'arab';

export function isMinor(n: unknown): n is Minor {
  return typeof n === 'number' && Number.isSafeInteger(n);
}

export function assertMinor(n: number, label = 'amount'): Minor {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${label} must be an integer number of fils, got ${n}`);
  return n;
}

/** Banker's rounding (half to even): the single rounding rule used everywhere. */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const diff = x - f;
  if (Math.abs(diff - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

/** minor × basis points (1% = 100 bp), rounded half-even. */
export function mulBp(minor: Minor, bp: number): Minor {
  return roundHalfEven((minor * bp) / 10_000);
}

const ARABIC_INDIC = /[٠-٩]/g;
const EXTENDED_ARABIC_INDIC = /[۰-۹]/g;

/** Turns Arabic-Indic / Persian digits and separators into ASCII. */
export function normalizeDigits(input: string): string {
  return input
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(EXTENDED_ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.') // Arabic decimal separator
    .replace(/[٬,\s]/g, '') // Arabic thousands separator, commas, spaces
    .replace(/،/g, ''); // Arabic comma
}

/** "120", "120.5", "١٢٠٫٥٠" -> 12050. Returns null for anything that isn't a clean amount. */
export function parseAmountToMinor(input: string): Minor | null {
  const s = normalizeDigits(input.trim());
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(s)) return null;
  const [whole = '0', frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export interface FormatOptions {
  locale?: Locale;
  currency?: string;
  digits?: DigitStyle;
  /** Wrap in Unicode first-strong isolate so the amount never reorders inside Arabic text. */
  isolate?: boolean;
}

const fmtCache = new Map<string, Intl.NumberFormat>();

export function formatMoney(minor: Minor, opts: FormatOptions = {}): string {
  const { locale = 'en', currency = 'AED', digits = 'latn', isolate = true } = opts;
  const key = `${locale}|${currency}|${digits}`;
  let fmt = fmtCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(`${locale}-AE-u-nu-${digits}`, {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    fmtCache.set(key, fmt);
  }
  // currencyDisplay 'code' puts a non-breaking space between code and number in most locales.
  const out = fmt.format(minor / 100);
  return isolate ? `⁨${out}⁩` : out;
}

/** Plain number without currency, e.g. for inputs: 12050 -> "120.50". */
export function minorToInput(minor: Minor): string {
  return (minor / 100).toFixed(2);
}

/** What a screen reader says: "120 dirhams and 50 fils". */
export function spokenMoney(minor: Minor, locale: Locale = 'en'): string {
  const dirhams = Math.trunc(Math.abs(minor) / 100);
  const fils = Math.abs(minor) % 100;
  const sign = minor < 0 ? (locale === 'ar' ? 'سالب ' : 'minus ') : '';
  if (locale === 'ar') {
    return fils ? `${sign}${dirhams} درهم و${fils} فلس` : `${sign}${dirhams} درهم`;
  }
  const d = `${dirhams} ${dirhams === 1 ? 'dirham' : 'dirhams'}`;
  return fils ? `${sign}${d} and ${fils} fils` : `${sign}${d}`;
}

export function sum(values: readonly Minor[]): Minor {
  return values.reduce((a, b) => a + b, 0);
}
