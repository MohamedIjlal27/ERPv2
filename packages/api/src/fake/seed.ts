import type { BillItem, ChargeRule } from '@app/core';
import type { Menu, VenuePublic } from '../types';

/** Fictional demo data. Every name here is invented. */
export const DEMO_VENUE: VenuePublic = {
  id: 'venue-demo',
  slug: 'demo',
  name: { en: 'Harbour Lane Kitchen', ar: 'مطبخ حارة الميناء' },
  legalName: 'Harbour Lane Kitchen LLC (demo)',
  trn: '100000000000003',
  currency: 'AED',
  vatRateBp: 500,
  pricesIncludeVat: true,
  tipPresetsBp: [1000, 1500, 2000],
  tipMode: 'individual',
  minPaymentMinor: 500,
  reviewUrl: 'https://example.com/review/demo',
  reviewThreshold: 4,
  acceptingPayments: true,
};

export const DEMO_CHARGES: ChargeRule[] = [
  { code: 'service', label: { en: 'Service charge 10%', ar: 'رسوم الخدمة 10%' }, rateBp: 1000, vatable: true },
];

export interface SeedTable {
  id: string;
  label: string;
  qrToken: string;
  serverFirstName: string | null;
}

export const DEMO_TABLES: SeedTable[] = Array.from({ length: 12 }, (_, i) => ({
  id: `table-${i + 1}`,
  label: String(i + 1),
  qrToken: `demo-${i + 1}`,
  serverFirstName: ['Maya', 'Omar', 'Sana', 'Ravi'][i % 4] ?? null,
}));

const line = (id: string, name: string, nameAr: string, qty: number, unit: number, modifiers: BillItem['modifiers'] = []): BillItem => ({
  id, name, nameAr, qty, unitPriceMinor: unit, lineTotalMinor: qty * unit, modifiers, voided: false, claimedQty: 0,
});

/** Open bills at seed time: table 12 has a full meal, table 3 a small one, table 7 is empty (bill opened, no items). */
export const DEMO_BILLS: { tableId: string; items: BillItem[] }[] = [
  {
    tableId: 'table-12',
    items: [
      line('l1', 'Grilled halloumi', 'حلومي مشوي', 2, 4200),
      line('l2', 'Slow-cooked lamb with rice', 'لحم مطهو ببطء مع الأرز', 1, 14500, [{ name: 'Extra nuts', priceDeltaMinor: 0 }]),
      line('l3', 'Fresh lemon & mint', 'ليمون بالنعناع', 3, 2200),
      line('l4', 'Mezze platter to share', 'طبق مقبلات مشكّل', 1, 6800),
    ],
  },
  { tableId: 'table-3', items: [line('m1', 'Flat white', 'فلات وايت', 2, 2300), line('m2', 'Za\'atar croissant', 'كرواسون بالزعتر', 1, 1900)] },
  { tableId: 'table-7', items: [] },
];

export const POS_CATALOG: { name: string; nameAr: string; unit: number }[] = [
  { name: 'Sparkling water', nameAr: 'مياه غازية', unit: 1800 },
  { name: 'Chicken shawarma plate', nameAr: 'صحن شاورما دجاج', unit: 5900 },
  { name: 'Kunafa', nameAr: 'كنافة', unit: 3600 },
  { name: 'Karak tea', nameAr: 'شاي كرك', unit: 1200 },
];

const t = (en: string, ar: string) => ({ en, ar });

export const DEMO_MENU: Menu = {
  venueId: DEMO_VENUE.id,
  version: 1,
  categories: [
    {
      id: 'c-breakfast', name: t('Breakfast', 'الفطور'), items: [
        { id: 'i-shakshuka', name: t('Shakshuka', 'شكشوكة'), description: t('Eggs baked in spiced tomato, warm bread.', 'بيض مطهو في صلصة طماطم متبّلة مع خبز دافئ.'), priceMinor: 4200, allergens: ['eggs', 'gluten'], tags: ['vegetarian'], available: true,
          groups: [{ id: 'g-bread', name: t('Bread', 'الخبز'), min: 1, max: 1, modifiers: [
            { id: 'm-sour', name: t('Sourdough', 'خبز العجين المخمّر'), priceDeltaMinor: 0, available: true },
            { id: 'm-gf', name: t('Gluten-free', 'خالٍ من الغلوتين'), priceDeltaMinor: 500, available: true }] },
          { id: 'g-extra', name: t('Extras', 'إضافات'), min: 0, max: 3, modifiers: [
            { id: 'm-feta', name: t('Feta', 'جبنة فيتا'), priceDeltaMinor: 600, available: true },
            { id: 'm-avo', name: t('Avocado', 'أفوكادو'), priceDeltaMinor: 900, available: false },
            { id: 'm-sujuk', name: t('Beef sujuk', 'سجق لحم'), priceDeltaMinor: 1100, available: true }] }], upsellIds: ['i-karak', 'i-lemon'] },
        { id: 'i-brunch', name: t('Weekend brunch board', 'لوح فطور نهاية الأسبوع'), description: t('Eggs, labneh, olives, pastries for two. Fridays and Saturdays.', 'بيض ولبنة وزيتون ومعجنات لشخصين. الجمعة والسبت.'), priceMinor: 12500, allergens: ['eggs', 'milk', 'gluten'], tags: [], available: true, groups: [],
          schedule: [{ days: [5, 6], from: '09:00', to: '15:00' }], upsellIds: ['i-karak'] },
        { id: 'i-croissant', name: t("Za'atar croissant", 'كرواسون بالزعتر'), description: t('Buttery, flaky, with za\'atar and olive oil.', 'هش بالزبدة مع الزعتر وزيت الزيتون.'), priceMinor: 1900, allergens: ['gluten', 'milk'], tags: ['vegetarian'], available: true, groups: [] },
      ],
    },
    {
      id: 'c-mezze', name: t('Mezze', 'المقبلات'), items: [
        { id: 'i-hummus', name: t('Hummus', 'حمص'), description: t('Chickpeas, tahini, lemon.', 'حمص بالطحينة والليمون.'), priceMinor: 2800, allergens: ['sesame'], tags: ['vegan'], available: true, groups: [] },
        { id: 'i-halloumi', name: t('Grilled halloumi', 'حلومي مشوي'), description: t('With watermelon and mint.', 'مع البطيخ والنعناع.'), priceMinor: 4200, allergens: ['milk'], tags: ['vegetarian'], available: true, groups: [] },
        { id: 'i-kibbeh', name: t('Kibbeh', 'كبة'), description: t('Four pieces, yoghurt dip.', 'أربع قطع مع صلصة اللبن.'), priceMinor: 3400, allergens: ['gluten', 'milk', 'nuts'], tags: [], available: false, groups: [] },
      ],
    },
    {
      id: 'c-mains', name: t('Mains', 'الأطباق الرئيسية'), items: [
        { id: 'i-lamb', name: t('Slow-cooked lamb with rice', 'لحم مطهو ببطء مع الأرز'), description: t('Spiced rice, toasted nuts, yoghurt.', 'أرز متبّل ومكسرات محمصة ولبن.'), priceMinor: 14500, allergens: ['nuts', 'milk'], tags: [], available: true, upsellIds: ['i-hummus', 'i-lemon'],
          groups: [{ id: 'g-size', name: t('Portion', 'الحصة'), min: 1, max: 1, modifiers: [
            { id: 'm-reg', name: t('Regular', 'عادي'), priceDeltaMinor: 0, available: true },
            { id: 'm-share', name: t('To share (2 people)', 'للمشاركة (شخصان)'), priceDeltaMinor: 9000, available: true }] }] },
        { id: 'i-fish', name: t('Grilled hammour', 'هامور مشوي'), description: t('Saffron rice, lemon butter.', 'أرز بالزعفران وزبدة الليمون.'), priceMinor: 12800, allergens: ['fish', 'milk'], tags: [], available: true, groups: [], upsellIds: ['i-halloumi', 'i-lemon'] },
      ],
    },
    {
      id: 'c-drinks', name: t('Drinks', 'المشروبات'), items: [
        { id: 'i-lemon', name: t('Fresh lemon & mint', 'ليمون بالنعناع'), description: t('Blended with ice.', 'ممزوج بالثلج.'), priceMinor: 2200, allergens: [], tags: ['vegan'], available: true, groups: [] },
        { id: 'i-karak', name: t('Karak tea', 'شاي كرك'), description: t('Spiced milk tea.', 'شاي بالحليب والهيل.'), priceMinor: 1200, allergens: ['milk'], tags: [], available: true, groups: [] },
      ],
    },
  ],
};

export interface SeedStaff {
  id: string;
  name: string;
  phone: string;
  role: 'owner' | 'manager' | 'cashier' | 'waiter';
  active: boolean;
}

/** Invented demo staff. Phone numbers use the reserved-looking 0500000xxx pattern. */
export const DEMO_STAFF: SeedStaff[] = [
  { id: 'st-owner', name: 'Noura', phone: '+971500000101', role: 'owner', active: true },
  { id: 'st-mgr', name: 'Karim', phone: '+971500000102', role: 'manager', active: true },
  { id: 'st-cash', name: 'Aisha', phone: '+971500000103', role: 'cashier', active: true },
  { id: 'st-maya', name: 'Maya', phone: '+971500000104', role: 'waiter', active: true },
  { id: 'st-omar', name: 'Omar', phone: '+971500000105', role: 'waiter', active: true },
  { id: 'st-sana', name: 'Sana', phone: '+971500000106', role: 'waiter', active: true },
  { id: 'st-ravi', name: 'Ravi', phone: '+971500000107', role: 'waiter', active: true },
];

// ---------- multi-venue (org "Harbour Lane Group", two branches) ----------
/** Second invented branch for the multi-venue demo. */
export const MARINA_VENUE: VenuePublic = {
  ...DEMO_VENUE,
  id: 'venue-marina',
  slug: 'marina',
  name: { en: 'Harbour Lane Café, Marina', ar: 'مقهى حارة الميناء، المارينا' },
  legalName: 'Harbour Lane Kitchen LLC (demo), Marina branch',
  tipPresetsBp: [500, 1000, 1500],
  minPaymentMinor: 300,
  branding: { accent: '#9a3412', tagline: { en: 'Coffee and small plates by the water', ar: 'قهوة وأطباق صغيرة على الماء' }, coverUrl: null, logoUrl: null },
};

export const VENUES: { venue: VenuePublic; receiptPrefix: string; tokenPrefix: string }[] = [
  { venue: DEMO_VENUE, receiptPrefix: 'HLK', tokenPrefix: 'demo-' },
  { venue: MARINA_VENUE, receiptPrefix: 'HLM', tokenPrefix: 'marina-' },
];

export const MARINA_TABLES: SeedTable[] = Array.from({ length: 6 }, (_, i) => ({
  id: `m-table-${i + 1}`,
  label: `M${i + 1}`,
  qrToken: `marina-${i + 1}`,
  serverFirstName: ['Zain', 'Omar'][i % 2] ?? null,
}));

export const MARINA_BILLS: { tableId: string; items: BillItem[] }[] = [
  { tableId: 'm-table-2', items: [line('ml1', 'Flat white', 'فلات وايت', 2, 2300), line('ml2', 'Shakshuka', 'شكشوكة', 1, 4200)] },
];

/** Staff belong to the org; each has a role per venue (RLS: staff_roles with venue_id). */
export const ORG_STAFF: (Omit<SeedStaff, 'role'> & { roles: Record<string, SeedStaff['role']> })[] = [
  { id: 'st-owner', name: 'Noura', phone: '+971500000101', active: true, roles: { 'venue-demo': 'owner', 'venue-marina': 'owner' } },
  { id: 'st-mgr', name: 'Karim', phone: '+971500000102', active: true, roles: { 'venue-demo': 'manager' } },
  { id: 'st-cash', name: 'Aisha', phone: '+971500000103', active: true, roles: { 'venue-demo': 'cashier' } },
  { id: 'st-maya', name: 'Maya', phone: '+971500000104', active: true, roles: { 'venue-demo': 'waiter' } },
  { id: 'st-omar', name: 'Omar', phone: '+971500000105', active: true, roles: { 'venue-demo': 'waiter', 'venue-marina': 'waiter' } },
  { id: 'st-sana', name: 'Sana', phone: '+971500000106', active: true, roles: { 'venue-demo': 'waiter' } },
  { id: 'st-ravi', name: 'Ravi', phone: '+971500000107', active: true, roles: { 'venue-demo': 'waiter' } },
  { id: 'st-layla', name: 'Layla', phone: '+971500000108', active: true, roles: { 'venue-marina': 'manager' } },
  { id: 'st-zain', name: 'Zain', phone: '+971500000109', active: true, roles: { 'venue-marina': 'waiter' } },
];

export const staffForVenue = (venueId: string): SeedStaff[] =>
  ORG_STAFF.filter((s) => s.roles[venueId]).map(({ roles, ...s }) => ({ ...s, role: roles[venueId]! }));
