import { afterEach, describe, expect, it } from 'vitest';
import { countTotal, quickTenders } from './pos';
import { CURRENCIES, minorPerMajor, rescaleMinor, setActiveCurrency } from './currency';
import { formatMoney, minorToInput, parseAmountToMinor, spokenMoney } from './money';

const plain = (s: string) => s.replace(/[⁨⁩]/g, '').replace(/ /g, ' ');
afterEach(() => setActiveCurrency('AED'));

describe('currencies', () => {
  it('AED stays the default with 2 decimals', () => {
    expect(parseAmountToMinor('120.5')).toBe(12050);
    expect(plain(formatMoney(12050))).toBe('AED 120.50');
  });
  it('3-decimal dinars parse, format and speak correctly', () => {
    expect(parseAmountToMinor('1.5', 'KWD')).toBe(1500);
    expect(parseAmountToMinor('1.2345', 'KWD')).toBeNull();
    expect(parseAmountToMinor('1.234', 'BHD')).toBe(1234);
    expect(plain(formatMoney(1500, { currency: 'KWD' }))).toBe('KWD 1.500');
    expect(minorToInput(1500, 'OMR')).toBe('1.500');
    expect(spokenMoney(1500, 'en', 'KWD')).toBe('1 dinar and 500 fils');
    expect(spokenMoney(12050, 'en', 'SAR')).toBe('120 riyals and 50 halalas');
  });
  it('the active currency drives defaults (set once per venue)', () => {
    setActiveCurrency('SAR');
    expect(plain(formatMoney(12050))).toBe('SAR 120.50');
    setActiveCurrency('NOPE');
    expect(plain(formatMoney(100))).toBe('SAR 1.00'); // unknown codes are ignored
  });
  it('cash notes and quick tenders follow the currency', () => {
    expect(quickTenders(7150, 'AED')).toEqual([7150, 7500, 8000, 10_000, 20_000]);
    expect(quickTenders(3250, 'KWD')[0]).toBe(3250);
    expect(quickTenders(3250, 'KWD')).toContain(5000); // KWD 5 note
    expect(countTotal({ '1000': 2, '250': 1 }, 'KWD')).toBe(2250);
  });
  it('rescaling keeps the face value between 2 and 3 decimals; never converts rates', () => {
    expect(rescaleMinor(4200, 'AED', 'KWD')).toBe(42_000);
    expect(rescaleMinor(42_000, 'KWD', 'SAR')).toBe(4200);
    expect(rescaleMinor(4200, 'AED', 'SAR')).toBe(4200);
    expect(minorPerMajor('BHD')).toBe(1000);
    expect(Object.keys(CURRENCIES)).toHaveLength(9);
  });
});
