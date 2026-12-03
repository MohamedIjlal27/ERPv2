import { mulBp, type Minor } from './money';

/** Mirrors the attempt_status enum in schema.sql. Keep in sync. */
export type AttemptStatus =
  | 'reserved'
  | 'pending'
  | 'authorized'
  | 'captured'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'unknown';

export const TRANSITIONS: Readonly<Record<AttemptStatus, readonly AttemptStatus[]>> = {
  reserved: ['pending', 'cancelled', 'expired', 'failed'],
  pending: ['authorized', 'captured', 'failed', 'cancelled', 'unknown'],
  authorized: ['captured', 'failed', 'cancelled'],
  unknown: ['captured', 'failed', 'cancelled'],
  // A released attempt can still be captured late by the PSP (money was taken): allowed, flagged on the bill.
  cancelled: ['captured'],
  expired: ['captured'],
  failed: [],
  captured: [],
};

export function canTransition(from: AttemptStatus, to: AttemptStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Statuses whose share counts toward bill.reserved. */
export const HOLDS_AMOUNT: readonly AttemptStatus[] = ['reserved', 'pending', 'authorized', 'unknown'];
export const TERMINAL: readonly AttemptStatus[] = ['captured', 'failed'];

export const RESERVATION_TTL_MS = 10 * 60 * 1000;

export type PayErrorCode =
  | 'BILL_NOT_FOUND'
  | 'BILL_NOT_PAYABLE'
  | 'BILL_CHANGED'
  | 'EXCEEDS_REMAINING'
  | 'BELOW_MINIMUM'
  | 'ITEM_UNAVAILABLE'
  | 'FORBIDDEN'
  | 'OFFLINE'
  | 'PSP_DECLINED'
  | 'PSP_ERROR'
  | 'LINK_EXPIRED'
  | 'LINK_PAID'
  | 'LINK_CANCELLED'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'PARTNER_REQUIRED'
  | 'POS_NOT_CONNECTED'
  | 'CURRENCY_LOCKED';

export class PayError extends Error {
  constructor(
    readonly code: PayErrorCode,
    readonly detail?: Record<string, unknown>,
  ) {
    super(code);
    this.name = 'PayError';
  }
}

/** Tip presets in basis points -> amounts on a base share. */
export function tipOptions(baseMinor: Minor, presetsBp: readonly number[]): { bp: number; amountMinor: Minor }[] {
  return presetsBp.map((bp) => ({ bp, amountMinor: mulBp(baseMinor, bp) }));
}

/** Client idempotency key: one per checkout screen visit. */
export function newIdempotencyKey(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c) return c.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
