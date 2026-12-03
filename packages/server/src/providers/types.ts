/** Payment provider adapter. Hosted checkout + wallets only: no card fields in our code (PCI SAQ A scope). */
export type PspId = 'fake' | 'stripe' | 'network_intl' | 'checkout';

export interface CreateCheckoutInput {
  attemptId: string;
  amountMinor: number;
  /** ISO 4217 code of the venue (AED, SAR, KWD...); amount is in that currency's minor unit */
  currency: string;
  idempotencyKey: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string;
}

export type NormalizedEvent =
  | { id: string; type: 'payment.captured'; sessionRef: string; attemptId: string | null; paymentRef: string; method: string; brand: string | null; last4: string | null; raw: unknown }
  | { id: string; type: 'payment.failed'; sessionRef: string; attemptId: string | null; code: string; raw: unknown }
  | { id: string; type: 'refund.succeeded' | 'refund.failed'; refundRef: string; paymentRef: string; raw: unknown }
  | { id: string; type: 'subscription.updated'; subscriptionRef: string; status: 'trialing' | 'active' | 'past_due' | 'cancelled'; periodEnd: string | null; chargedAt: string | null; raw: unknown }
  | { id: string; type: 'ignored'; raw: unknown };

export interface PaymentProvider {
  readonly id: PspId;
  createCheckout(i: CreateCheckoutInput): Promise<{ sessionRef: string; redirectUrl: string }>;
  getStatus(sessionRef: string): Promise<'pending' | 'captured' | 'failed' | 'cancelled'>;
  refund(i: { paymentRef: string; amountMinor: number; idempotencyKey: string; reason: string }): Promise<{ refundRef: string }>;
  /** Returns null when the signature is missing, wrong or too old. */
  verifyWebhook(rawBody: string, headers: Headers): Promise<NormalizedEvent | null>;
}

/** Constant-time compare for hex signatures. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
