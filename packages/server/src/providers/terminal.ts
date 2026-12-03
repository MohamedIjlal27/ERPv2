/**
 * Countertop / handheld card readers driven from our server through the payment partner (no card data
 * ever touches our code; the reader and its certification belong to the partner).
 *  - FakeCardTerminal: approves instantly (demo, tests).
 *  - StripeTerminal: Stripe's server-driven integration: create a card_present PaymentIntent, then ask a
 *    registered reader (e.g. WisePOS E / S700) to collect it. The outcome arrives on the signed webhook
 *    (payment_intent.succeeded / payment_failed). Written from Stripe's public docs; NOT TESTED against Stripe.
 */
export interface CardTerminal {
  readonly id: 'fake_terminal' | 'stripe_terminal';
  charge(i: { attemptId: string; amountMinor: number; currency: string; readerRef: string | null; idempotencyKey: string }): Promise<{ ref: string; status: 'approved' | 'declined' | 'pending' }>;
  cancel(readerRef: string): Promise<void>;
}

export class FakeCardTerminal implements CardTerminal {
  readonly id = 'fake_terminal' as const;
  constructor(private readonly outcome: 'approved' | 'declined' = 'approved') {}
  async charge(i: { attemptId: string }) { return { ref: `fake_pi_${i.attemptId.slice(0, 8)}`, status: this.outcome }; }
  async cancel() {}
}

export class StripeTerminal implements CardTerminal {
  readonly id = 'stripe_terminal' as const;
  constructor(private readonly secretKey: string, private readonly fetchImpl: typeof fetch = fetch) {
    if (!secretKey.startsWith('sk_')) throw new Error('STRIPE_SECRET_KEY missing or malformed');
  }
  private async post(path: string, form: Record<string, string>, idempotencyKey?: string) {
    const res = await this.fetchImpl(`https://api.stripe.com/v1/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: new URLSearchParams(form),
    });
    const json = (await res.json()) as Record<string, unknown>;
    if (!res.ok) throw new Error(`stripe ${path} ${res.status}: ${(json.error as { code?: string } | undefined)?.code ?? 'error'}`);
    return json;
  }
  async charge(i: { attemptId: string; amountMinor: number; currency: string; readerRef: string | null; idempotencyKey: string }) {
    if (!i.readerRef) throw new Error('NO_READER');
    const pi = await this.post('payment_intents', {
      amount: String(i.amountMinor), currency: i.currency.toLowerCase(), 'payment_method_types[]': 'card_present', capture_method: 'automatic',
      'metadata[attempt_id]': i.attemptId,
    }, `pi:${i.idempotencyKey}`);
    await this.post(`terminal/readers/${encodeURIComponent(i.readerRef)}/process_payment_intent`, { payment_intent: String(pi.id) }, `reader:${i.idempotencyKey}`);
    return { ref: String(pi.id), status: 'pending' as const };
  }
  async cancel(readerRef: string) { await this.post(`terminal/readers/${encodeURIComponent(readerRef)}/cancel_action`, {}); }
}
