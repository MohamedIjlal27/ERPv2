/**
 * Offline outbox: actions taken while the register has no connection, replayed in order when it comes back.
 * Every action carries an idempotency key, so a replay that already reached the server is not applied twice.
 * Tickets opened offline get a temporary id ("local-…") that is mapped to the real id on replay.
 */
export interface OutboxOp<P = unknown> {
  id: string;
  kind: string;
  payload: P;
  /** ticket the action belongs to (may be a local temp id) */
  ticketId: string | null;
  idempotencyKey: string;
  createdAt: string;
  attempts: number;
  /** set when the server refused it on replay; staff must look at it */
  failed?: { code: string; at: string };
  /** e.g. kitchen ticket already printed on this device while offline */
  printedLocally?: boolean;
}

export interface OutboxStore { get(): string | null; set(v: string): void }

export type ReplayResult = { ok: true; realTicketId?: string } | { ok: false; retry: boolean; code: string };

export class Outbox {
  constructor(private readonly store: OutboxStore) {}

  all(): OutboxOp[] {
    try { return JSON.parse(this.store.get() ?? '[]') as OutboxOp[]; } catch { return []; }
  }
  private save(ops: OutboxOp[]) { this.store.set(JSON.stringify(ops)); }
  pending(): OutboxOp[] { return this.all().filter((o) => !o.failed); }
  failed(): OutboxOp[] { return this.all().filter((o) => o.failed); }

  enqueue(op: Omit<OutboxOp, 'attempts' | 'createdAt'> & { createdAt?: string }): OutboxOp {
    const full: OutboxOp = { ...op, createdAt: op.createdAt ?? new Date().toISOString(), attempts: 0 };
    this.save([...this.all(), full]);
    return full;
  }

  discard(id: string) { this.save(this.all().filter((o) => o.id !== id)); }

  /**
   * Replays pending actions oldest first. Stops at the first network failure (retry later, order kept).
   * A refusal from the server parks that action as failed and continues with the rest, except later
   * actions on a ticket that never got created, which are parked too.
   */
  async flush(replay: (op: OutboxOp, ticketId: string | null) => Promise<ReplayResult>): Promise<{ done: number; failed: number; waiting: number; idMap: Record<string, string> }> {
    const idMap: Record<string, string> = {};
    const deadTickets = new Set<string>();
    let done = 0;
    let failed = 0;
    for (const op of this.pending()) {
      const ticket = op.ticketId ? idMap[op.ticketId] ?? op.ticketId : null;
      if (op.ticketId && deadTickets.has(op.ticketId)) { this.mark(op.id, { code: 'TICKET_NOT_CREATED' }); failed++; continue; }
      if (ticket?.startsWith('local-') && op.kind !== 'openTicket') { this.mark(op.id, { code: 'TICKET_NOT_CREATED' }); failed++; continue; }
      const r = await replay(op, ticket);
      if (r.ok) {
        if (op.kind === 'openTicket' && op.ticketId && r.realTicketId) idMap[op.ticketId] = r.realTicketId;
        this.discard(op.id);
        done++;
      } else if (r.retry) {
        this.bump(op.id);
        break;
      } else {
        this.mark(op.id, { code: r.code });
        if (op.kind === 'openTicket' && op.ticketId) deadTickets.add(op.ticketId);
        failed++;
      }
    }
    return { done, failed, waiting: this.pending().length, idMap };
  }

  private mark(id: string, f: { code: string }) {
    this.save(this.all().map((o) => (o.id === id ? { ...o, attempts: o.attempts + 1, failed: { code: f.code, at: new Date().toISOString() } } : o)));
  }
  private bump(id: string) {
    this.save(this.all().map((o) => (o.id === id ? { ...o, attempts: o.attempts + 1 } : o)));
  }
}

/** Errors that mean "no connection, try again" rather than "the server said no". */
export const isRetryable = (code: string) => code === 'OFFLINE' || code === 'NETWORK' || code === 'TIMEOUT' || code === 'RATE_LIMITED' || code === 'INTERNAL';
