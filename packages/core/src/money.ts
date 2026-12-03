import { activeCurrency, currencyInfo } from './currency';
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

/** "120", "120.5", "١٢٠٫٥٠" -> 12050 (AED). Uses the currency's decimals (KWD "1.5" -> 1500). Null if not a clean amount. */
export function parseAmountToMinor(input: string, currency: string = activeCurrency()): Minor | null {
  const s = normalizeDigits(input.trim());
  const dp = currencyInfo(currency).decimals;
  if (!new RegExp(`^\\d{1,9}(\\.\\d{0,${dp}})?$`).test(s)) return null;
  const [whole = '0', frac = ''] = s.split('.');
  return Number(whole) * 10 ** dp + Number(frac.padEnd(dp, '0'));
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
  const { locale = 'en', currency = activeCurrency(), digits = 'latn', isolate = true } = opts;
  const info = currencyInfo(currency);
  const key = `${locale}|${info.code}|${digits}`;
  let fmt = fmtCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(`${locale}-${info.country === 'EU' ? 'AE' : info.country}-u-nu-${digits}`, {
      style: 'currency',
      currency: info.code,
      currencyDisplay: 'code',
      minimumFractionDigits: info.decimals,
      maximumFractionDigits: info.decimals,
    });
    fmtCache.set(key, fmt);
  }
  // currencyDisplay 'code' puts a non-breaking space between code and number in most locales.
  const out = fmt.format(minor / 10 ** info.decimals);
  return isolate ? `⁨${out}⁩` : out;
}

/** Plain number without currency, e.g. for inputs: 12050 -> "120.50" (KWD 1500 -> "1.500"). */
export function minorToInput(minor: Minor, currency: string = activeCurrency()): string {
  const dp = currencyInfo(currency).decimals;
  return (minor / 10 ** dp).toFixed(dp);
}

/** What a screen reader says: "120 dirhams and 50 fils", "1 dinar and 500 fils". */
export function spokenMoney(minor: Minor, locale: Locale = 'en', currency: string = activeCurrency()): string {
  const info = currencyInfo(currency);
  const per = 10 ** info.decimals;
  const major = Math.trunc(Math.abs(minor) / per);
  const sub = Math.abs(minor) % per;
  const sign = minor < 0 ? (locale === 'ar' ? 'سالب ' : 'minus ') : '';
  if (locale === 'ar') {
    const [m, s] = info.spoken.ar;
    return sub ? `${sign}${major} ${m} و${sub} ${s}` : `${sign}${major} ${m}`;
  }
  const [one, many, small] = info.spoken.en;
  const d = `${major} ${major === 1 ? one : many}`;
  return sub ? `${sign}${d} and ${sub} ${small}` : `${sign}${d}`;
}

export function sum(values: readonly Minor[]): Minor {
  return values.reduce((a, b) => a + b, 0);
}
