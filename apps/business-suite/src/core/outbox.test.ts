import { describe, expect, it } from 'vitest';
import { Outbox, type Sender, type Store } from './outbox';

const mem = (): Store => { let v: string | null = null; return { get: () => v, set: (x) => { v = x; } }; };
const act = (k: string) => ({ kind: 'call', subject: 'Call', related_type: 'lead', related_id: 'l1', idempotency_key: k });
describe('offline outbox', () => {
  it('queues, keeps the order, stops at the first lost connection and sends the rest later', async () => {
    const sent: string[] = []; let online = false;
    const sender: Sender = { logActivity: async (v) => { if (!online) throw Object.assign(new Error('x'), { code: 'NETWORK_ERROR' }); sent.push(v.idempotency_key); }, addNote: async (_t, _i, _b, k) => { if (!online) throw Object.assign(new Error('x'), { code: 'NETWORK_ERROR' }); sent.push(`n:${k}`); } };
    const o = new Outbox(mem(), () => sender, () => new Date('2026-12-05T08:00:00Z'));
    o.add({ kind: 'activity', payload: act('a1') }); o.add({ kind: 'note', payload: { type: 'lead', id: 'l1', body: 'hi', key: 'n1' } }); o.add({ kind: 'activity', payload: act('a2') });
    expect((await o.flush())).toMatchObject({ sent: 0, left: 3 }); expect(o.list()).toHaveLength(3);
    online = true; expect(await o.flush()).toMatchObject({ sent: 3, left: 0 }); expect(sent).toEqual(['a1', 'n:n1', 'a2']); expect(o.list()).toHaveLength(0);
  });
  it('drops an item the server refuses for good, keeps sending the others, and tells the caller', async () => {
    const sender: Sender = { logActivity: async (v) => { if (v.idempotency_key === 'bad') throw Object.assign(new Error('x'), { code: 'FORBIDDEN' }); }, addNote: async () => undefined };
    const o = new Outbox(mem(), () => sender); o.add({ kind: 'activity', payload: act('bad') }); o.add({ kind: 'activity', payload: act('ok') });
    const r = await o.flush(); expect(r.sent).toBe(1); expect(r.dropped).toHaveLength(1); expect(r.left).toBe(0);
  });
  it('is capped so a phone left offline cannot fill the storage', () => { const o = new Outbox(mem(), () => ({}) as Sender); for (let i = 0; i < 200; i++) o.add({ kind: 'activity', payload: act(`k${i}`) }); expect(() => o.add({ kind: 'activity', payload: act('x') })).toThrow(/OUTBOX_FULL/); });
});
