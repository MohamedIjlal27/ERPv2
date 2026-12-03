import { z } from 'zod';
import { can, pintAeInvoiceXml, refundableMinor, type Action, type EInvoiceParty, type Emirate } from '@app/core';
import type { PaymentProvider } from '../providers/types';
import type { CardTerminal } from '../providers/terminal';
import type { AspProvider } from '../providers/asp';

/** Everything handlers need from storage. Implemented by supabaseRepo (prod) and MemoryRepo (tests). */
export interface Repo {
  rateLimit(key: string, limit: number, windowSec: number): Promise<boolean>;
  bindGuest(qrToken: string, userId: string): Promise<{ venueId: string; tableId: string; tableLabel: string } | null>;
  billVenue(billId: string): Promise<string | null>;
  memberDiscount(venueId: string, userId: string, shareMinor: number): Promise<{ dinerId: string; discountMinor: number } | null>;
  dinerId(userId: string): Promise<string | null>;
  reserve(userJwt: string, a: { billId: string; billVersion: number; mode: string; shareMinor: number; tipMinor: number; idempotencyKey: string; items: { bill_item_id: string; qty: number; amount_minor: number }[]; memberDiscountMinor: number; dinerId: string | null; points: number }): Promise<{ id: string; amountMinor: number; status: string }>;
  attempt(id: string): Promise<{ id: string; payerUserId: string | null; venueId: string; amountMinor: number; currency: string; status: string; psp: string; sessionRef: string | null; paymentRef: string | null; refundedMinor: number } | null>;
  setPending(id: string, psp: string, sessionRef: string, method: string): Promise<void>;
  recordEvent(provider: string, eventId: string, type: string, payload: unknown): Promise<boolean>;
  markEvent(provider: string, eventId: string, error: string | null): Promise<void>;
  attemptBySession(psp: string, sessionRef: string): Promise<string | null>;
  capture(attemptId: string, paymentRef: string, method: string, brand: string | null, last4: string | null): Promise<void>;
  release(attemptId: string, to: 'failed' | 'cancelled' | 'expired', code: string): Promise<void>;
  staffRole(userId: string, venueId: string): Promise<'owner' | 'manager' | 'cashier' | 'waiter' | null>;
  staffId(userId: string, venueId: string): Promise<string | null>;
  createRefund(r: { attemptId: string; venueId: string; amountMinor: number; reason: string; idempotencyKey: string; staffId: string }): Promise<{ id: string; created: boolean; status: string }>;
  setRefund(id: string, patch: { status: 'pending' | 'succeeded' | 'failed'; pspRefundRef?: string }): Promise<void>;
  refundByPspRef(ref: string): Promise<string | null>;
  updateSubscription(ref: string, status: string, periodEnd: string | null, chargedAt: string | null): Promise<void>;
  insertLead(l: z.infer<typeof LeadSchema>): Promise<void>;
  openCase(attemptId: string, reason: string, text: string): Promise<string>;
  notifyTable(tableId: string, type: 'assist', title: string, body: string): Promise<void>;
  guestBound(userId: string, tableId: string): Promise<boolean>;
  /** active reader registered for the venue (terminal_devices), if any */
  terminalReader(venueId: string): Promise<{ adapter: string; ref: string | null } | null>;
  markTerminal(attemptId: string, provider: string, ref: string): Promise<void>;
  billVersion(billId: string): Promise<number | null>;
  /** everything a tax invoice needs about a captured payment */
  invoiceSource(attemptId: string): Promise<{
    orgId: string; venueId: string; status: string; shareMinor: number; method: string | null; currency: string; receiptNo: string | null; vatRateBp: number;
    seller: { legalName: string; trn: string; street: string; city: string; emirate: Emirate };
    bill: { totalMinor: number; vatMinor: number; chargesMinor: number; discountMinor: number; lines: { name: string; qty: number; amountMinor: number }[] } | null;
    existing: { number: string; status: string; xml: string } | null;
  } | null>;
  nextEInvoiceNumber(orgId: string): Promise<string>;
  saveEInvoice(r: { orgId: string; venueId: string; attemptId: string; number: string; buyer: EInvoiceParty; totalMinor: number; currency: string; xml: string; asp: string; status: string; ref: string | null; message: string | null }): Promise<void>;
}

export interface Ctx {
  userId: string | null;
  jwt: string | null;
  ip: string;
  appUrl: string;
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, readonly detail?: unknown) {
    super(code);
  }
}

const uuid = z.string().uuid();
const minor = z.number().int().nonnegative().max(100_000_000);

/** Maps Postgres exceptions raised by the money functions to API error codes. */
function pgCode(e: unknown): HttpError {
  const m = e instanceof Error ? e.message : String(e);
  for (const code of ['BILL_NOT_FOUND', 'BILL_NOT_PAYABLE', 'BILL_CHANGED', 'EXCEEDS_REMAINING', 'BELOW_MINIMUM', 'ITEM_UNAVAILABLE', 'FORBIDDEN', 'NOT_FOUND']) {
    if (m.includes(code)) return new HttpError(code === 'FORBIDDEN' ? 403 : code === 'NOT_FOUND' || code === 'BILL_NOT_FOUND' ? 404 : 409, code);
  }
  return new HttpError(500, 'INTERNAL');
}

function needUser(ctx: Ctx): string {
  if (!ctx.userId || !ctx.jwt) throw new HttpError(401, 'UNAUTHENTICATED');
  return ctx.userId;
}

async function limit(repo: Repo, key: string, n: number, sec: number) {
  if (!(await repo.rateLimit(key, n, sec))) throw new HttpError(429, 'RATE_LIMITED');
}

// ---------------------------------------------------------------- guest-session
export const GuestSessionSchema = z.object({ qrToken: z.string().min(3).max(64).regex(/^[A-Za-z0-9_-]+$/) });
export async function guestSession(body: unknown, ctx: Ctx, repo: Repo) {
  const uid = needUser(ctx); // anonymous sign-in user
  await limit(repo, `gs:${ctx.ip}`, 60, 60);
  const { qrToken } = GuestSessionSchema.parse(body);
  const t = await repo.bindGuest(qrToken, uid);
  if (!t) throw new HttpError(404, 'NOT_FOUND');
  return t;
}

// ---------------------------------------------------------------- pay-reserve
export const ReserveSchema = z.object({
  billId: uuid,
  billVersion: z.number().int().positive(),
  mode: z.enum(['full', 'equal', 'items', 'custom']),
  shareMinor: minor.min(1),
  tipMinor: minor,
  idempotencyKey: z.string().min(8).max(100),
  items: z.array(z.object({ itemId: uuid, qty: z.number().positive().max(100), amountMinor: minor })).max(100).optional(),
  applyMemberDiscount: z.boolean().optional(),
  redeemPoints: z.number().int().nonnegative().max(10_000_000).optional(),
});
export async function payReserve(body: unknown, ctx: Ctx, repo: Repo) {
  const uid = needUser(ctx);
  await limit(repo, `pr:${uid}`, 30, 60);
  const i = ReserveSchema.parse(body);
  if (i.tipMinor > i.shareMinor * 2) throw new HttpError(422, 'TIP_TOO_HIGH'); // guards fat-finger tips
  const venueId = await repo.billVenue(i.billId);
  if (!venueId) throw new HttpError(404, 'BILL_NOT_FOUND');
  // member discount is computed here (service role, offers + schedule), never taken from the client
  const disc = i.applyMemberDiscount ? await repo.memberDiscount(venueId, uid, i.shareMinor) : null;
  const dinerId = disc?.dinerId ?? (i.redeemPoints ? await repo.dinerId(uid) : null);
  try {
    return await repo.reserve(ctx.jwt!, {
      billId: i.billId, billVersion: i.billVersion, mode: i.mode, shareMinor: i.shareMinor, tipMinor: i.tipMinor, idempotencyKey: i.idempotencyKey,
      items: (i.items ?? []).map((x) => ({ bill_item_id: x.itemId, qty: x.qty, amount_minor: x.amountMinor })),
      memberDiscountMinor: disc?.discountMinor ?? 0, dinerId, points: i.redeemPoints ?? 0,
    });
  } catch (e) {
    throw pgCode(e);
  }
}

// ---------------------------------------------------------------- pay-start
export const StartSchema = z.object({ attemptId: uuid, method: z.enum(['apple_pay', 'google_pay', 'card']), returnPath: z.string().startsWith('/').max(200), email: z.string().email().optional() });
export async function payStart(body: unknown, ctx: Ctx, repo: Repo, psp: PaymentProvider) {
  const uid = needUser(ctx);
  const i = StartSchema.parse(body);
  const a = await repo.attempt(i.attemptId);
  if (!a || a.payerUserId !== uid) throw new HttpError(404, 'NOT_FOUND');
  if (a.status === 'pending' && a.sessionRef) {
    // idempotent: same attempt -> same hosted session (Stripe returns it again for the same idempotency key)
  } else if (a.status !== 'reserved') {
    throw new HttpError(409, a.status === 'cancelled' ? 'BILL_CHANGED' : 'BILL_NOT_PAYABLE');
  }
  const s = await psp.createCheckout({
    attemptId: a.id, amountMinor: a.amountMinor, currency: a.currency, idempotencyKey: `start:${a.id}`, description: 'Restaurant bill',
    successUrl: `${ctx.appUrl}${i.returnPath}`, cancelUrl: `${ctx.appUrl}${i.returnPath}?cancelled=1`, customerEmail: i.email,
  });
  await repo.setPending(a.id, psp.id, s.sessionRef, i.method);
  return { redirectUrl: s.redirectUrl };
}

// ---------------------------------------------------------------- psp-webhook
/** Verify → ledger (dedupe) → apply → mark. Returns 2xx after the ledger insert so the PSP stops retrying. */
export async function pspWebhook(rawBody: string, headers: Headers, repo: Repo, psp: PaymentProvider) {
  const ev = await psp.verifyWebhook(rawBody, headers);
  if (!ev) throw new HttpError(400, 'BAD_SIGNATURE');
  const fresh = await repo.recordEvent(psp.id, ev.id, ev.type, ev.raw);
  if (!fresh) return { ok: true, duplicate: true };
  try {
    switch (ev.type) {
      case 'payment.captured': {
        const id = ev.attemptId ?? (await repo.attemptBySession(psp.id, ev.sessionRef));
        if (!id) throw new Error('attempt not found');
        await repo.capture(id, ev.paymentRef, ev.method, ev.brand, ev.last4);
        break;
      }
      case 'payment.failed': {
        const id = ev.attemptId ?? (await repo.attemptBySession(psp.id, ev.sessionRef));
        if (id) await repo.release(id, 'failed', ev.code);
        break;
      }
      case 'refund.succeeded':
      case 'refund.failed': {
        const rid = await repo.refundByPspRef(ev.refundRef);
        if (rid) await repo.setRefund(rid, { status: ev.type === 'refund.succeeded' ? 'succeeded' : 'failed' });
        break;
      }
      case 'subscription.updated':
        await repo.updateSubscription(ev.subscriptionRef, ev.status, ev.periodEnd, ev.chargedAt);
        break;
      default:
        break;
    }
    await repo.markEvent(psp.id, ev.id, null);
  } catch (e) {
    await repo.markEvent(psp.id, ev.id, e instanceof Error ? e.message : String(e)); // events-retry job picks it up
  }
  return { ok: true };
}

// ---------------------------------------------------------------- refund-create
export const RefundSchema = z.object({ attemptId: uuid, amountMinor: minor.min(1), reason: z.string().trim().min(2).max(300), idempotencyKey: z.string().min(8).max(100) });
export async function refundCreate(body: unknown, ctx: Ctx, repo: Repo, psp: PaymentProvider) {
  const uid = needUser(ctx);
  const i = RefundSchema.parse(body);
  const a = await repo.attempt(i.attemptId);
  if (!a || a.status !== 'captured' || !a.paymentRef) throw new HttpError(404, 'NOT_FOUND');
  const role = await repo.staffRole(uid, a.venueId);
  if (!can(role, 'payments.refund' satisfies Action)) throw new HttpError(403, 'FORBIDDEN');
  if (i.amountMinor > refundableMinor(a.amountMinor, a.refundedMinor)) throw new HttpError(409, 'EXCEEDS_REMAINING');
  const staffId = (await repo.staffId(uid, a.venueId))!;
  const r = await repo.createRefund({ attemptId: a.id, venueId: a.venueId, amountMinor: i.amountMinor, reason: i.reason, idempotencyKey: i.idempotencyKey, staffId });
  if (!r.created) return { refundId: r.id, status: r.status };
  try {
    const { refundRef } = await psp.refund({ paymentRef: a.paymentRef, amountMinor: i.amountMinor, idempotencyKey: `refund:${i.idempotencyKey}`, reason: i.reason });
    await repo.setRefund(r.id, { status: 'pending', pspRefundRef: refundRef }); // succeeded arrives by webhook
    return { refundId: r.id, status: 'pending' };
  } catch {
    await repo.setRefund(r.id, { status: 'failed' });
    throw new HttpError(502, 'PSP_ERROR');
  }
}

// ---------------------------------------------------------------- small guest actions
export const LeadSchema = z.object({
  name: z.string().trim().min(2).max(120), venueName: z.string().trim().min(2).max(160), phone: z.string().regex(/^\+?[0-9 ()-]{9,20}$/),
  email: z.union([z.literal(''), z.string().email()]), city: z.string().max(60), tablesBucket: z.enum(['none', '0-10', '11-20', '21-40', '40+']),
  products: z.array(z.string().max(60)).max(10), posSystem: z.string().max(120), consentContact: z.literal(true),
});
export async function leadCreate(body: unknown, ctx: Ctx, repo: Repo) {
  await limit(repo, `lead:${ctx.ip}`, 5, 3600);
  await repo.insertLead(LeadSchema.parse(body));
  return { ok: true };
}

export const CaseSchema = z.object({ attemptId: uuid, reason: z.enum(['charged_wrong', 'charged_twice', 'discount_missing', 'other']), text: z.string().max(1000) });
export async function reportProblem(body: unknown, ctx: Ctx, repo: Repo) {
  const uid = needUser(ctx);
  await limit(repo, `case:${uid}`, 5, 3600);
  const i = CaseSchema.parse(body);
  const a = await repo.attempt(i.attemptId);
  if (!a || a.payerUserId !== uid) throw new HttpError(404, 'NOT_FOUND');
  return { caseRef: await repo.openCase(a.id, i.reason, i.text.trim()) };
}

export const AssistSchema = z.object({ tableId: uuid });
export async function cardMachine(body: unknown, ctx: Ctx, repo: Repo) {
  const uid = needUser(ctx);
  await limit(repo, `assist:${uid}`, 3, 300);
  const { tableId } = AssistSchema.parse(body);
  if (!(await repo.guestBound(uid, tableId))) throw new HttpError(403, 'FORBIDDEN'); // only guests at that table
  await repo.notifyTable(tableId, 'assist', 'Guest wants the card machine', 'The guest prefers to pay with the card machine.');
  return { ok: true };
}

// ---------------------------------------------------------------- terminal-charge (card reader)
export const TerminalChargeSchema = z.object({ billId: uuid, amountMinor: minor.min(1), tipMinor: minor, idempotencyKey: z.string().min(8).max(100) });
/** Staff take a card payment on the venue's reader. Amount is held on the bill first, so QR and reader can never both take it. */
export async function terminalCharge(body: unknown, ctx: Ctx, repo: Repo, terminal: CardTerminal) {
  const uid = needUser(ctx);
  await limit(repo, `term:${uid}`, 30, 60);
  const i = TerminalChargeSchema.parse(body);
  if (i.tipMinor > i.amountMinor * 2) throw new HttpError(422, 'TIP_TOO_HIGH');
  const venueId = await repo.billVenue(i.billId);
  if (!venueId) throw new HttpError(404, 'BILL_NOT_FOUND');
  if (!(await repo.staffRole(uid, venueId))) throw new HttpError(403, 'FORBIDDEN');
  const reader = await repo.terminalReader(venueId);
  if (terminal.id !== 'fake_terminal' && !reader?.ref) throw new HttpError(409, 'NO_READER');
  let held;
  try {
    const version = await repo.billVersion(i.billId);
    held = await repo.reserve(ctx.jwt!, { billId: i.billId, billVersion: version ?? 0, mode: 'custom', shareMinor: i.amountMinor, tipMinor: i.tipMinor, idempotencyKey: i.idempotencyKey, items: [], memberDiscountMinor: 0, dinerId: null, points: 0 });
  } catch (e) {
    throw pgCode(e);
  }
  const a = await repo.attempt(held.id);
  if (!a) throw new HttpError(404, 'NOT_FOUND');
  if (a.status === 'captured') return { result: 'approved' as const, attemptId: a.id }; // replay of the same tap
  const r = await terminal.charge({ attemptId: a.id, amountMinor: a.amountMinor, currency: a.currency, readerRef: reader?.ref ?? null, idempotencyKey: i.idempotencyKey });
  await repo.markTerminal(a.id, terminal.id, r.ref);
  if (r.status === 'approved') await repo.capture(a.id, r.ref, 'card', null, null);
  if (r.status === 'declined') await repo.release(a.id, 'failed', 'PSP_DECLINED');
  return { result: r.status, attemptId: a.id };
}

// ---------------------------------------------------------------- einvoice-issue (UAE PINT AE, business customers)
export const EInvoiceSchema = z.object({
  attemptId: uuid,
  buyer: z.object({ legalName: z.string().min(2).max(120), trn: z.string().regex(/^\d{15}$/), street: z.string().min(2).max(120), city: z.string().min(2).max(60), emirate: z.enum(['AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ']) }),
});
export async function einvoiceIssue(body: unknown, ctx: Ctx, repo: Repo, asp: AspProvider) {
  const uid = needUser(ctx);
  await limit(repo, `einv:${uid}`, 20, 3600);
  const i = EInvoiceSchema.parse(body);
  const src = await repo.invoiceSource(i.attemptId);
  if (!src) throw new HttpError(404, 'NOT_FOUND');
  const role = await repo.staffRole(uid, src.venueId);
  if (role !== 'owner' && role !== 'manager') throw new HttpError(403, 'FORBIDDEN');
  if (src.status !== 'captured') throw new HttpError(409, 'BILL_NOT_PAYABLE');
  if (src.existing && src.existing.status !== 'rejected') return { number: src.existing.number, status: src.existing.status, xml: src.existing.xml };
  const whole = !!src.bill && src.bill.totalMinor === src.shareMinor;
  const vat = whole ? src.bill!.vatMinor : Math.round((src.shareMinor * src.vatRateBp) / (10_000 + src.vatRateBp));
  const number = await repo.nextEInvoiceNumber(src.orgId);
  const xml = pintAeInvoiceXml({
    number, uuid: crypto.randomUUID(), issueDate: new Date().toISOString().slice(0, 10), currency: src.currency, vatRateBp: src.vatRateBp,
    seller: src.seller, buyer: i.buyer, paymentMeans: src.method === 'cash' ? 'cash' : 'card',
    lines: whole ? src.bill!.lines : [{ name: `Share of bill ${src.receiptNo ?? ''}`.trim(), qty: 1, amountMinor: src.shareMinor }],
    chargesMinor: whole ? src.bill!.chargesMinor : 0, discountMinor: whole ? src.bill!.discountMinor : 0, vatMinor: vat, totalMinor: src.shareMinor,
  });
  const r = await asp.submit({ invoiceNumber: number, xml, sellerTrn: src.seller.trn, buyerTrn: i.buyer.trn });
  await repo.saveEInvoice({ orgId: src.orgId, venueId: src.venueId, attemptId: i.attemptId, number, buyer: i.buyer, totalMinor: src.shareMinor, currency: src.currency, xml, asp: asp.id, status: r.status, ref: r.ref, message: r.message });
  return { number, status: r.status, aspRef: r.ref, message: r.message, xml };
}

/** Turns handler results/errors into HTTP responses (used by the Edge Function wrappers). */
export async function respond(fn: () => Promise<unknown>, origin: string): Promise<Response> {
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store' };
  try {
    return new Response(JSON.stringify(await fn()), { status: 200, headers });
  } catch (e) {
    if (e instanceof HttpError) return new Response(JSON.stringify({ error: e.code }), { status: e.status, headers });
    if (e instanceof z.ZodError) return new Response(JSON.stringify({ error: 'INVALID_INPUT', fields: e.issues.map((x) => x.path.join('.')) }), { status: 422, headers });
    return new Response(JSON.stringify({ error: 'INTERNAL' }), { status: 500, headers }); // details stay in server logs, not the response
  }
}
