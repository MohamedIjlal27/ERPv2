import { addDays, depositFor, dubaiDay, slots as slotsFor, type SlotBooking } from '@/core/booking';
import { ApiError, type BkBookInput, type BkClosure, type BkOffer, type BkPublicBooking, type BkResource, type BkService, type BkSetting, type BkStaff, type BkTimeOff, type Booking, type BookingApi, type BkWait } from '../types';
import { bookingHost, notifyChange } from './index';

// Same rules as the database functions (booking_*). Demo only: the "database" is this browser.
export interface BkDb { setting: BkSetting; resources: BkResource[]; services: Omit<BkService, 'upcoming'>[]; staff: BkStaff[]; timeOff: BkTimeOff[]; closures: BkClosure[]; bookings: (Booking & { block_start: string; block_end: string; idem: string | null })[]; wait: BkWait[]; offers: BkOffer[]; seq: number }
const rid = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const uid = (p: string) => `${p}-${rid().slice(0, 10)}`;
const live = ['confirmed', 'checked_in', 'completed'];

export function emptyBk(_now: Date): BkDb {
  const svc = (id: string, name: string, ar: string, dur: number, price: number, extra: Partial<BkService> = {}): Omit<BkService, 'upcoming'> => ({ id, name_en: name, name_ar: ar, description_en: '', duration_min: dur, buffer_before_min: 0, buffer_after_min: 10, price_fils: price, deposit_kind: 'none', deposit_value: 0, min_notice_min: 60, max_advance_days: 60, max_per_day: null, resource_id: null, is_public: true, active: true, color: '#2f6fb3', ...extra });
  const week = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_min: 540, end_min: 1020 }));
  return {
    setting: { slug: 'demo-clinic', enabled: true, title_en: 'Book an appointment', title_ar: 'احجز موعدًا', grid_min: 15, cutoff_hours: 4, grace_min: 15 },
    resources: [{ id: 'bkr-1', name: 'Treatment room', capacity: 1, active: true }],
    services: [svc('bks-1', 'Consultation', 'استشارة', 30, 15000), svc('bks-2', 'Deep clean', 'تنظيف عميق', 60, 30000, { deposit_kind: 'percent', deposit_value: 20, resource_id: 'bkr-1', color: '#b25e1a' })],
    staff: [{ id: 'bkt-1', name: 'Aisha', user_id: null, active: true, service_ids: ['bks-1', 'bks-2'], shifts: week }, { id: 'bkt-2', name: 'Bilal', user_id: null, active: true, service_ids: ['bks-1'], shifts: week }],
    timeOff: [], closures: [], bookings: [], wait: [], offers: [], seq: 0,
  };
}

const need = (a: 'read' | 'create' | 'edit') => { const h = bookingHost(); if (!h.can(a)) throw new ApiError('FORBIDDEN'); return h; };
const admin = () => { const h = bookingHost(); if (!h.isAdmin()) throw new ApiError('FORBIDDEN'); return h; };
const done = (h: { save: () => void }) => { h.save(); notifyChange(); };
const slotArgs = (bk: BkDb, serviceId: string, from: string, to: string, staffId: string | null | undefined, now = new Date()) => {
  const service = bk.services.find((s) => s.id === serviceId); if (!service) return null;
  return { service, staff: bk.staff, timeOff: bk.timeOff, closures: bk.closures.map((c) => c.day), bookings: bk.bookings as SlotBooking[], resource: bk.resources.find((r) => r.id === service.resource_id) ?? null, from, to, staffId: staffId ?? null, grid: bk.setting.grid_min, now };
};
const free = (bk: BkDb, serviceId: string, from: string, to: string, staffId?: string | null) => { const a = slotArgs(bk, serviceId, from, to, staffId); return a ? slotsFor(a) : []; };
const pageBk = (slug: string) => { const bk = bookingHost().bk; if (!bk.setting.enabled || bk.setting.slug !== slug.toLowerCase()) throw new ApiError('NOT_FOUND'); return bk; };
const byToken = (bk: BkDb, t: string) => { if (!/^[0-9a-f]{32}$/.test(t ?? '')) throw new ApiError('NOT_FOUND'); const b = bk.bookings.find((x) => x.manage_token === t); if (!b) throw new ApiError('NOT_FOUND'); return b; };
const pub = (bk: BkDb, b: Booking): BkPublicBooking => { const s = bk.services.find((x) => x.id === b.service_id)!; return { number: b.number, service: s.name_en, service_ar: s.name_ar, starts_at: b.starts_at, ends_at: b.ends_at, status: b.status, customer_name: b.customer_name, price_fils: b.price_fils, deposit_fils: b.deposit_fils, deposit_status: b.deposit_status, company: bookingHost().company, can_change: b.status === 'confirmed' && Date.parse(b.starts_at) > Date.now() + bk.setting.cutoff_hours * 3600000 }; };

function book(bk: BkDb, i: BkBookInput, channel: Booking['channel'], key: string | null): Booking {
  if (key) { const old = bk.bookings.find((b) => b.idem === key); if (old) return old; }
  if (!i.customer_name?.trim() || i.customer_name.length > 120) throw new ApiError('INVALID_INPUT', 'name');
  if (i.customer_email && !/^[^\s@]+@[^\s@]+$/.test(i.customer_email)) throw new ApiError('INVALID_INPUT', 'email');
  const s = bk.services.find((x) => x.id === i.service_id && x.active); if (!s) throw new ApiError('NOT_FOUND');
  const day = dubaiDay(i.starts_at); const cand = free(bk, s.id, day, day, i.staff_id).filter((x) => x.at === new Date(i.starts_at).toISOString());
  if (!cand.length) throw new ApiError('SLOT_UNAVAILABLE');
  const load = (id: string) => bk.bookings.filter((b) => b.staff_id === id && live.includes(b.status) && dubaiDay(b.starts_at) === day).length;
  const pick = [...cand].sort((a, b) => load(a.staff_id) - load(b.staff_id) || a.staff_id.localeCompare(b.staff_id))[0]!;
  const start = new Date(i.starts_at); const end = new Date(start.getTime() + s.duration_min * 60000); const dep = depositFor(s.deposit_kind, s.deposit_value, s.price_fils);
  bk.seq += 1; const b = { id: uid('bk'), number: `B-${new Date().getUTCFullYear()}-${String(bk.seq).padStart(6, '0')}`, service_id: s.id, staff_id: pick.staff_id, resource_id: s.resource_id, customer_name: i.customer_name.trim(), customer_phone: i.customer_phone?.trim() ?? '', customer_email: (i.customer_email ?? '').trim().toLowerCase(),
    starts_at: start.toISOString(), ends_at: end.toISOString(), block_start: new Date(start.getTime() - s.buffer_before_min * 60000).toISOString(), block_end: new Date(end.getTime() + s.buffer_after_min * 60000).toISOString(), status: 'confirmed' as const, channel, price_fils: s.price_fils, deposit_fils: dep, deposit_status: dep > 0 ? 'due' as const : 'none' as const,
    notes: (i.notes ?? '').slice(0, 1000), manage_token: rid(), cancel_reason: '', idem: key };
  bk.bookings.push(b); return b;
}
function offerFreed(bk: BkDb, b: Booking) {
  const s = bk.services.find((x) => x.id === b.service_id)!; if (Date.parse(b.starts_at) <= Date.now() + s.min_notice_min * 60000) return; const day = dubaiDay(b.starts_at);
  if (!free(bk, s.id, day, day, b.staff_id).some((x) => x.at === b.starts_at)) return;
  const week = Date.now() - 7 * 86400000;
  for (const w of bk.wait.filter((x) => x.status === 'waiting' && x.service_id === s.id && day >= x.from_date && day <= x.to_date).sort((a, c) => a.id.localeCompare(c.id)).filter((w) => bk.offers.filter((o) => bk.wait.find((y) => y.id === o.waitlist_id)?.customer_phone === w.customer_phone && Date.parse(o.expires_at) - 900000 > week).length < 3).slice(0, 3)) {
    bk.offers.push({ id: uid('bko'), waitlist_id: w.id, service_id: s.id, staff_id: b.staff_id, starts_at: b.starts_at, token: rid(), status: 'offered', expires_at: new Date(Date.now() + 900000).toISOString() });
  }
}
function move(bk: BkDb, b: Booking & { block_start: string; block_end: string }, start: string, staffId: string | null | undefined) {
  if (b.status !== 'confirmed') throw new ApiError('INVALID_STATE'); const s = bk.services.find((x) => x.id === b.service_id)!; const day = dubaiDay(start); const old = b.status; b.status = 'cancelled' as never;
  const cand = free(bk, s.id, day, day, staffId).filter((x) => x.at === new Date(start).toISOString()).sort((x, y) => Number(y.staff_id === b.staff_id) - Number(x.staff_id === b.staff_id));
  b.status = old; if (!cand.length) throw new ApiError('SLOT_UNAVAILABLE');
  const before = { ...b }; const st = new Date(start); const en = new Date(st.getTime() + s.duration_min * 60000);
  Object.assign(b, { staff_id: cand[0]!.staff_id, starts_at: st.toISOString(), ends_at: en.toISOString(), block_start: new Date(st.getTime() - s.buffer_before_min * 60000).toISOString(), block_end: new Date(en.getTime() + s.buffer_after_min * 60000).toISOString() }); offerFreed(bk, before);
}
const view = (b: Booking & { block_start?: string; block_end?: string; idem?: string | null }): Booking => { const { block_start: _a, block_end: _b, idem: _c, ...r } = b; return r as Booking; };
const sx = (v: number, lo: number, hi: number) => { if (!Number.isInteger(v) || v < lo || v > hi) throw new ApiError('INVALID_INPUT', 'values'); };

export const fakeBooking: BookingApi = {
  async me() { const h = bookingHost(); return { read: h.can('read'), create: h.can('create'), edit: h.can('edit'), admin: h.isAdmin() }; },
  async setting() { return structuredClone(need('read').bk.setting); },
  async saveSetting(s) {
    const h = admin(); const slug = (s.slug ?? '').trim().toLowerCase() || null; if (slug && !/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) throw new ApiError('INVALID_INPUT', 'slug'); if (s.enabled && !slug) throw new ApiError('INVALID_INPUT', 'slug');
    if (![5, 10, 15, 20, 30, 60].includes(s.grid_min)) throw new ApiError('INVALID_INPUT', 'values'); sx(s.cutoff_hours, 0, 168); sx(s.grace_min, 0, 240); h.bk.setting = { ...s, slug }; done(h);
  },
  async resources() { return structuredClone(need('read').bk.resources); },
  async saveResource(id, r) { const h = admin(); const name = r.name.trim(); if (!name || name.length > 80) throw new ApiError('INVALID_INPUT', 'name'); sx(r.capacity, 1, 50); const row = { id: id ?? uid('bkr'), name, capacity: r.capacity, active: r.active }; if (id) { const i = h.bk.resources.findIndex((x) => x.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); h.bk.resources[i] = row; } else h.bk.resources.push(row); done(h); return row.id; },
  async services() { const h = need('read'); return structuredClone(h.bk.services.map((s) => ({ ...s, upcoming: h.bk.bookings.filter((b) => b.service_id === s.id && b.status === 'confirmed' && Date.parse(b.starts_at) > Date.now()).length }))); },
  async saveService(id, s) {
    const h = admin(); const name = s.name_en.trim(); if (!name || name.length > 120) throw new ApiError('INVALID_INPUT', 'name'); if (!Number.isInteger(s.duration_min) || s.duration_min < 5 || s.duration_min > 480 || s.duration_min % 5) throw new ApiError('INVALID_INPUT', 'duration');
    for (const b of [s.buffer_before_min, s.buffer_after_min]) if (!Number.isInteger(b) || b < 0 || b > 120 || b % 5) throw new ApiError('INVALID_INPUT', 'buffer');
    sx(s.price_fils, 0, 100000000); sx(s.min_notice_min, 0, 20160); sx(s.max_advance_days, 1, 365); if (s.max_per_day !== null) sx(s.max_per_day, 1, 1000); if (s.deposit_kind === 'percent' && (s.deposit_value < 0 || s.deposit_value > 100)) throw new ApiError('INVALID_INPUT', 'deposit');
    if (s.resource_id && !h.bk.resources.some((r) => r.id === s.resource_id)) throw new ApiError('INVALID_INPUT', 'resource'); const row = { ...s, name_en: name, id: id ?? uid('bks') };
    if (id) { const i = h.bk.services.findIndex((x) => x.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); h.bk.services[i] = row; } else h.bk.services.push(row); h.audit(id ? 'update' : 'create', 'booking_service', row.id); done(h); return row.id;
  },
  async deleteService(id) { const h = admin(); if (!h.bk.services.some((s) => s.id === id)) throw new ApiError('NOT_FOUND'); if (h.bk.bookings.some((b) => b.service_id === id)) throw new ApiError('INVALID_STATE'); h.bk.services = h.bk.services.filter((s) => s.id !== id); h.bk.staff.forEach((t) => { t.service_ids = t.service_ids.filter((x) => x !== id); }); done(h); },
  async staff() { return structuredClone(need('read').bk.staff); },
  async saveStaff(id, s, serviceIds, shifts) {
    const h = admin(); const name = s.name.trim(); if (!name || name.length > 80) throw new ApiError('INVALID_INPUT', 'name'); if (serviceIds.some((x) => !h.bk.services.some((y) => y.id === x))) throw new ApiError('INVALID_INPUT', 'services');
    for (const x of shifts) { sx(x.weekday, 1, 7); sx(x.start_min, 0, 1439); sx(x.end_min, 1, 1440); if (x.end_min <= x.start_min) throw new ApiError('INVALID_INPUT', 'shifts'); }
    const row = { id: id ?? uid('bkt'), name, user_id: s.user_id, active: s.active, service_ids: [...new Set(serviceIds)], shifts: [...shifts].sort((a, b) => a.weekday - b.weekday || a.start_min - b.start_min) };
    if (id) { const i = h.bk.staff.findIndex((x) => x.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); h.bk.staff[i] = row; } else h.bk.staff.push(row); done(h); return row.id;
  },
  async timeOff() { return structuredClone(need('read').bk.timeOff); },
  async addTimeOff(staffId, from, to, reason) { const h = admin(); if (!h.bk.staff.some((s) => s.id === staffId)) throw new ApiError('NOT_FOUND'); if (!from || !to || to < from) throw new ApiError('INVALID_INPUT', 'dates'); const row = { id: uid('bko'), staff_id: staffId, from_date: from, to_date: to, reason: reason.slice(0, 200) }; h.bk.timeOff.push(row); done(h); return row.id; },
  async deleteTimeOff(id) { const h = admin(); if (!h.bk.timeOff.some((o) => o.id === id)) throw new ApiError('NOT_FOUND'); h.bk.timeOff = h.bk.timeOff.filter((o) => o.id !== id); done(h); },
  async closures() { return structuredClone(need('read').bk.closures.sort((a, b) => a.day.localeCompare(b.day))); },
  async setClosure(day, reason, closed) { const h = admin(); if (!day) throw new ApiError('INVALID_INPUT', 'day'); h.bk.closures = h.bk.closures.filter((c) => c.day !== day); if (closed) h.bk.closures.push({ id: uid('bkc'), day, reason: reason.slice(0, 200) }); done(h); },
  async slots(serviceId, from, to, staffId) { const h = need('read'); if (to < from || addDays(from, 31) < to) throw new ApiError('INVALID_INPUT', 'range'); return free(h.bk, serviceId, from, to, staffId).map((x) => ({ at: x.at, staff_id: x.staff_id })).sort((a, b) => a.at.localeCompare(b.at) || a.staff_id.localeCompare(b.staff_id)); },
  async list() { return structuredClone(need('read').bk.bookings.map(view).sort((a, b) => a.starts_at.localeCompare(b.starts_at))); },
  async create(i) { const h = need('create'); const b = book(h.bk, i, 'staff', i.idempotency_key || null); done(h); return b.id; },
  async cancel(id, reason) { const h = need('create'); const b = h.bk.bookings.find((x) => x.id === id); if (!b) throw new ApiError('NOT_FOUND'); if (b.status !== 'confirmed') throw new ApiError('INVALID_STATE'); const was = { ...b }; Object.assign(b, { status: 'cancelled', cancel_reason: reason.slice(0, 300) }); offerFreed(h.bk, was); done(h); },
  async reschedule(id, start, staffId) { const h = need('create'); const b = h.bk.bookings.find((x) => x.id === id); if (!b) throw new ApiError('NOT_FOUND'); move(h.bk, b, start, staffId); done(h); },
  async checkIn(id) { const h = need('edit'); const b = h.bk.bookings.find((x) => x.id === id); if (!b) throw new ApiError('NOT_FOUND'); if (b.status !== 'confirmed') throw new ApiError('INVALID_STATE'); b.status = 'checked_in'; done(h); },
  async complete(id) { const h = need('edit'); const b = h.bk.bookings.find((x) => x.id === id); if (!b) throw new ApiError('NOT_FOUND'); if (!['confirmed', 'checked_in'].includes(b.status)) throw new ApiError('INVALID_STATE'); b.status = 'completed'; done(h); },
  async noShow(id) { const h = need('edit'); const b = h.bk.bookings.find((x) => x.id === id); if (!b) throw new ApiError('NOT_FOUND'); if (b.status !== 'confirmed') throw new ApiError('INVALID_STATE'); if (Date.parse(b.starts_at) + h.bk.setting.grace_min * 60000 > Date.now()) throw new ApiError('TOO_EARLY'); b.status = 'no_show'; done(h); },
  async depositPaid(id) { const h = need('edit'); const b = h.bk.bookings.find((x) => x.id === id); if (!b) throw new ApiError('NOT_FOUND'); if (b.deposit_status !== 'due') throw new ApiError('INVALID_STATE'); b.deposit_status = 'paid'; done(h); },
  async waitlist() { return structuredClone(need('read').bk.wait); },
  async offers() { const h = need('read'); return structuredClone(h.bk.offers.map((o) => ({ ...o, status: o.status === 'offered' && Date.parse(o.expires_at) < Date.now() ? 'expired' as const : o.status }))); },
  async removeWaiting(id) { const h = need('edit'); const w = h.bk.wait.find((x) => x.id === id && x.status === 'waiting'); if (!w) throw new ApiError('NOT_FOUND'); w.status = 'removed'; done(h); },
  async runReminders() { const h = admin(); const now = Date.now(); let n = 0; for (const b of h.bk.bookings) if (b.status === 'confirmed' && b.customer_email) { const t = Date.parse(b.starts_at); if (t > now && t <= now + 86400000) n += 1; } h.bk.offers.forEach((o) => { if (o.status === 'offered' && Date.parse(o.expires_at) < now) o.status = 'expired'; }); const today = dubaiDay(new Date()); h.bk.wait.forEach((w) => { if (w.status === 'waiting' && w.to_date < today) w.status = 'expired'; }); done(h); return n; },
  async catalog(slug) { const bk = pageBk(slug); return { title_en: bk.setting.title_en, title_ar: bk.setting.title_ar, company: bookingHost().company, services: bk.services.filter((s) => s.active && s.is_public && bk.staff.some((t) => t.active && t.service_ids.includes(s.id))).sort((a, b) => a.name_en.localeCompare(b.name_en)).map((s) => ({ id: s.id, name_en: s.name_en, name_ar: s.name_ar, description_en: s.description_en, duration_min: s.duration_min, price_fils: s.price_fils, deposit_kind: s.deposit_kind, deposit_value: s.deposit_value })) }; },
  async publicSlots(slug, serviceId, from, to) { const bk = pageBk(slug); if (!bk.services.some((s) => s.id === serviceId && s.active && s.is_public)) throw new ApiError('NOT_FOUND'); if (to < from || addDays(from, 31) < to) throw new ApiError('INVALID_INPUT', 'range'); return [...new Set(free(bk, serviceId, from, to).map((x) => x.at))].sort(); },
  async publicCreate(slug, i) { const bk = pageBk(slug); if (!bk.services.some((s) => s.id === i.service_id && s.active && s.is_public)) throw new ApiError('NOT_FOUND'); if (!i.customer_phone?.trim() && !i.customer_email?.trim()) throw new ApiError('INVALID_INPUT', 'contact'); const b = book(bk, i, 'web', i.idempotency_key || null); bookingHost().save(); notifyChange(); return { ...pub(bk, b), token: b.manage_token }; },
  async manageSlots(token, from, to) { const bk = bookingHost().bk; const b = byToken(bk, token); if (to < from || addDays(from, 31) < to) throw new ApiError('INVALID_INPUT', 'range'); return [...new Set(free(bk, b.service_id, from, to).map((x) => x.at))].sort(); },
  async publicView(token) { const bk = bookingHost().bk; return pub(bk, byToken(bk, token)); },
  async publicCancel(token) { const h = bookingHost(); const b = byToken(h.bk, token); if (b.status !== 'confirmed') throw new ApiError('INVALID_STATE'); if (!pub(h.bk, b).can_change) throw new ApiError('CUTOFF_PASSED'); const was = { ...b }; Object.assign(b, { status: 'cancelled', cancel_reason: 'cancelled by customer' }); offerFreed(h.bk, was); done(h); },
  async publicReschedule(token, start) { const h = bookingHost(); const b = byToken(h.bk, token); if (b.status !== 'confirmed') throw new ApiError('INVALID_STATE'); if (!pub(h.bk, b).can_change) throw new ApiError('CUTOFF_PASSED'); move(h.bk, b, start, null); done(h); },
  async joinWaitlist(slug, i) {
    const bk = pageBk(slug); if (!bk.services.some((s) => s.id === i.service_id && s.active && s.is_public)) throw new ApiError('NOT_FOUND'); if (!i.customer_phone?.trim() && !i.customer_email?.trim()) throw new ApiError('INVALID_INPUT', 'contact');
    if (!i.customer_name?.trim() || !i.from_date || !i.to_date || i.to_date < i.from_date) throw new ApiError('INVALID_INPUT', 'values'); const phone = i.customer_phone?.trim() ?? ''; const email = (i.customer_email ?? '').trim().toLowerCase();
    if (bk.wait.filter((w) => w.status === 'waiting' && w.customer_phone === phone && w.customer_email === email).length >= 5) throw new ApiError('TOO_MANY');
    const row: BkWait = { id: uid('bkw'), service_id: i.service_id, customer_name: i.customer_name.trim(), customer_phone: phone, customer_email: email, from_date: i.from_date, to_date: i.to_date, status: 'waiting' }; bk.wait.push(row); bookingHost().save(); notifyChange(); return row.id;
  },
  async offerView(token) { const bk = bookingHost().bk; if (!/^[0-9a-f]{32}$/.test(token ?? '')) throw new ApiError('NOT_FOUND'); const o = bk.offers.find((x) => x.token === token); if (!o) throw new ApiError('NOT_FOUND'); return { service: bk.services.find((s) => s.id === o.service_id)!.name_en, starts_at: o.starts_at, status: o.status === 'offered' && Date.parse(o.expires_at) < Date.now() ? 'expired' : o.status, expires_at: o.expires_at, company: bookingHost().company }; },
  async offerAccept(token) {
    const h = bookingHost(); const bk = h.bk; if (!/^[0-9a-f]{32}$/.test(token ?? '')) throw new ApiError('NOT_FOUND'); const o = bk.offers.find((x) => x.token === token); if (!o) throw new ApiError('NOT_FOUND');
    if (o.status === 'accepted') throw new ApiError('ALREADY_ACCEPTED'); if (o.status !== 'offered' || Date.parse(o.expires_at) < Date.now()) throw new ApiError('OFFER_GONE'); const w = bk.wait.find((x) => x.id === o.waitlist_id)!;
    let b: Booking; try { b = book(bk, { service_id: o.service_id, staff_id: o.staff_id, starts_at: o.starts_at, customer_name: w.customer_name, customer_phone: w.customer_phone, customer_email: w.customer_email }, 'waitlist', `offer-${o.id}`); } catch (e) { if (e instanceof ApiError && e.code === 'SLOT_UNAVAILABLE') { o.status = 'gone'; done(h); throw new ApiError('OFFER_GONE'); } throw e; }
    o.status = 'accepted'; bk.offers.forEach((x) => { if (x.status === 'offered' && x.staff_id === o.staff_id && x.starts_at === o.starts_at) x.status = 'gone'; }); w.status = 'booked'; done(h); return { ...pub(bk, b), token: b.manage_token };
  },
};
