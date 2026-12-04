import { describe, expect, it } from 'vitest';
import { contrastRatio, effectiveSchedule, nextOpening, orderableNow, priceLine, scheduleOpen, upsellsFor, validAccent, validateMenuItem, type MenuItemDraft } from './menu';

// 2026-12-07 is a Monday. Dubai is UTC+4.
const mon = (hhmm: string) => new Date(`2026-12-07T${hhmm}:00+04:00`);
const breakfast = [{ days: [0, 1, 2, 3, 4, 5, 6], from: '07:00', to: '11:30' }];
const late = [{ days: [5], from: '22:00', to: '02:00' }]; // Friday night into Saturday

describe('menu schedules', () => {
  it('opens and closes in venue time', () => {
    expect(scheduleOpen(breakfast, mon('07:00'))).toBe(true);
    expect(scheduleOpen(breakfast, mon('11:29'))).toBe(true);
    expect(scheduleOpen(breakfast, mon('11:30'))).toBe(false);
    expect(scheduleOpen(null, mon('03:00'))).toBe(true);
    expect(scheduleOpen([], mon('03:00'))).toBe(true);
  });
  it('handles windows past midnight on the right day', () => {
    expect(scheduleOpen(late, new Date('2026-12-11T23:00:00+04:00'))).toBe(true); // Fri 23:00
    expect(scheduleOpen(late, new Date('2026-12-12T01:30:00+04:00'))).toBe(true); // Sat 01:30 (Friday's window)
    expect(scheduleOpen(late, new Date('2026-12-13T01:30:00+04:00'))).toBe(false); // Sun 01:30
  });
  it('item schedule wins over the category', () => {
    expect(effectiveSchedule({ schedule: late }, { schedule: breakfast })).toBe(late);
    expect(effectiveSchedule({ schedule: null }, { schedule: breakfast })).toBe(breakfast);
    expect(effectiveSchedule({}, {})).toBeNull();
  });
  it('refuses to price an item outside its window (server and register)', () => {
    const item = { id: 'x', priceMinor: 1000, available: true, groups: [], schedule: breakfast };
    expect(priceLine(item, [], 1, mon('09:00')).ok).toBe(true);
    const r = priceLine(item, [], 1, mon('15:00'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.code).toBe('OFF_SCHEDULE');
    expect(orderableNow({ available: false, schedule: null }, mon('09:00'))).toBe(false);
  });
  it('says when it opens next', () => {
    expect(nextOpening(breakfast, mon('15:00'))).toEqual({ day: 2, from: '07:00', today: false });
    expect(nextOpening(breakfast, mon('06:10'))).toEqual({ day: 1, from: '07:00', today: true });
  });
});

describe('menu item validation', () => {
  const ok: MenuItemDraft = { name: { en: 'Falafel wrap' }, priceMinor: 2500, groups: [{ name: { en: 'Sauce' }, min: 1, max: 1, modifiers: [{ name: { en: 'Tahini' }, priceDeltaMinor: 0 }] }] };
  it('accepts a good item', () => expect(validateMenuItem(ok)).toEqual([]));
  it('catches bad names, prices, groups, photos and schedules', () => {
    const errs = validateMenuItem({
      id: 'a', name: { en: 'x' }, priceMinor: -1, photoUrl: 'javascript:alert(1)', upsellIds: ['a'],
      schedule: [{ days: [], from: '25:00', to: '10:00' }],
      groups: [{ name: { en: '' }, min: 2, max: 1, modifiers: [{ name: { en: '' }, priceDeltaMinor: 1.5 }] }],
    }).sort();
    expect(errs).toEqual(['GROUP_NAME', 'GROUP_RANGE', 'MODIFIER_NAME', 'MODIFIER_PRICE', 'NAME', 'PHOTO_URL', 'PRICE', 'SCHEDULE', 'UPSELL_SELF']);
  });
});

describe('upsells and branding', () => {
  const items = [
    { id: 'burger', available: true, upsellIds: ['fries', 'shake', 'gone'] },
    { id: 'fries', available: true },
    { id: 'shake', available: true, schedule: breakfast },
    { id: 'gone', available: false },
  ];
  it('suggests what is orderable now and not in the cart', () => {
    expect(upsellsFor(['burger'], items, mon('09:00')).map((i) => i.id)).toEqual(['fries', 'shake']);
    expect(upsellsFor(['burger'], items, mon('15:00')).map((i) => i.id)).toEqual(['fries']);
    expect(upsellsFor(['burger', 'fries'], items, mon('15:00'))).toEqual([]);
  });
  it('only accepts accents that keep white text readable', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(validAccent('#047857')).toBe(true);
    expect(validAccent('#facc15')).toBe(false);
    expect(validAccent('red')).toBe(false);
  });
});

import { matchesDiet } from './menu';
describe('dietary filter', () => {
  const hummus = { tags: ['vegan'], allergens: ['sesame'] };
  const halloumi = { tags: ['vegetarian'], allergens: ['milk'] };
  const fish = { tags: [], allergens: ['fish', 'milk'] };
  it('filters by tag, vegan counts as vegetarian', () => {
    expect(matchesDiet(hummus, { tags: ['vegetarian'], avoid: [] })).toBe(true);
    expect(matchesDiet(halloumi, { tags: ['vegan'], avoid: [] })).toBe(false);
    expect(matchesDiet(fish, { tags: ['vegetarian'], avoid: [] })).toBe(false);
  });
  it('removes anything with an avoided allergen and combines filters', () => {
    expect(matchesDiet(halloumi, { tags: [], avoid: ['milk'] })).toBe(false);
    expect(matchesDiet(hummus, { tags: ['vegan'], avoid: ['milk', 'gluten'] })).toBe(true);
    expect(matchesDiet(hummus, { tags: ['vegan'], avoid: ['sesame'] })).toBe(false);
    expect(matchesDiet(fish, { tags: [], avoid: [] })).toBe(true);
  });
});
