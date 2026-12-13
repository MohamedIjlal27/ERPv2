import type { LeaveRequest } from './hr';

/** Month grid of who is away: one row per person, one column per day. Pure, so it is tested without a screen. */
export interface GridDay { iso: string; day: number; weekend: boolean }
export const monthDays = (month: string, weekend: number[] = [6, 0]): GridDay[] => {
  const [y, m] = month.split('-').map(Number) as [number, number]; const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(y, m - 1, i + 1)); return { iso: d.toISOString().slice(0, 10), day: i + 1, weekend: weekend.includes(d.getUTCDay()) }; });
};
export const shiftMonth = (month: string, by: number): string => { const [y, m] = month.split('-').map(Number) as [number, number]; const d = new Date(Date.UTC(y, m - 1 + by, 1)); return d.toISOString().slice(0, 7); };
export type Cell = 'approved' | 'pending' | null;
/** what a person's day looks like: approved beats pending; rejected and cancelled requests are not shown */
export function cellFor(reqs: LeaveRequest[], employeeId: string, iso: string): { state: Cell; typeId?: string } {
  let pending: LeaveRequest | undefined;
  for (const r of reqs) { if (r.employee_id !== employeeId || iso < r.start_date || iso > r.end_date) continue; if (r.status === 'approved') return { state: 'approved', typeId: r.leave_type_id }; if (r.status === 'pending') pending = r; }
  return pending ? { state: 'pending', typeId: pending.leave_type_id } : { state: null };
}
/** people with any leave in the month, so the grid does not list everyone */
export const peopleAway = (reqs: LeaveRequest[], month: string): string[] => {
  const days = monthDays(month); const a = days[0]!.iso; const b = days[days.length - 1]!.iso;
  return [...new Set(reqs.filter((r) => (r.status === 'approved' || r.status === 'pending') && r.start_date <= b && r.end_date >= a).map((r) => r.employee_id))];
};
