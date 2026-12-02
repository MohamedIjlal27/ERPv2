import { describe, expect, it } from 'vitest';
import { memberDiscountMinor, offerValidNow } from './offers';

describe('offers', () => {
  const lunch = { days: [1, 2, 3, 4], from: '12:00', to: '15:00' }; // Mon-Thu, Dubai time
  it('applies the schedule in Dubai time, not UTC', () => {
    expect(offerValidNow({ schedule: lunch, validTo: null }, new Date('2026-12-07T09:30:00Z'))).toBe(true); // Mon 13:30 GST
    expect(offerValidNow({ schedule: lunch, validTo: null }, new Date('2026-12-07T12:30:00Z'))).toBe(false); // Mon 16:30 GST
    expect(offerValidNow({ schedule: lunch, validTo: null }, new Date('2026-12-06T09:30:00Z'))).toBe(false); // Sunday
  });
  it('expired offers are never valid', () => {
    expect(offerValidNow({ schedule: null, validTo: '2026-01-01T00:00:00Z' }, new Date('2026-12-07T09:30:00Z'))).toBe(false);
  });
  it('discount is capped and always leaves AED 1 to pay', () => {
    expect(memberDiscountMinor(10_000, 2000, null)).toBe(2000);
    expect(memberDiscountMinor(10_000, 2000, 1500)).toBe(1500);
    expect(memberDiscountMinor(150, 10_000, null)).toBe(50);
    expect(memberDiscountMinor(80, 2000, null)).toBe(0);
  });
});
