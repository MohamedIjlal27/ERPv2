import { hmacSha256Hex, safeEqual, type NormalizedEvent, type PaymentProvider } from './types';

/**
 * Fake PSP for development and tests. Its "hosted page" is our own /dev/fake-psp route; its webhooks
 * are signed with FAKE_PSP_SECRET using the same t=…,v1=… scheme as real providers, so the webhook
 * path is exercised for real. Never enabled in production builds (see replica/backend.md).
 */
export class FakeProvider implements PaymentProvider {
  readonly id = 'fake' as const;
  constructor(private readonly secret: string, private readonly appUrl: string, private readonly now: () => number = Date.now) {}

  async createCheckout(i: Parameters<PaymentProvider['createCheckout']>[0]) {
    const sessionRef = `fake_cs_${i.attemptId}`;
    const q = new URLSearchParams({ attempt: i.attemptId, return: new URL(i.successUrl).pathname });
    return { sessionRef, redirectUrl: `${this.appUrl}/dev/fake-psp?${q}` };
  }

  async getStatus(): Promise<'pending'> {
    return 'pending';
  }

  async refund(i: { paymentRef: string; idempotencyKey: string }) {
    return { refundRef: `fake_re_${i.idempotencyKey}` };
  }

  /** Signs a payload the way the fake checkout page does (used by the dev page and tests). */
  async sign(rawBody: string, at = Math.floor(this.now() / 1000)): Promise<string> {
    return `t=${at},v1=${await hmacSha256Hex(this.secret, `${at}.${rawBody}`)}`;
  }

  async verifyWebhook(rawBody: string, headers: Headers): Promise<NormalizedEvent | null> {
    const header = headers.get('x-fake-signature') ?? '';
    const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
    const t = Number(parts.t);
    if (!parts.v1 || !Number.isFinite(t) || Math.abs(this.now() / 1000 - t) > 300) return null;
    const expected = await hmacSha256Hex(this.secret, `${t}.${rawBody}`);
    if (!safeEqual(expected, parts.v1)) return null;
    const e = JSON.parse(rawBody) as { id: string; type: string; attemptId: string; method?: string; code?: string };
    if (e.type === 'captured') {
      return { id: e.id, type: 'payment.captured', sessionRef: `fake_cs_${e.attemptId}`, attemptId: e.attemptId, paymentRef: `fake_pi_${e.attemptId}`, method: e.method ?? 'card', brand: e.method === 'card' ? 'visa' : null, last4: e.method === 'card' ? '4242' : null, raw: e };
    }
    if (e.type === 'failed') return { id: e.id, type: 'payment.failed', sessionRef: `fake_cs_${e.attemptId}`, attemptId: e.attemptId, code: e.code ?? 'card_declined', raw: e };
    return { id: e.id, type: 'ignored', raw: e };
  }
}
