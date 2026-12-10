import type { Ticket, TicketPriority } from '@/data/deskTypes';

export const DEFAULT_SLA: Record<TicketPriority, number> = { urgent: 4, high: 8, normal: 24, low: 72 };
/** reply-by time for a ticket created at `from` (calendar hours: weekends and holidays are not skipped) */
export const dueAt = (from: Date | string, priority: TicketPriority, hours = DEFAULT_SLA): string => new Date(new Date(from).getTime() + hours[priority] * 3_600_000).toISOString();
const live = (t: Ticket) => t.status === 'open' || t.status === 'pending';
/** done: resolved or closed; overdue: past the reply-by time; soon: under 2 hours left */
export function slaState(t: Ticket, now = new Date()): 'done' | 'overdue' | 'soon' | 'ok' {
  if (!live(t)) return 'done';
  const left = new Date(t.due_at).getTime() - now.getTime();
  return left < 0 ? 'overdue' : left < 2 * 3_600_000 ? 'soon' : 'ok';
}
export interface DeskStats { open: number; overdue: number; unassigned: number; resolved30: number; avgFirstResponseHours: number | null }
export function deskStats(list: Ticket[], now = new Date()): DeskStats {
  const since = now.getTime() - 30 * 86_400_000; const live_ = list.filter(live);
  const times = list.filter((t) => t.first_response_at).map((t) => (new Date(t.first_response_at!).getTime() - new Date(t.created_at).getTime()) / 3_600_000);
  return {
    open: live_.length, overdue: live_.filter((t) => slaState(t, now) === 'overdue').length, unassigned: live_.filter((t) => !t.owner_id).length,
    resolved30: list.filter((t) => t.resolved_at && new Date(t.resolved_at).getTime() >= since).length,
    avgFirstResponseHours: times.length ? Math.round((times.reduce((a, b) => a + b, 0) / times.length) * 10) / 10 : null,
  };
}
/** the queue: overdue first, then soonest due; finished tickets last, newest first */
export const sortQueue = (list: Ticket[], now = new Date()): Ticket[] =>
  [...list].sort((a, b) => Number(!live(a)) - Number(!live(b)) || (live(a) ? new Date(a.due_at).getTime() - new Date(b.due_at).getTime() : b.updated_at.localeCompare(a.updated_at)) || a.number - b.number);
