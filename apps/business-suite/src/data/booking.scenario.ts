import { expect } from 'vitest';
import { addDays, dubaiDay, toUtc } from '@/core/booking';
import type { DataApi } from './types';

/** One story run against every data layer (demo store, stand-in database, HTTP server): setup, public booking, double-booking, waitlist offer, change and cancel by link. */
export async function bookingScenario(api: DataApi, as: (who: 'admin' | 'rep') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  const b = api.booking; await as('rep');
  expect(await code(b.saveService(null, svcInput('Nope')))).toBe('FORBIDDEN'); expect(await code(b.create({ service_id: 'x', starts_at: new Date().toISOString(), customer_name: 'A' }))).toBe('FORBIDDEN');
  await as('admin'); await b.saveSetting({ slug: 'scenario-clinic', enabled: true, title_en: 'Book', title_ar: 'احجز', grid_min: 15, cutoff_hours: 4, grace_min: 15 });
  expect(await code(b.saveSetting({ slug: 'Bad Slug!', enabled: true, title_en: '', title_ar: '', grid_min: 15, cutoff_hours: 4, grace_min: 15 }))).toBe('INVALID_INPUT'); expect(await code(b.saveService(null, { ...svcInput('Bad'), duration_min: 33 }))).toBe('INVALID_INPUT');
  const room = await b.saveResource(null, { name: 'Scenario room', capacity: 1, active: true }); const svc = await b.saveService(null, { ...svcInput('Scenario treatment'), resource_id: room, deposit_kind: 'percent', deposit_value: 20 });
  const staff = await b.saveStaff(null, { name: 'Scenario Aisha', user_id: null, active: true }, [svc], [{ weekday: 1, start_min: 540, end_min: 720 }]); expect(await code(b.saveStaff(null, { name: 'Z', user_id: null, active: true }, [svc], [{ weekday: 1, start_min: 600, end_min: 600 }]))).toBe('INVALID_INPUT');
  let day = dubaiDay(new Date(Date.now() + 7 * 86400000)); while (new Date(`${day}T00:00:00Z`).getUTCDay() !== 1) day = addDays(day, 1);
  const at = (min: number) => toUtc(day, min).toISOString(); const all = await b.slots(svc, day, day); expect(new Set(all.map((s) => s.at)).size).toBe(11); expect(all[0]!.staff_id).toBe(staff);
  const pubSlots = await b.publicSlots('scenario-clinic', svc, day, day); expect(pubSlots).toHaveLength(11); expect(await code(b.publicSlots('nope', svc, day, day))).toBe('NOT_FOUND');
  expect((await b.catalog('scenario-clinic')).services.some((s) => s.id === svc)).toBe(true);
  const made = await b.publicCreate('scenario-clinic', { service_id: svc, starts_at: at(540), customer_name: 'Layla', customer_phone: '0501234567', customer_email: 'layla@example.ae', idempotency_key: 'scn-1' });
  expect([made.status, made.price_fils, made.deposit_fils, made.number.startsWith('B-')]).toEqual(['confirmed', 10000, 2000, true]); expect((await b.publicCreate('scenario-clinic', { service_id: svc, starts_at: at(540), customer_name: 'Layla', customer_phone: '0501234567', idempotency_key: 'scn-1' })).number).toBe(made.number);
  expect(await code(b.publicCreate('scenario-clinic', { service_id: svc, starts_at: at(555), customer_name: 'Other', customer_phone: '1' }))).toBe('SLOT_UNAVAILABLE'); expect(await code(b.publicCreate('scenario-clinic', { service_id: svc, starts_at: at(600), customer_name: 'No contact' }))).toBe('INVALID_INPUT');
  expect((await b.publicSlots('scenario-clinic', svc, day, day)).includes(at(540))).toBe(false);
  const mine = (await b.list()).find((x) => x.number === made.number)!; expect([mine.channel, mine.deposit_status]).toEqual(['web', 'due']); await b.depositPaid(mine.id); expect(await code(b.noShow(mine.id))).toBe('TOO_EARLY');
  await b.joinWaitlist('scenario-clinic', { service_id: svc, customer_name: 'Noor', customer_email: 'noor@example.ae', from_date: day, to_date: day }); expect(await code(b.joinWaitlist('scenario-clinic', { service_id: svc, customer_name: 'N' } as never))).toBe('INVALID_INPUT');
  await b.cancel(mine.id, 'asked'); expect(await code(b.cancel(mine.id, ''))).toBe('INVALID_STATE'); const offer = (await b.offers()).find((o) => o.status === 'offered' && o.service_id === svc)!; expect(offer).toBeTruthy(); expect((await b.offerView(offer.token)).status).toBe('offered');
  const taken = await b.offerAccept(offer.token); expect(taken.status).toBe('confirmed'); expect(await code(b.offerAccept(offer.token))).toBe('ALREADY_ACCEPTED'); expect((await b.publicView(taken.token!)).can_change).toBe(true);
  expect((await b.manageSlots(taken.token!, day, day)).length).toBeGreaterThan(0); await b.publicReschedule(taken.token!, at(600)); expect((await b.publicView(taken.token!)).starts_at).toBe(at(600)); await b.publicCancel(taken.token!); expect((await b.publicView(taken.token!)).status).toBe('cancelled'); expect(await code(b.publicView('zzz'))).toBe('NOT_FOUND');
  await b.setClosure(day, 'Holiday', true); expect(await b.slots(svc, day, day)).toHaveLength(0); await b.setClosure(day, '', false); expect((await b.slots(svc, day, day)).length).toBeGreaterThan(0);
  expect(await code(b.deleteService(svc))).toBe('INVALID_STATE');
}
const svcInput = (name: string) => ({ name_en: name, name_ar: '', description_en: '', duration_min: 30, buffer_before_min: 0, buffer_after_min: 15, price_fils: 10000, deposit_kind: 'none' as const, deposit_value: 0, min_notice_min: 60, max_advance_days: 60, max_per_day: null, resource_id: null, is_public: true, active: true, color: '#2f6fb3' });
