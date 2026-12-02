import { mulBp, PayError } from '@app/core';
import type { ConsentPurpose, ConsentState, DinerApi, DinerProfile, MemberDiscount, RewardVenue, VoucherRow, WalletRow } from '../types';
import { PLAN_PRICE_MINOR, POLICY_VERSION, TRIAL_DAYS, phoneHash, type DinerDb } from './rewards-seed';
import { read, subscribe, tx, type FakeDb } from './store';

const KEY = 'fake-diner-session';
const day = 86_400_000;
const wait = (ms = 150 + Math.random() * 150) => new Promise((r) => setTimeout(r, ms));
const PURPOSES: ConsentPurpose[] = ['service', 'marketing', 'analytics', 'partner_sharing'];

let cachedId: string | null | undefined;
function sessionId(): string | null {
  if (cachedId !== undefined) return cachedId;
  try {
    cachedId = typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null;
  } catch {
    cachedId = null;
  }
  return cachedId;
}
function setSessionId(id: string | null) {
  cachedId = id;
  try {
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* in-memory only */
  }
}

/** Trials and paid periods roll over lazily on read (the real backend uses PSP subscription webhooks). */
function settle(d: DinerDb) {
  const s = d.sub;
  if (!s) return;
  const now = Date.now();
  if (s.status === 'trialing' && s.trialEnd && Date.parse(s.trialEnd) < now) {
    if (s.cancelAtPeriodEnd) s.status = 'expired';
    else { s.status = 'active'; s.lastChargeAt = s.trialEnd; s.periodEnd = new Date(Date.parse(s.trialEnd) + 30 * day).toISOString(); }
  } else if (s.status === 'active' && Date.parse(s.periodEnd) < now) {
    if (s.cancelAtPeriodEnd) s.status = 'expired';
    else { s.lastChargeAt = s.periodEnd; s.periodEnd = new Date(Date.parse(s.periodEnd) + 30 * day).toISOString(); }
  }
}

/** F8: is the offer valid right now, in Dubai time? */
export function validNow(o: { schedule: { days: number[]; from: string; to: string } | null; validTo: string | null }, at = new Date()): boolean {
  if (o.validTo && Date.parse(o.validTo) < at.getTime()) return false;
  if (!o.schedule) return true;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(at);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')?.value ?? '');
  const hm = `${parts.find((p) => p.type === 'hour')?.value ?? '00'}:${parts.find((p) => p.type === 'minute')?.value ?? '00'}`;
  return o.schedule.days.includes(wd) && hm >= o.schedule.from && hm < o.schedule.to;
}

/** F4: spendable points; earned points last 12 months. */
export function pointsBalance(db: FakeDb, dinerId: string): number {
  const cutoff = Date.now() - 365 * day;
  return Math.max(0, db.rewards.points.filter((p) => p.dinerId === dinerId && (p.delta < 0 || Date.parse(p.at) >= cutoff)).reduce((s, p) => s + p.delta, 0));
}

const isMember = (d: DinerDb | undefined) => !!d?.sub && (d.sub.status === 'trialing' || d.sub.status === 'active');

function profile(db: FakeDb, d: DinerDb): DinerProfile {
  settle(d);
  const pts = pointsBalance(db, d.id);
  const saved = Object.values(db.attempts).filter((a) => a.dinerId === d.id && a.status === 'captured').reduce((s, a) => s + a.discountMinor, 0);
  return { id: d.id, name: d.name, phone: d.phone, subscription: d.sub ? { ...d.sub } : null, isMember: isMember(d), points: pts, savedMinor: saved, trialUsed: db.rewards.trialPhones.includes(phoneHash(d.phone)) };
}

function me(db: FakeDb): DinerDb {
  const id = sessionId();
  const d = db.rewards.diners.find((x) => x.id === id && !x.deletedAt);
  if (!d) throw new PayError('FORBIDDEN', { reason: 'signed_out' });
  return d;
}

function venues(db: FakeDb): RewardVenue[] {
  return db.rewards.venues.map((v) => {
    const offers = db.rewards.offers.filter((o) => o.venueId === v.id && (!o.validTo || Date.parse(o.validTo) > Date.now())).map((o) => ({ ...o, validNow: validNow(o) }));
    const best = offers.filter((o) => o.type === 'pct_off_bill').sort((a, b) => (b.pctBp ?? 0) - (a.pctBp ?? 0))[0] ?? offers[0];
    return { ...v, offers, bestOffer: best?.title ?? null };
  });
}

/** Venue-funded member discount, computed on the server from the signed-in diner. Exported for reserve(). */
export function computeMemberDiscount(db: FakeDb, venueId: string, shareMinor: number): MemberDiscount {
  const id = sessionId();
  const d = db.rewards.diners.find((x) => x.id === id && !x.deletedAt);
  if (!d) return { eligible: false, reason: 'signed_out', discountMinor: 0, offerTitle: null, pointsBalance: 0 };
  settle(d);
  const balance = pointsBalance(db, d.id);
  if (!isMember(d)) return { eligible: false, reason: 'not_member', discountMinor: 0, offerTitle: null, pointsBalance: balance };
  const all = db.rewards.offers.filter((o) => o.venueId === venueId && o.type === 'pct_off_bill' && o.pctBp).sort((a, b) => (b.pctBp ?? 0) - (a.pctBp ?? 0));
  if (!all.length) return { eligible: false, reason: 'no_offer', discountMinor: 0, offerTitle: null, pointsBalance: balance };
  const offer = all.find((o) => validNow(o));
  if (!offer) return { eligible: false, reason: 'not_now', discountMinor: 0, offerTitle: all[0]!.title, pointsBalance: balance };
  // never discount the whole share (amount must stay positive); cap per offer
  const raw = Math.min(mulBp(shareMinor, offer.pctBp ?? 0), offer.maxDiscountMinor ?? Number.MAX_SAFE_INTEGER, Math.max(0, shareMinor - 100));
  return { eligible: raw > 0, reason: 'ok', discountMinor: raw, offerTitle: offer.title, pointsBalance: balance };
}

export function currentDinerId(): string | null {
  return sessionId();
}

export const fakeRewards: DinerApi = {
  planPriceMinor: PLAN_PRICE_MINOR,
  trialDays: TRIAL_DAYS,
  policyVersion: POLICY_VERSION,

  demoDiners() {
    return read((db) => db.rewards.diners.filter((d) => !d.deletedAt).map((d) => ({ id: d.id, name: d.name, member: isMember(d) })));
  },

  session() {
    return read((db) => {
      const d = db.rewards.diners.find((x) => x.id === sessionId() && !x.deletedAt);
      return d ? profile(db, d) : null;
    });
  },

  subscribe,

  async signUp({ name, phone, consents }) {
    if (!consents.service) throw new PayError('BELOW_MINIMUM', { field: 'consent.service' });
    if (name.trim().length < 2 || phone.replace(/\D/g, '').length < 9) throw new PayError('BELOW_MINIMUM');
    await wait();
    const p = await tx((db) => {
      const existing = db.rewards.diners.find((d) => d.phone.replace(/\D/g, '') === phone.replace(/\D/g, '') && !d.deletedAt);
      if (existing) return existing;
      const d: DinerDb = { id: `dn-${++db.seq}`, name: name.trim(), phone, deletedAt: null, sub: null };
      db.rewards.diners.push(d);
      const at = new Date().toISOString();
      PURPOSES.forEach((pp) => db.rewards.consents.push({ dinerId: d.id, purpose: pp, granted: !!consents[pp], policyVersion: POLICY_VERSION, source: 'app_onboarding', at }));
      return d;
    });
    setSessionId(p.id);
    return read((db) => profile(db, db.rewards.diners.find((d) => d.id === p.id)!));
  },

  async signIn(dinerId) {
    await wait();
    const p = read((db) => {
      const d = db.rewards.diners.find((x) => x.id === dinerId && !x.deletedAt);
      if (!d) throw new PayError('NOT_FOUND');
      return profile(db, d);
    });
    setSessionId(p.id);
    return p;
  },

  async signOut() {
    setSessionId(null);
  },

  async me() {
    await wait(80);
    return tx((db) => profile(db, me(db)));
  },

  async startTrial(returnPath) {
    await wait();
    return tx((db) => {
      const d = me(db);
      if (isMember(d)) throw new PayError('BILL_NOT_PAYABLE', { reason: 'already_member' });
      if (db.rewards.trialPhones.includes(phoneHash(d.phone))) throw new PayError('BILL_NOT_PAYABLE', { reason: 'trial_used' });
      const sid = `cs-${++db.seq}`;
      db.rewards.checkouts[sid] = { dinerId: d.id, kind: 'trial', returnPath };
      // Real: PSP hosted subscription checkout (card saved, AED 0 today, renews after the trial).
      return { redirectUrl: `/dev/fake-checkout?session=${sid}&return=${encodeURIComponent(returnPath)}` };
    });
  },

  async completeCheckout(sessionId, approved) {
    await wait();
    return tx((db) => {
      const c = db.rewards.checkouts[sessionId];
      const d = c ? db.rewards.diners.find((x) => x.id === c.dinerId) : undefined;
      if (!c || !d) throw new PayError('NOT_FOUND');
      delete db.rewards.checkouts[sessionId]; // single use (webhook dedupe stand-in)
      if (approved && !db.rewards.trialPhones.includes(phoneHash(d.phone))) {
        const end = new Date(Date.now() + TRIAL_DAYS * day).toISOString();
        d.sub = { status: 'trialing', plan: 'monthly', priceMinor: PLAN_PRICE_MINOR, trialEnd: end, periodEnd: end, cancelAtPeriodEnd: false, lastChargeAt: null, lastRefundAt: null };
        db.rewards.trialPhones.push(phoneHash(d.phone));
      }
      return profile(db, d);
    });
  },

  async cancelSubscription() {
    await wait();
    return tx((db) => {
      const d = me(db);
      if (!d.sub || !isMember(d)) throw new PayError('NOT_FOUND');
      // F3: no cancellation fee, ever. Cancelled within 48 h of a charge -> full refund and it ends now;
      // otherwise benefits continue until the end of the paid/trial period.
      if (d.sub.lastChargeAt && Date.now() - Date.parse(d.sub.lastChargeAt) < 48 * 3_600_000) {
        d.sub.status = 'cancelled';
        d.sub.lastRefundAt = new Date().toISOString();
        d.sub.periodEnd = d.sub.lastRefundAt;
      }
      d.sub.cancelAtPeriodEnd = true;
      return profile(db, d);
    });
  },

  async resumeSubscription() {
    await wait();
    return tx((db) => {
      const d = me(db);
      if (!d.sub || !isMember(d)) throw new PayError('NOT_FOUND');
      d.sub.cancelAtPeriodEnd = false;
      return profile(db, d);
      // (a refunded subscription has status 'cancelled', so isMember() is false and resume is refused above)
    });
  },

  async discover({ q }) {
    await wait();
    return read((db) => {
      const needle = q?.trim().toLowerCase();
      return venues(db).filter((v) => !needle || [v.name.en, v.name.ar ?? '', v.cuisine.en, v.area.en, v.cuisine.ar ?? '', v.area.ar ?? ''].some((s) => s.toLowerCase().includes(needle)));
    });
  },

  async venue(id) {
    await wait();
    return read((db) => {
      const v = venues(db).find((x) => x.id === id);
      if (!v) throw new PayError('NOT_FOUND');
      return v;
    });
  },

  async claimVoucher(offerId) {
    await wait();
    return tx((db) => {
      const d = me(db);
      const raw = db.rewards.offers.find((o) => o.id === offerId && o.type === 'voucher');
      const offer = raw ? { ...raw, validNow: validNow(raw) } : undefined;
      if (!offer) throw new PayError('NOT_FOUND');
      if (offer.memberOnly && !isMember(d)) throw new PayError('FORBIDDEN', { reason: 'members_only' });
      const existing = db.rewards.vouchers.find((v) => v.offerId === offerId && v.dinerId === d.id);
      const row = existing ?? { id: `vc-${++db.seq}`, offerId, dinerId: d.id, claimedAt: new Date().toISOString(), redeemedAt: null };
      if (!existing) db.rewards.vouchers.push(row);
      const venue = db.rewards.venues.find((v) => v.id === offer.venueId)!;
      return { id: row.id, offer, venueName: venue.name, claimedAt: row.claimedAt, status: row.redeemedAt ? 'redeemed' : 'active' } satisfies VoucherRow;
    });
  },

  async vouchers() {
    await wait();
    return read((db) => {
      const d = me(db);
      return db.rewards.vouchers.filter((v) => v.dinerId === d.id).map((v) => {
        const raw = db.rewards.offers.find((o) => o.id === v.offerId)!;
        const offer = { ...raw, validNow: validNow(raw) };
        const expired = !!offer.validTo && Date.parse(offer.validTo) < Date.now();
        return { id: v.id, offer, venueName: db.rewards.venues.find((x) => x.id === offer.venueId)!.name, claimedAt: v.claimedAt, status: v.redeemedAt ? 'redeemed' : expired ? 'expired' : 'active' } satisfies VoucherRow;
      });
    });
  },

  async wallet() {
    await wait();
    return read((db) => {
      const d = me(db);
      const venueName = db.rewards.venues.find((v) => v.id === db.venue.id)?.name ?? db.venue.name;
      const pays: WalletRow[] = Object.values(db.attempts).filter((a) => a.dinerId === d.id && a.status === 'captured').map((a) => ({
        id: a.id, at: a.capturedAt ?? a.createdAt, venueName, kind: 'payment', amountMinor: a.amountMinor, discountMinor: a.discountMinor,
        points: db.rewards.points.find((p) => p.key === `earn:${a.id}`)?.delta ?? 0,
      }));
      const other: WalletRow[] = db.rewards.points.filter((p) => p.dinerId === d.id && !p.attemptId).map((p) => ({ id: p.id, at: p.at, venueName, kind: 'points_earned', amountMinor: 0, discountMinor: 0, points: p.delta }));
      return [...pays, ...other].sort((a, b) => b.at.localeCompare(a.at));
    });
  },

  async consents() {
    await wait(80);
    return read((db) => {
      const d = me(db);
      return PURPOSES.map((p): ConsentState => {
        const last = db.rewards.consents.filter((c) => c.dinerId === d.id && c.purpose === p).at(-1); // append-only: last row wins
        return { purpose: p, granted: last?.granted ?? false, at: last?.at ?? null, policyVersion: last?.policyVersion ?? POLICY_VERSION };
      });
    });
  },

  async setConsent(purpose, granted) {
    await tx((db) => {
      const d = me(db);
      db.rewards.consents.push({ dinerId: d.id, purpose, granted, policyVersion: POLICY_VERSION, source: 'settings', at: new Date().toISOString() }); // append-only history
    });
  },

  async exportData() {
    await wait();
    return read((db) => {
      const d = me(db);
      return JSON.stringify({
        exportedAt: new Date().toISOString(),
        profile: { name: d.name, phone: d.phone },
        subscription: d.sub,
        consents: db.rewards.consents.filter((c) => c.dinerId === d.id),
        vouchers: db.rewards.vouchers.filter((v) => v.dinerId === d.id),
        points: db.rewards.points.filter((p) => p.dinerId === d.id),
        payments: Object.values(db.attempts).filter((a) => a.dinerId === d.id).map((a) => ({ id: a.id, at: a.capturedAt, amountMinor: a.amountMinor, discountMinor: a.discountMinor, receiptNo: a.receiptNo })),
      }, null, 2);
    });
  },

  async deleteAccount() {
    await wait();
    await tx((db) => {
      const d = me(db);
      // soft delete now, PII purge job later; payments stay for the venue's tax records but lose the link to the person
      d.deletedAt = new Date().toISOString();
      if (d.sub && isMember(d)) d.sub.cancelAtPeriodEnd = true;
      d.name = 'Deleted member';
      d.phone = `deleted-${d.id}`;
      Object.values(db.attempts).forEach((a) => { if (a.dinerId === d.id) a.dinerId = null; });
    });
    setSessionId(null);
  },

  async memberDiscount(venueId, shareMinor) {
    await wait(80);
    return read((db) => computeMemberDiscount(db, venueId, shareMinor));
  },
};
