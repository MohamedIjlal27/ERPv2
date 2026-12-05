/**
 * Payment adapter. The shop never sees card data: checkout sends the shopper to the provider's own hosted page and the provider tells the server the result with a signed webhook.
 * A real provider (chosen and set up by the owner) implements `PaymentAdapter`. The fake provider below only exists for the demo and tests.
 */
export interface HostedSession { ref: string; url: string }
export interface PaymentAdapter {
  readonly name: string;
  /** a page on the provider's site (or, for the fake, on /pay) where the shopper enters payment details */
  createHostedSession(input: { orderNumber: string; amountFils: number; returnUrl: string; ref: string }): HostedSession;
  refund(input: { ref: string; amountFils: number }): Promise<{ ok: boolean }>;
}
export interface WebhookEvent { id: string; ref: string; result: 'succeeded' | 'failed'; amount_fils: number; ts: number }

const enc = new TextEncoder();
async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const signEvent = (body: string, ts: number, secret: string) => hmac(secret, `${ts}.${body}`);
/** True only for a correct signature on a recent event. Old events are refused so a captured webhook cannot be replayed later. */
export async function verifyEvent(body: string, signature: string, ts: number, secret: string, nowMs = Date.now(), toleranceSec = 300): Promise<boolean> {
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > toleranceSec) return false;
  const want = await signEvent(body, ts, secret); if (want.length !== signature.length) return false;
  let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ signature.charCodeAt(i); return diff === 0;
}
/** Demo provider: a page inside this app plays the role of the provider's hosted page. Never takes a card number. */
export const fakePsp: PaymentAdapter = {
  name: 'fake',
  createHostedSession: ({ ref, returnUrl }) => ({ ref, url: `/pay/${ref}?return=${encodeURIComponent(returnUrl)}` }),
  async refund() { return { ok: true }; },
};
