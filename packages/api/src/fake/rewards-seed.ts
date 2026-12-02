import type { ConsentPurpose, RewardOffer, RewardVenue } from '../types';

export interface DinerDb {
  id: string;
  name: string;
  phone: string;
  deletedAt: string | null;
  sub: {
    status: 'trialing' | 'active' | 'past_due' | 'cancelled' | 'expired';
    plan: string;
    priceMinor: number;
    trialEnd: string | null;
    periodEnd: string;
    cancelAtPeriodEnd: boolean;
    lastChargeAt: string | null;
    lastRefundAt: string | null;
  } | null;
}

export interface RewardsDb {
  diners: DinerDb[];
  consents: { dinerId: string; purpose: ConsentPurpose; granted: boolean; policyVersion: string; source: string; at: string }[];
  trialPhones: string[]; // phone hashes that have used a trial
  venues: Omit<RewardVenue, 'offers' | 'bestOffer'>[];
  offers: Omit<RewardOffer, 'validNow'>[];
  vouchers: { id: string; offerId: string; dinerId: string; claimedAt: string; redeemedAt: string | null }[];
  points: { id: string; dinerId: string; delta: number; reason: 'earn_payment' | 'redeem' | 'refund_reversal' | 'adjustment'; attemptId: string | null; key: string; at: string }[];
  checkouts: Record<string, { dinerId: string; kind: 'trial'; returnPath: string }>;
}

export const PLAN_PRICE_MINOR = 1900; // placeholder AED 19/month; set in replica-launch
export const TRIAL_DAYS = 30;
export const POLICY_VERSION = '2026-11-v1';

/** Toy phone hash for the fake (real backend: HMAC with a server secret). */
export const phoneHash = (phone: string) => `h${[...phone.replace(/\D/g, '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36)}`;

const day = 86_400_000;
const t = (en: string, ar: string) => ({ en, ar });

/** Fictional partner venues and offers. Only Harbour Lane Kitchen has working demo guest pages. */
export function seedRewards(): RewardsDb {
  const now = Date.now();
  return {
    diners: [
      { id: 'dn-1', name: 'Demo Member', phone: '+971500000201', deletedAt: null, sub: { status: 'trialing', plan: 'monthly', priceMinor: PLAN_PRICE_MINOR, trialEnd: new Date(now + 21 * day).toISOString(), periodEnd: new Date(now + 21 * day).toISOString(), cancelAtPeriodEnd: false, lastChargeAt: null, lastRefundAt: null } },
      { id: 'dn-2', name: 'Demo Guest', phone: '+971500000202', deletedAt: null, sub: null },
    ],
    consents: [
      ...(['service', 'marketing'] as const).map((p) => ({ dinerId: 'dn-1', purpose: p, granted: true, policyVersion: POLICY_VERSION, source: 'seed', at: new Date(now - 9 * day).toISOString() })),
      { dinerId: 'dn-2', purpose: 'service', granted: true, policyVersion: POLICY_VERSION, source: 'seed', at: new Date(now - 2 * day).toISOString() },
    ],
    trialPhones: [phoneHash('+971500000201')],
    venues: [
      { id: 'venue-demo', name: t('Harbour Lane Kitchen', 'مطبخ حارة الميناء'), area: t('Al Seef', 'السيف'), cuisine: t('Levantine', 'شامي'), demoTableToken: 'demo-12' },
      { id: 'rv-2', name: t('Saltpan Grill', 'مشاوي الملاحة'), area: t('Jumeirah', 'جميرا'), cuisine: t('Seafood', 'مأكولات بحرية'), demoTableToken: null },
      { id: 'rv-3', name: t('Cardamom Room', 'غرفة الهيل'), area: t('Downtown', 'وسط المدينة'), cuisine: t('Indian', 'هندي'), demoTableToken: null },
      { id: 'rv-4', name: t('Little Olive Café', 'مقهى الزيتونة الصغيرة'), area: t('Al Quoz', 'القوز'), cuisine: t('Café', 'مقهى'), demoTableToken: null },
      { id: 'rv-5', name: t('Night Market Noodles', 'نودلز سوق الليل'), area: t('Business Bay', 'الخليج التجاري'), cuisine: t('Asian', 'آسيوي'), demoTableToken: null },
      { id: 'rv-6', name: t('Dune & Date', 'كثيب وتمر'), area: t('Al Barsha', 'البرشاء'), cuisine: t('Emirati', 'إماراتي'), demoTableToken: null },
    ],
    offers: [
      { id: 'of-1', venueId: 'venue-demo', type: 'pct_off_bill', title: t('20% off your bill', 'خصم 20% على فاتورتك'), terms: t('Members only. Up to AED 150 off per visit. Not with other promotions.', 'للأعضاء فقط. خصم حتى 150 درهمًا لكل زيارة. لا يُجمع مع عروض أخرى.'), pctBp: 2000, maxDiscountMinor: 15_000, memberOnly: true, validTo: null, schedule: null },
      { id: 'of-2', venueId: 'venue-demo', type: 'voucher', title: t('Free kunafa with any main', 'كنافة مجانية مع أي طبق رئيسي'), terms: t('One per member. Show the voucher to your server.', 'واحدة لكل عضو. أظهر القسيمة للنادل.'), pctBp: null, maxDiscountMinor: null, memberOnly: false, validTo: new Date(now + 30 * day).toISOString(), schedule: null },
      { id: 'of-3', venueId: 'rv-2', type: 'pct_off_bill', title: t('25% off weekday lunch', 'خصم 25% على الغداء أيام الأسبوع'), terms: t('Monday to Friday, 12:00 to 17:00. Members only.', 'من الاثنين إلى الجمعة، من 12:00 إلى 17:00. للأعضاء فقط.'), pctBp: 2500, maxDiscountMinor: 20_000, memberOnly: true, validTo: null, schedule: { days: [1, 2, 3, 4, 5], from: '12:00', to: '17:00' } },
      { id: 'of-4', venueId: 'rv-3', type: 'pct_off_bill', title: t('15% off your bill', 'خصم 15% على فاتورتك'), terms: t('Members only.', 'للأعضاء فقط.'), pctBp: 1500, maxDiscountMinor: 10_000, memberOnly: true, validTo: null, schedule: null },
      { id: 'of-5', venueId: 'rv-4', type: 'voucher', title: t('Second coffee free', 'القهوة الثانية مجانًا'), terms: t('Before 11:00.', 'قبل الساعة 11:00.'), pctBp: null, maxDiscountMinor: null, memberOnly: false, validTo: new Date(now + 14 * day).toISOString(), schedule: { days: [0, 1, 2, 3, 4, 5, 6], from: '07:00', to: '11:00' } },
      { id: 'of-6', venueId: 'rv-5', type: 'pct_off_bill', title: t('20% off for members', 'خصم 20% للأعضاء'), terms: t('Dine-in only.', 'داخل المطعم فقط.'), pctBp: 2000, maxDiscountMinor: 12_000, memberOnly: true, validTo: null, schedule: null },
      { id: 'of-7', venueId: 'rv-6', type: 'pct_off_bill', title: t('10% off your bill', 'خصم 10% على فاتورتك'), terms: t('Members only.', 'للأعضاء فقط.'), pctBp: 1000, maxDiscountMinor: 8_000, memberOnly: true, validTo: null, schedule: null },
    ],
    vouchers: [],
    points: [{ id: 'pt-s1', dinerId: 'dn-1', delta: 120, reason: 'earn_payment', attemptId: null, key: 'seed-1', at: new Date(now - 5 * day).toISOString() }],
    checkouts: {},
  };
}
