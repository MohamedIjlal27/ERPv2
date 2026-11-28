import { mulBp } from '@app/core';
import type { FakeDb } from './store';

/** Small deterministic PRNG so every fresh demo shows the same history. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const METHODS = ['apple_pay', 'apple_pay', 'google_pay', 'card', 'card'] as const;
const MODES = ['full', 'full', 'equal', 'items', 'custom'] as const;

/** ~14 days of captured payments, a few refunds, reviews and audit entries. */
export function seedHistory(db: FakeDb) {
  const r = rng(42);
  const day = 86_400_000;
  const start = new Date();
  start.setUTCHours(8, 0, 0, 0); // 12:00 Dubai
  for (let d = 13; d >= 0; d--) {
    const count = 6 + Math.floor(r() * 7) - (d === 0 ? 3 : 0);
    for (let k = 0; k < count; k++) {
      const table = db.tables[Math.floor(r() * db.tables.length)]!;
      const share = Math.round((6000 + r() * 42000) / 10) * 10;
      const tipBp = [0, 0, 1000, 1000, 1500, 2000][Math.floor(r() * 6)]!;
      const tip = mulBp(share, tipBp);
      const raw = start.getTime() - d * day + Math.floor(r() * 11 * 3_600_000);
      const at = new Date(Math.min(raw, Date.now() - (5 + k) * 60_000)).toISOString(); // never in the future
      const id = `att-h${++db.seq}`;
      const rating = r() < 0.45 ? (r() < 0.82 ? 5 - Math.floor(r() * 2) : 1 + Math.floor(r() * 3)) : null;
      db.attempts[id] = {
        id, billId: null, linkId: null, status: 'captured', splitMode: MODES[Math.floor(r() * MODES.length)]!,
        shareMinor: share, tipMinor: tip, discountMinor: 0, amountMinor: share + tip,
        method: METHODS[Math.floor(r() * METHODS.length)]!, cardLast4: r() < 0.4 ? String(1000 + Math.floor(r() * 9000)) : null,
        receiptNo: `HLK-${String(++db.receiptSeq).padStart(6, '0')}`, failureCode: null, reservedUntil: null,
        createdAt: at, capturedAt: at, idempotencyKey: `seed-${id}`, billVersion: null, claims: [], receiptEmail: null,
        rating, comment: rating !== null && rating <= 3 ? 'Food took a while to arrive.' : null,
        tableId: table.id, staffId: table.staffId, refundedMinor: 0,
      };
    }
  }
  // two refunds in the history
  const ids = Object.keys(db.attempts).slice(5, 7);
  ids.forEach((id, i) => {
    const a = db.attempts[id]!;
    const amount = i === 0 ? a.amountMinor : Math.round(a.shareMinor / 2);
    a.refundedMinor = amount;
    const rid = `rf-${++db.seq}`;
    db.refunds[rid] = { id: rid, attemptId: id, amountMinor: amount, reason: i === 0 ? 'Charged twice by the guest' : 'Dish sent back', status: 'succeeded', idempotencyKey: `seed-${rid}`, byStaffId: 'st-mgr', createdAt: a.capturedAt! };
  });
  db.audit.push(
    { id: 'au-s1', at: new Date(Date.now() - 2 * day).toISOString(), actor: 'Karim', action: 'refund.create', entity: 'payment', detail: 'Refund on a captured payment' },
    { id: 'au-s2', at: new Date(Date.now() - 3 * day).toISOString(), actor: 'Noura', action: 'staff.role', entity: 'staff', detail: 'Aisha set to cashier' },
    { id: 'au-s3', at: new Date(Date.now() - 4 * day).toISOString(), actor: 'Karim', action: 'menu_item.update', entity: 'menu', detail: 'Kibbeh marked sold out' },
  );
}
