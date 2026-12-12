/** Appointment slot rules. Same as booking_slots_core in the database. Dubai has no daylight saving, so local time is UTC+4 all year. */
export interface BkShift { weekday: number; start_min: number; end_min: number }
export interface SlotService { id: string; duration_min: number; buffer_before_min: number; buffer_after_min: number; min_notice_min: number; max_advance_days: number; max_per_day: number | null; resource_id: string | null; active: boolean }
export interface SlotStaff { id: string; active: boolean; service_ids: string[]; shifts: BkShift[] }
export interface SlotBooking { staff_id: string; resource_id: string | null; service_id: string; status: string; starts_at: string; block_start: string; block_end: string }
export interface SlotInput { service: SlotService; staff: SlotStaff[]; timeOff: { staff_id: string; from_date: string; to_date: string }[]; closures: string[]; bookings: SlotBooking[]; resource: { capacity: number; active: boolean } | null; from: string; to: string; staffId?: string | null; grid: number; now: Date }
export interface Slot { at: string; staff_id: string; end: string }
const LIVE = ['confirmed', 'checked_in', 'completed'];
const MIN = 60000;
export const toUtc = (day: string, min: number) => new Date(Date.parse(`${day}T00:00:00Z`) + (min - 240) * MIN);
export const dubaiDay = (iso: string | Date) => new Date(new Date(iso).getTime() + 240 * MIN).toISOString().slice(0, 10);
export const isoDow = (day: string) => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function slots(i: SlotInput): Slot[] {
  const s = i.service; const out: Slot[] = []; if (!s.active) return out;
  if (i.resource && !i.resource.active) return out;
  const live = i.bookings.filter((b) => LIVE.includes(b.status));
  for (let d = i.from; d <= i.to; d = addDays(d, 1)) {
    if (i.closures.includes(d)) continue;
    if (s.max_per_day !== null && live.filter((b) => b.service_id === s.id && dubaiDay(b.starts_at) === d).length >= s.max_per_day) continue;
    for (const st of [...i.staff].filter((x) => x.active && x.service_ids.includes(s.id) && (!i.staffId || x.id === i.staffId))) {
      if (i.timeOff.some((o) => o.staff_id === st.id && d >= o.from_date && d <= o.to_date)) continue;
      for (const sh of st.shifts.filter((h) => h.weekday === isoDow(d)).sort((a, b) => a.start_min - b.start_min)) {
        for (let t = Math.ceil(sh.start_min / i.grid) * i.grid; t + s.duration_min <= sh.end_min; t += i.grid) {
          const start = toUtc(d, t); const end = new Date(start.getTime() + s.duration_min * MIN); const bs = start.getTime() - s.buffer_before_min * MIN; const be = end.getTime() + s.buffer_after_min * MIN;
          if (start.getTime() < i.now.getTime() + s.min_notice_min * MIN || start.getTime() > i.now.getTime() + s.max_advance_days * 86400000) continue;
          const clash = (b: SlotBooking) => Date.parse(b.block_start) < be && Date.parse(b.block_end) > bs;
          if (live.some((b) => b.staff_id === st.id && clash(b))) continue;
          if (i.resource && live.filter((b) => b.resource_id === s.resource_id && clash(b)).length >= i.resource.capacity) continue;
          out.push({ at: start.toISOString(), staff_id: st.id, end: end.toISOString() });
        }
      }
    }
  }
  return out;
}

export function depositFor(kind: 'none' | 'fixed' | 'percent', value: number, price: number): number {
  return kind === 'fixed' ? Math.min(value, price) : kind === 'percent' ? Math.floor((price * value + 50) / 100) : 0;
}
