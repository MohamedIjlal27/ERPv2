/** A queue of writes made while the phone had no connection. Each item carries an idempotency key, so sending it twice never creates two records. */
export type Queued = { id: string; kind: 'activity'; payload: { kind: string; subject: string; related_type: string; related_id: string; due_date?: string | null; done?: boolean; idempotency_key: string }; at: string }
  | { id: string; kind: 'note'; payload: { type: string; id: string; body: string; key: string }; at: string };
export interface Sender { logActivity(v: Extract<Queued, { kind: 'activity' }>['payload']): Promise<unknown>; addNote(type: string, id: string, body: string, key?: string): Promise<unknown> }
export interface Store { get(): string | null; set(v: string): void }
const KEY = 'bs:outbox:v1';
export const localStore = (): Store => ({ get: () => { try { return globalThis.localStorage?.getItem(KEY) ?? null; } catch { return null; } }, set: (v) => { try { globalThis.localStorage?.setItem(KEY, v); } catch { /* blocked */ } } });
/** a failure that means "no connection" (worth queueing), as opposed to a refusal from the server (worth showing) */
export const isOffline = (e: unknown): boolean => { const m = (e as { code?: string; message?: string } | null); return m?.code === 'NETWORK_ERROR' || m?.message === 'NETWORK_ERROR' || (typeof navigator !== 'undefined' && navigator.onLine === false); };

export class Outbox {
  private listeners = new Set<() => void>();
  constructor(private store: Store = localStore(), private sender: () => Sender, private now: () => Date = () => new Date()) {}
  list(): Queued[] { try { return JSON.parse(this.store.get() ?? '[]') as Queued[]; } catch { return []; } }
  private save(q: Queued[]) { this.store.set(JSON.stringify(q)); this.listeners.forEach((f) => f()); }
  subscribe(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  add(item: Omit<Queued, 'id' | 'at'>): void { const q = this.list(); if (q.length >= 200) throw new Error('OUTBOX_FULL'); this.save([...q, { ...item, id: `q-${this.now().getTime()}-${q.length}`, at: this.now().toISOString() } as Queued]); }
  /** sends what it can, oldest first; stops at the first "no connection" so order is kept; drops items the server refuses for good (they would never succeed) and reports them */
  async flush(): Promise<{ sent: number; left: number; dropped: Queued[] }> {
    let sent = 0; const dropped: Queued[] = []; const q = this.list(); const rest: Queued[] = [];
    for (let i = 0; i < q.length; i++) {
      const it = q[i]!;
      try { if (it.kind === 'activity') await this.sender().logActivity(it.payload); else await this.sender().addNote(it.payload.type, it.payload.id, it.payload.body, it.payload.key); sent++; }
      catch (e) { if (isOffline(e)) { rest.push(...q.slice(i)); break; } dropped.push(it); }
    }
    this.save(rest); return { sent, left: rest.length, dropped };
  }
}
