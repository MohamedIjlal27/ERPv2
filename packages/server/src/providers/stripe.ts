import { hmacSha256Hex, safeEqual, type NormalizedEvent, type PaymentProvider } from './types';

/**
 * Stripe adapter using Stripe-hosted Checkout (cards, Apple Pay, Google Pay shown by Stripe) and
 * the public REST API. Keys come from the environment at runtime: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET.
 * NOT TESTED AGAINST STRIPE: no account or keys exist in this project. Written from Stripe's public docs;
 * run it in test mode with your own test keys before relying on it.
 * Note: confirm Stripe availability for your UAE entity, or use the Network International / Checkout.com
 * adapters (same interface, not written yet).
 */
export class StripeProvider implements PaymentProvider {
  readonly id = 'stripe' as const;
  constructor(private readonly secretKey: string, private readonly webhookSecret: string, private readonly now: () => number = Date.now) {
    if (!secretKey.startsWith('sk_')) throw new Error('STRIPE_SECRET_KEY missing or malformed');
  }

  private async call(path: string, form: Record<string, string>, idempotencyKey?: string) {
    const res = await fetch(`https://api.stripe.com/v1/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: new URLSearchParams(form),
    });
    const json = (await res.json()) as Record<string, unknown>;
    if (!res.ok) throw new Error(`stripe ${path} ${res.status}: ${(json.error as { code?: string } | undefined)?.code ?? 'error'}`);
    return json;
  }

  async createCheckout(i: Parameters<PaymentProvider['createCheckout']>[0]) {
    const s = await this.call('checkout/sessions', {
      mode: 'payment',
      // Stripe takes minor units; for 3-decimal currencies (KWD, BHD, OMR) the last digit must be 0
      'line_items[0][price_data][currency]': i.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(i.amountMinor),
      'line_items[0][price_data][product_data][name]': i.description,
      'line_items[0][quantity]': '1',
      client_reference_id: i.attemptId,
      'metadata[attempt_id]': i.attemptId,
      'payment_intent_data[metadata][attempt_id]': i.attemptId,
      success_url: `${i.successUrl}${i.successUrl.includes('?') ? '&' : '?'}attempt=${i.attemptId}`,
      cancel_url: i.cancelUrl,
      ...(i.customerEmail ? { customer_email: i.customerEmail } : {}),
    }, i.idempotencyKey);
    return { sessionRef: String(s.id), redirectUrl: String(s.url) };
  }

  async getStatus(sessionRef: string) {
    const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionRef)}`, { headers: { Authorization: `Bearer ${this.secretKey}` } });
    const s = (await res.json()) as { status?: string; payment_status?: string };
    if (s.payment_status === 'paid') return 'captured' as const;
    if (s.status === 'expired') return 'cancelled' as const;
    return 'pending' as const;
  }

  async refund(i: { paymentRef: string; amountMinor: number; idempotencyKey: string; reason: string }) {
    const r = await this.call('refunds', { payment_intent: i.paymentRef, amount: String(i.amountMinor), 'metadata[reason]': i.reason.slice(0, 200) }, i.idempotencyKey);
    return { refundRef: String(r.id) };
  }

  /** Stripe-Signature: t=<unix>,v1=<hex hmac of "t.body">; 5-minute tolerance. */
  async verifyWebhook(rawBody: string, headers: Headers): Promise<NormalizedEvent | null> {
    const header = headers.get('stripe-signature') ?? '';
    const items = header.split(',').map((p) => p.split('='));
    const t = Number(items.find(([k]) => k === 't')?.[1]);
    const sigs = items.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
    if (!Number.isFinite(t) || !sigs.length || Math.abs(this.now() / 1000 - t) > 300) return null;
    const expected = await hmacSha256Hex(this.webhookSecret, `${t}.${rawBody}`);
    if (!sigs.some((s) => safeEqual(expected, s))) return null;
    const e = JSON.parse(rawBody) as { id: string; type: string; data: { object: Record<string, any> } };
    const o = e.data.object;
    switch (e.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        if (o.mode === 'subscription') return { id: e.id, type: 'ignored', raw: e };
        if (o.payment_status !== 'paid') return { id: e.id, type: 'ignored', raw: e };
        return { id: e.id, type: 'payment.captured', sessionRef: o.id, attemptId: o.metadata?.attempt_id ?? o.client_reference_id ?? null, paymentRef: String(o.payment_intent), method: 'card', brand: null, last4: null, raw: e };
      // card-present payments from a Stripe Terminal reader (our terminal-charge function sets metadata.attempt_id)
      case 'payment_intent.succeeded':
        if (!o.metadata?.attempt_id || !(o.payment_method_types ?? []).includes('card_present')) return { id: e.id, type: 'ignored', raw: e };
        return { id: e.id, type: 'payment.captured', sessionRef: String(o.id), attemptId: o.metadata.attempt_id, paymentRef: String(o.id), method: 'card', brand: null, last4: null, raw: e };
      case 'payment_intent.payment_failed':
        if (!o.metadata?.attempt_id || !(o.payment_method_types ?? []).includes('card_present')) return { id: e.id, type: 'ignored', raw: e };
        return { id: e.id, type: 'payment.failed', sessionRef: String(o.id), attemptId: o.metadata.attempt_id, code: String(o.last_payment_error?.code ?? 'declined'), raw: e };
      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed':
        return { id: e.id, type: 'payment.failed', sessionRef: o.id, attemptId: o.metadata?.attempt_id ?? null, code: e.type, raw: e };
      case 'charge.refund.updated':
      case 'refund.updated':
        return { id: e.id, type: o.status === 'succeeded' ? 'refund.succeeded' : o.status === 'failed' ? 'refund.failed' : 'ignored', refundRef: o.id, paymentRef: String(o.payment_intent), raw: e } as NormalizedEvent;
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        return {
          id: e.id, type: 'subscription.updated', subscriptionRef: o.id,
          status: e.type.endsWith('deleted') ? 'cancelled' : (['trialing', 'active', 'past_due'].includes(o.status) ? o.status : 'cancelled'),
          periodEnd: o.current_period_end ? new Date(o.current_period_end * 1000).toISOString() : null, chargedAt: null, raw: e,
        };
      case 'invoice.paid':
        return { id: e.id, type: 'subscription.updated', subscriptionRef: String(o.subscription), status: 'active', periodEnd: null, chargedAt: new Date((o.status_transitions?.paid_at ?? this.now() / 1000) * 1000).toISOString(), raw: e };
      case 'invoice.payment_failed':
        return { id: e.id, type: 'subscription.updated', subscriptionRef: String(o.subscription), status: 'past_due', periodEnd: null, chargedAt: null, raw: e };
      default:
        return { id: e.id, type: 'ignored', raw: e };
    }
  }
}
