import { describe, expect, it } from 'vitest';
import { addDays, depositFor, dubaiDay, isoDow, slots, toUtc, type SlotInput } from './booking';

const base = (p: Partial<SlotInput> = {}): SlotInput => ({
  service: { id: 's', duration_min: 30, buffer_before_min: 0, buffer_after_min: 15, min_notice_min: 60, max_advance_days: 60, max_per_day: null, resource_id: null, active: true },
  staff: [{ id: 'a', active: true, service_ids: ['s'], shifts: [{ weekday: 1, start_min: 540, end_min: 720 }] }, { id: 'b', active: true, service_ids: ['s'], shifts: [{ weekday: 1, start_min: 540, end_min: 720 }] }],
  timeOff: [], closures: [], bookings: [], resource: null, from: '2027-01-04', to: '2027-01-04', grid: 15, now: new Date('2026-12-20T00:00:00Z'), ...p,
});
describe('slots', () => {
  it('dates: Dubai is UTC+4, 2027-01-04 is a Monday', () => {
    expect(isoDow('2027-01-04')).toBe(1); expect(toUtc('2027-01-04', 540).toISOString()).toBe('2027-01-04T05:00:00.000Z'); expect(dubaiDay('2027-01-03T21:00:00Z')).toBe('2027-01-04'); expect(addDays('2027-01-31', 1)).toBe('2027-02-01');
  });
  it('a 3 hour shift on a 15 minute grid gives 11 starts per person', () => { expect(slots(base()).filter((x) => x.staff_id === 'a')).toHaveLength(11); });
  it('a booking blocks its time and its clean-up buffer for that person only', () => {
    const b = { staff_id: 'a', resource_id: null, service_id: 's', status: 'confirmed', starts_at: '2027-01-04T05:00:00Z', block_start: '2027-01-04T05:00:00Z', block_end: '2027-01-04T05:45:00Z' };
    const r = slots(base({ bookings: [b] })); expect(r.filter((x) => x.staff_id === 'a')[0]!.at).toBe('2027-01-04T05:45:00.000Z'); expect(r.filter((x) => x.staff_id === 'b')).toHaveLength(11);
    expect(slots(base({ bookings: [{ ...b, status: 'cancelled' }] })).filter((x) => x.staff_id === 'a')).toHaveLength(11);
  });
  it('time off, closures, notice and the room limit remove slots', () => {
    expect(slots(base({ timeOff: [{ staff_id: 'a', from_date: '2027-01-04', to_date: '2027-01-04' }] })).every((x) => x.staff_id === 'b')).toBe(true);
    expect(slots(base({ closures: ['2027-01-04'] }))).toHaveLength(0); expect(slots(base({ now: new Date('2027-01-04T05:00:00Z') })).length).toBeLessThan(22);
    const b = { staff_id: 'a', resource_id: 'r', service_id: 's', status: 'confirmed', starts_at: '2027-01-04T05:00:00Z', block_start: '2027-01-04T05:00:00Z', block_end: '2027-01-04T05:45:00Z' };
    const room = slots(base({ service: { ...base().service, resource_id: 'r' }, resource: { capacity: 1, active: true }, bookings: [b] })); expect(room.some((x) => x.at === '2027-01-04T05:15:00.000Z')).toBe(false); expect(room.some((x) => x.at === '2027-01-04T05:45:00.000Z')).toBe(true);
  });
  it('deposits', () => { expect(depositFor('percent', 20, 10000)).toBe(2000); expect(depositFor('fixed', 20000, 10000)).toBe(10000); expect(depositFor('none', 5, 100)).toBe(0); });
});
