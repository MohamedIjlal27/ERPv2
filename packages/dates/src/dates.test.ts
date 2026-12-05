import { describe, expect, it } from 'vitest';
import { addDays, addMonths, dubaiDate, daysBetween, isValidYmd, periodRange, quarterOf, startOfDubaiDay, weekday, westernDigits } from './index';

describe('dates', () => {
  it('knows what day it is in Dubai, not UTC', () => {
    expect(dubaiDate('2026-12-07T21:30:00Z')).toBe('2026-12-08'); // 01:30 on the 8th in Dubai
    expect(dubaiDate('2026-12-07T19:59:00Z')).toBe('2026-12-07');
    expect(startOfDubaiDay('2026-12-08').toISOString()).toBe('2026-12-07T20:00:00.000Z');
  });
  it('validates calendar days', () => {
    expect(isValidYmd('2026-02-29')).toBe(false);
    expect(isValidYmd('2028-02-29')).toBe(true);
    expect(isValidYmd('2026-13-01')).toBe(false);
    expect(isValidYmd('26-1-1')).toBe(false);
    expect(() => addDays('2026-02-30', 1)).toThrow('INVALID_DATE');
  });
  it('adds days and months, clamping to month end', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-01', '2026-12-25')).toBe(24);
    expect(weekday('2026-12-07')).toBe(1);
  });
  it('periods', () => {
    expect(quarterOf('2026-11-05')).toBe('2026-Q4');
    expect(periodRange('2026-Q1')).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(periodRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('2028-02').to).toBe('2028-02-29');
    expect(() => periodRange('2026-Q5')).toThrow('INVALID_PERIOD');
  });
  it('converts Arabic-Indic digits', () => {
    expect(westernDigits('٢٠٢٦-١٢-٠٧')).toBe('2026-12-07');
    expect(westernDigits('۱۲۳')).toBe('123');
  });
});
