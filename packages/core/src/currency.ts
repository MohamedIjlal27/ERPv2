import type { Minor } from './money';

/**
 * Currencies a venue can trade in. Amounts are always integers in the currency's minor unit
 * (fils for AED, halalas for SAR, 1/1000 dinar for KWD/BHD/OMR...). Nothing is ever FX-converted.
 */
export interface CurrencyInfo {
  code: CurrencyCode;
  decimals: 2 | 3;
  name: { en: string; ar: string };
  /** spoken units: [major singular, major plural, minor] */
  spoken: { en: [string, string, string]; ar: [string, string] };
  /** cash notes and coins in minor units, largest first (counting sheet + quick tenders) */
  cash: Minor[];
  /** typical standard VAT, a suggestion only (basis points); the venue confirms it */
  suggestedVatBp: number;
  country: string;
}

export type CurrencyCode = 'AED' | 'SAR' | 'QAR' | 'KWD' | 'BHD' | 'OMR' | 'USD' | 'EUR' | 'GBP';

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  AED: { code: 'AED', decimals: 2, name: { en: 'UAE dirham', ar: 'درهم إماراتي' }, spoken: { en: ['dirham', 'dirhams', 'fils'], ar: ['درهم', 'فلس'] },
    cash: [100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000, 500, 100, 50, 25], suggestedVatBp: 500, country: 'AE' },
  SAR: { code: 'SAR', decimals: 2, name: { en: 'Saudi riyal', ar: 'ريال سعودي' }, spoken: { en: ['riyal', 'riyals', 'halalas'], ar: ['ريال', 'هللة'] },
    cash: [50_000, 20_000, 10_000, 5_000, 1_000, 500, 200, 100, 50, 25, 10, 5], suggestedVatBp: 1500, country: 'SA' },
  QAR: { code: 'QAR', decimals: 2, name: { en: 'Qatari riyal', ar: 'ريال قطري' }, spoken: { en: ['riyal', 'riyals', 'dirhams'], ar: ['ريال', 'درهم'] },
    cash: [50_000, 20_000, 10_000, 5_000, 1_000, 500, 100, 50, 25], suggestedVatBp: 0, country: 'QA' },
  KWD: { code: 'KWD', decimals: 3, name: { en: 'Kuwaiti dinar', ar: 'دينار كويتي' }, spoken: { en: ['dinar', 'dinars', 'fils'], ar: ['دينار', 'فلس'] },
    cash: [20_000, 10_000, 5_000, 1_000, 500, 250, 100, 50, 20, 10, 5], suggestedVatBp: 0, country: 'KW' },
  BHD: { code: 'BHD', decimals: 3, name: { en: 'Bahraini dinar', ar: 'دينار بحريني' }, spoken: { en: ['dinar', 'dinars', 'fils'], ar: ['دينار', 'فلس'] },
    cash: [20_000, 10_000, 5_000, 1_000, 500, 100, 50, 25, 10, 5], suggestedVatBp: 1000, country: 'BH' },
  OMR: { code: 'OMR', decimals: 3, name: { en: 'Omani rial', ar: 'ريال عماني' }, spoken: { en: ['rial', 'rials', 'baisa'], ar: ['ريال', 'بيسة'] },
    cash: [50_000, 20_000, 10_000, 5_000, 1_000, 500, 100, 50, 25, 10, 5], suggestedVatBp: 500, country: 'OM' },
  USD: { code: 'USD', decimals: 2, name: { en: 'US dollar', ar: 'دولار أمريكي' }, spoken: { en: ['dollar', 'dollars', 'cents'], ar: ['دولار', 'سنت'] },
    cash: [10_000, 5_000, 2_000, 1_000, 500, 100, 25, 10, 5, 1], suggestedVatBp: 0, country: 'US' },
  EUR: { code: 'EUR', decimals: 2, name: { en: 'Euro', ar: 'يورو' }, spoken: { en: ['euro', 'euros', 'cents'], ar: ['يورو', 'سنت'] },
    cash: [20_000, 10_000, 5_000, 2_000, 1_000, 500, 200, 100, 50, 20, 10, 5, 2, 1], suggestedVatBp: 2000, country: 'EU' },
  GBP: { code: 'GBP', decimals: 2, name: { en: 'Pound sterling', ar: 'جنيه إسترليني' }, spoken: { en: ['pound', 'pounds', 'pence'], ar: ['جنيه', 'بنس'] },
    cash: [5_000, 2_000, 1_000, 500, 200, 100, 50, 20, 10, 5, 2, 1], suggestedVatBp: 2000, country: 'GB' },
};

export const isCurrency = (c: string): c is CurrencyCode => Object.prototype.hasOwnProperty.call(CURRENCIES, c);
export const currencyInfo = (c: string): CurrencyInfo => (isCurrency(c) ? CURRENCIES[c] : CURRENCIES.AED);
/** 100 for 2-decimal currencies, 1000 for 3-decimal ones. */
export const minorPerMajor = (c: string): number => 10 ** currencyInfo(c).decimals;

// The venue currency the current screen works in. Set once per venue by the app (guest context,
// staff session, POS register); helpers default to it so every amount on screen agrees.
let active: CurrencyCode = 'AED';
export function setActiveCurrency(c: string) { if (isCurrency(c)) active = c; }
export const activeCurrency = (): CurrencyCode => active;

/**
 * Re-expresses an amount when a venue switches between 2- and 3-decimal currencies so the face value
 * stays the same (AED 42.00 -> KWD 42.000). It does NOT convert exchange rates: prices must be reviewed.
 */
export function rescaleMinor(minor: Minor, from: string, to: string): Minor {
  const d = currencyInfo(to).decimals - currencyInfo(from).decimals;
  return d === 0 ? minor : d > 0 ? minor * 10 ** d : Math.round(minor / 10 ** -d);
}
