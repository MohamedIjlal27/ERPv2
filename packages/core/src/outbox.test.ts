import { describe, expect, it } from 'vitest';
import { Outbox, type ReplayResult } from './outbox';

const mem = () => { let v: string | null = null; return { get: () => v, set: (x: string) => { v = x; } }; };
const op = (id: string, kind: string, ticketId: string | null) => ({ id, kind, payload: {}, ticketId, idempotencyKey: `k-${id}` });

describe('offline outbox', () => {
  it('replays in order and maps a ticket opened offline to its real id', async () => {
    const box = new Outbox(mem());
    box.enqueue(op('1', 'openTicket', 'local-a'));
    box.enqueue(op('2', 'addLine', 'local-a'));
    box.enqueue(op('3', 'send', 'local-a'));
    const seen: [string, string | null][] = [];
    const r = await box.flush(async (o, t): Promise<ReplayResult> => { seen.push([o.kind, t]); return o.kind === 'openTicket' ? { ok: true, realTicketId: 'bill-9' } : { ok: true }; });
    expect(seen).toEqual([['openTicket', 'local-a'], ['addLine', 'bill-9'], ['send', 'bill-9']]);
    expect(r).toMatchObject({ done: 3, failed: 0, waiting: 0 });
  });
  it('stops at a network failure and keeps the order for the next try', async () => {
    const box = new Outbox(mem());
    box.enqueue(op('1', 'addLine', 'bill-1'));
    box.enqueue(op('2', 'payCash', 'bill-1'));
    const r = await box.flush(async () => ({ ok: false, retry: true, code: 'OFFLINE' }));
    expect(r).toMatchObject({ done: 0, waiting: 2 });
    expect(box.pending().map((o) => o.id)).toEqual(['1', '2']);
    expect(box.pending()[0]!.attempts).toBe(1);
  });
  it('parks refusals for staff and skips actions on a ticket that was never created', async () => {
    const box = new Outbox(mem());
    box.enqueue(op('1', 'addLine', 'bill-1'));
    box.enqueue(op('2', 'openTicket', 'local-b'));
    box.enqueue(op('3', 'addLine', 'local-b'));
    box.enqueue(op('4', 'send', 'bill-1'));
    const r = await box.flush(async (o) => (o.id === '1' ? { ok: false, retry: false, code: 'ITEM_UNAVAILABLE' } : o.id === '2' ? { ok: false, retry: false, code: 'FORBIDDEN' } : { ok: true }));
    expect(r).toMatchObject({ done: 1, failed: 3, waiting: 0 });
    expect(box.failed().map((o) => [o.id, o.failed!.code])).toEqual([['1', 'ITEM_UNAVAILABLE'], ['2', 'FORBIDDEN'], ['3', 'TICKET_NOT_CREATED']]);
    box.discard('1');
    expect(box.failed()).toHaveLength(2);
  });
});
