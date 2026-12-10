import { describe, expect, it } from 'vitest';
import type { Ticket } from '@/data/deskTypes';
import { deskStats, dueAt, slaState, sortQueue } from './desk';

const now = new Date('2027-03-10T10:00:00Z');
const T = (n: number, over: Partial<Ticket> = {}): Ticket => ({ id: `t${n}`, number: n, subject: 's', description: '', status: 'open', priority: 'normal', category: '', account_id: null, contact_id: null, owner_id: 'u1', due_at: '2027-03-11T10:00:00Z', first_response_at: null, resolved_at: null, version: 1, created_at: '2027-03-10T08:00:00Z', updated_at: '2027-03-10T08:00:00Z', ...over });
describe('service desk', () => {
  it('reply-by time follows the priority', () => { expect(dueAt('2027-03-10T08:00:00Z', 'urgent')).toBe('2027-03-10T12:00:00.000Z'); expect(dueAt('2027-03-10T08:00:00Z', 'low')).toBe('2027-03-13T08:00:00.000Z'); });
  it('sla state', () => {
    expect(slaState(T(1), now)).toBe('ok'); expect(slaState(T(1, { due_at: '2027-03-10T11:00:00Z' }), now)).toBe('soon');
    expect(slaState(T(1, { due_at: '2027-03-10T09:59:00Z' }), now)).toBe('overdue'); expect(slaState(T(1, { status: 'resolved', due_at: '2020-01-01T00:00:00Z' }), now)).toBe('done');
  });
  it('stats', () => {
    const s = deskStats([T(1), T(2, { owner_id: null, due_at: '2027-03-09T00:00:00Z' }), T(3, { status: 'resolved', resolved_at: '2027-03-01T00:00:00Z', first_response_at: '2027-03-10T10:00:00Z' }), T(4, { status: 'closed', resolved_at: '2026-01-01T00:00:00Z' })], now);
    expect(s).toEqual({ open: 2, overdue: 1, unassigned: 1, resolved30: 1, avgFirstResponseHours: 2 });
    expect(deskStats([], now).avgFirstResponseHours).toBeNull();
  });
  it('queue order: overdue first, finished last', () => {
    const q = sortQueue([T(1, { status: 'closed' }), T(2), T(3, { due_at: '2027-03-09T00:00:00Z' })], now);
    expect(q.map((t) => t.number)).toEqual([3, 2, 1]);
  });
});
