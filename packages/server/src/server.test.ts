import { describe, expect, it } from 'vitest';
import { FakeProvider } from './providers/fake';
import { StripeProvider } from './providers/stripe';
import { FakeCardTerminal, StripeTerminal } from './providers/terminal';
import { FakeAsp } from './providers/asp';
import { hmacSha256Hex } from './providers/types';
import { HttpError, cardMachine, einvoiceIssue, terminalCharge, leadCreate, payReserve, payStart, pspWebhook, refundCreate, type Ctx, type Repo } from './handlers/index';

const A = '11111111-1111-4111-8111-111111111111';
const BILL = '22222222-2222-4222-8222-222222222222';
const VENUE = '33333333-3333-4333-8333-333333333333';

function memoryRepo(over: Partial<Repo> = {}) {
  const state = {
    events: new Set<string>(), marked: [] as [string, string | null][], captured: [] as string[], released: [] as string[],
    attempt: { id: A, payerUserId: 'guest-1', venueId: VENUE, amountMinor: 10_000, currency: 'AED', status: 'reserved', psp: 'fake', sessionRef: null as string | null, paymentRef: 'pi_1' as string | null, refundedMinor: 0 },
    refunds: new Map<string, { id: string; status: string }>(), reserveArgs: null as unknown, einvoice: null as unknown,
  };
  const repo: Repo = {
    rateLimit: async () => true,
    bindGuest: async () => null,
    billVenue: async () => VENUE,
    memberDiscount: async () => null,
    dinerId: async () => null,
    reserve: async (_jwt, a) => { state.reserveArgs = a; return { id: A, amountMinor: a.shareMinor + a.tipMinor - a.memberDiscountMinor, status: 'reserved' }; },
    attempt: async (id) => (id === A ? { ...state.attempt } : null),
    setPending: async (_id, _psp, ref) => { state.attempt.status = 'pending'; state.attempt.sessionRef = ref; },
    recordEvent: async (p, id) => { const k = `${p}:${id}`; if (state.events.has(k)) return false; state.events.add(k); return true; },
    markEvent: async (_p, id, err) => { state.marked.push([id, err]); },
    attemptBySession: async () => A,
    capture: async (id) => { state.captured.push(id); },
    release: async (id) => { state.released.push(id); },
    staffRole: async (uid) => (uid === 'mgr' ? 'manager' : uid === 'waiter' ? 'waiter' : null),
    staffId: async () => 'staff-1',
    createRefund: async (r) => { const ex = state.refunds.get(r.idempotencyKey); if (ex) return { ...ex, created: false }; const n = { id: `rf-${state.refunds.size + 1}`, status: 'requested' }; state.refunds.set(r.idempotencyKey, n); return { ...n, created: true }; },
    setRefund: async () => undefined,
    refundByPspRef: async () => null,
    updateSubscription: async () => undefined,
    insertLead: async () => undefined,
    openCase: async () => 'CASE-1001',
    notifyTable: async () => undefined,
    guestBound: async (uid) => uid === 'guest-1',
    terminalReader: async () => ({ adapter: 'stripe_terminal', ref: 'tmr_123' }),
    markTerminal: async (id) => { state.attempt.status = 'pending'; void id; },
    billVersion: async () => 7,
    invoiceSource: async () => ({ orgId: 'o1', venueId: VENUE, status: 'captured', shareMinor: 25190, method: 'card', currency: 'AED', receiptNo: 'HLK-000001', vatRateBp: 500,
      seller: { legalName: 'Harbour Lane Kitchen LLC', trn: '100000000000003', street: 'Harbour Lane 1', city: 'Dubai', emirate: 'DXB' as const },
      bill: { totalMinor: 25190, vatMinor: 1200, chargesMinor: 2290, discountMinor: 0, lines: [{ name: 'Grilled halloumi', qty: 2, amountMinor: 8400 }, { name: 'Lamb', qty: 1, amountMinor: 14500 }] }, existing: null }),
    nextEInvoiceNumber: async () => 'INV-2027-000001',
    saveEInvoice: async (r) => { state.einvoice = r; },
    ...over,
  };
  return { repo, state };
}

const ctx = (userId: string | null): Ctx => ({ userId, jwt: userId ? 'jwt' : null, ip: '1.2.3.4', appUrl: 'https://app.example' });

describe('psp-webhook (fake provider, signed)', () => {
  const psp = new FakeProvider('whsec_test', 'https://app.example');
  const body = JSON.stringify({ id: 'evt_1', type: 'captured', attemptId: A, method: 'card' });

  it('rejects a bad or missing signature', async () => {
    const { repo, state } = memoryRepo();
    await expect(pspWebhook(body, new Headers({ 'x-fake-signature': 't=1,v1=deadbeef' }), repo, psp)).rejects.toBeInstanceOf(HttpError);
    await expect(pspWebhook(body, new Headers(), repo, psp)).rejects.toMatchObject({ code: 'BAD_SIGNATURE' });
    expect(state.captured).toEqual([]);
  });
  it('rejects a signature older than 5 minutes (replay)', async () => {
    const { repo } = memoryRepo();
    const old = await psp.sign(body, Math.floor(Date.now() / 1000) - 600);
    await expect(pspWebhook(body, new Headers({ 'x-fake-signature': old }), repo, psp)).rejects.toMatchObject({ code: 'BAD_SIGNATURE' });
  });
  it('captures once even when the event is delivered twice', async () => {
    const { repo, state } = memoryRepo();
    const h = new Headers({ 'x-fake-signature': await psp.sign(body) });
    expect(await pspWebhook(body, h, repo, psp)).toEqual({ ok: true });
    expect(await pspWebhook(body, h, repo, psp)).toEqual({ ok: true, duplicate: true });
    expect(state.captured).toEqual([A]);
    expect(state.marked).toEqual([['evt_1', null]]);
  });
  it('records handler failures for the retry job instead of failing the PSP call', async () => {
    const { repo, state } = memoryRepo({ capture: async () => { throw new Error('db down'); } });
    const h = new Headers({ 'x-fake-signature': await psp.sign(body) });
    expect(await pspWebhook(body, h, repo, psp)).toEqual({ ok: true });
    expect(state.marked).toEqual([['evt_1', 'db down']]);
  });
});

describe('stripe adapter signature check (no network)', () => {
  it('accepts a correctly signed payload and maps checkout.session.completed', async () => {
    const s = new StripeProvider('sk_test_x', 'whsec_x');
    const raw = JSON.stringify({ id: 'evt_s', type: 'checkout.session.completed', data: { object: { id: 'cs_1', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_9', metadata: { attempt_id: A } } } });
    const t = Math.floor(Date.now() / 1000);
    const ok = await s.verifyWebhook(raw, new Headers({ 'stripe-signature': `t=${t},v1=${await hmacSha256Hex('whsec_x', `${t}.${raw}`)}` }));
    expect(ok).toMatchObject({ type: 'payment.captured', attemptId: A, paymentRef: 'pi_9' });
    const bad = await s.verifyWebhook(raw, new Headers({ 'stripe-signature': `t=${t},v1=00` }));
    expect(bad).toBeNull();
  });
  it('refuses to start without a secret key', () => {
    expect(() => new StripeProvider('', 'x')).toThrow();
  });
});

describe('pay-reserve / pay-start', () => {
  it('requires a signed-in (anonymous) guest and never trusts a client discount', async () => {
    const { repo, state } = memoryRepo({ memberDiscount: async () => ({ dinerId: 'd1', discountMinor: 2000 }) });
    const input = { billId: BILL, billVersion: 1, mode: 'custom', shareMinor: 10_000, tipMinor: 0, idempotencyKey: 'key-12345', discountMinor: 999_999 };
    await expect(payReserve(input, ctx(null), repo)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await payReserve({ ...input, applyMemberDiscount: true }, ctx('guest-1'), repo);
    expect((state.reserveArgs as { memberDiscountMinor: number }).memberDiscountMinor).toBe(2000); // from the server, not 999999
  });
  it('maps database errors to API codes', async () => {
    const { repo } = memoryRepo({ reserve: async () => { throw new Error('EXCEEDS_REMAINING:500'); } });
    await expect(payReserve({ billId: BILL, billVersion: 1, mode: 'full', shareMinor: 100, tipMinor: 0, idempotencyKey: 'key-12345' }, ctx('g'), repo)).rejects.toMatchObject({ status: 409, code: 'EXCEEDS_REMAINING' });
  });
  it('only the payer can start checkout; repeated starts reuse the session', async () => {
    const { repo, state } = memoryRepo();
    const psp = new FakeProvider('s', 'https://app.example');
    await expect(payStart({ attemptId: A, method: 'card', returnPath: '/t/x/return' }, ctx('someone-else'), repo, psp)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const r1 = await payStart({ attemptId: A, method: 'card', returnPath: '/t/x/return' }, ctx('guest-1'), repo, psp);
    const r2 = await payStart({ attemptId: A, method: 'card', returnPath: '/t/x/return' }, ctx('guest-1'), repo, psp);
    expect(r1.redirectUrl).toBe(r2.redirectUrl);
    expect(state.attempt.status).toBe('pending');
  });
});

describe('refund-create', () => {
  const psp = new FakeProvider('s', 'https://app.example');
  const cap = () => memoryRepo();
  it('waiters cannot refund; managers can, capped and idempotent', async () => {
    const { repo, state } = cap();
    state.attempt.status = 'captured';
    const body = { attemptId: A, amountMinor: 2000, reason: 'Dish sent back', idempotencyKey: 'refund-123' };
    await expect(refundCreate(body, ctx('waiter'), repo, psp)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(refundCreate({ ...body, amountMinor: 10_001 }, ctx('mgr'), repo, psp)).rejects.toMatchObject({ code: 'EXCEEDS_REMAINING' });
    const r1 = await refundCreate(body, ctx('mgr'), repo, psp);
    const r2 = await refundCreate(body, ctx('mgr'), repo, psp);
    expect(r1.refundId).toBe(r2.refundId);
    expect(state.refunds.size).toBe(1);
  });
});

describe('lead-create', () => {
  it('requires explicit contact consent', async () => {
    const { repo } = memoryRepo();
    const lead = { name: 'Test', venueName: 'Cafe', phone: '+971500000000', email: '', city: 'Dubai', tablesBucket: '0-10', products: [], posSystem: '', consentContact: false };
    await expect(leadCreate(lead, ctx(null), repo)).rejects.toBeTruthy();
    await expect(leadCreate({ ...lead, consentContact: true }, ctx(null), repo)).resolves.toEqual({ ok: true });
  });
});

describe('card-machine', () => {
  it('only a guest bound to the table can page its server', async () => {
    const T = '44444444-4444-4444-8444-444444444444';
    const sent: string[] = [];
    const { repo } = memoryRepo({ notifyTable: async (t) => { sent.push(t); } });
    await expect(cardMachine({ tableId: T }, ctx('stranger'), repo)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(cardMachine({ tableId: T }, ctx('guest-1'), repo)).resolves.toEqual({ ok: true });
    expect(sent).toEqual([T]);
  });
});

describe('terminal-charge (card reader)', () => {
  const body = { billId: BILL, amountMinor: 5000, tipMinor: 500, idempotencyKey: 'tap-12345' };
  it('only staff; the amount is held on the bill (current version) before the reader is asked', async () => {
    const { repo, state } = memoryRepo();
    await expect(terminalCharge(body, ctx('guest-1'), repo, new FakeCardTerminal())).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const r = await terminalCharge(body, ctx('waiter'), repo, new FakeCardTerminal());
    expect(r).toEqual({ result: 'approved', attemptId: A });
    expect((state.reserveArgs as { billVersion: number; shareMinor: number; tipMinor: number })).toMatchObject({ billVersion: 7, shareMinor: 5000, tipMinor: 500 });
    expect(state.captured).toEqual([A]);
  });
  it('a declined card releases the hold', async () => {
    const { repo, state } = memoryRepo();
    expect((await terminalCharge(body, ctx('mgr'), repo, new FakeCardTerminal('declined'))).result).toBe('declined');
    expect(state.released).toEqual([A]);
  });
  it('Stripe Terminal: card_present PaymentIntent in the venue currency, then the registered reader; result comes by webhook', async () => {
    const calls: { url: string; body: string; key: string | null }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body), key: (init.headers as Record<string, string>)['Idempotency-Key'] ?? null });
      return new Response(JSON.stringify(url.endsWith('payment_intents') ? { id: 'pi_77' } : { id: 'tmr_123' }), { status: 200 });
    }) as unknown as typeof fetch;
    const t = new StripeTerminal('sk_test_x', fake);
    const r = await t.charge({ attemptId: A, amountMinor: 5500, currency: 'KWD', readerRef: 'tmr_123', idempotencyKey: 'tap-1' });
    expect(r).toEqual({ ref: 'pi_77', status: 'pending' });
    expect(calls[0]!.body).toContain('payment_method_types%5B%5D=card_present');
    expect(calls[0]!.body).toContain('currency=kwd');
    expect(calls[0]!.body).toContain(`metadata%5Battempt_id%5D=${A}`);
    expect(calls[1]!.url).toBe('https://api.stripe.com/v1/terminal/readers/tmr_123/process_payment_intent');
    expect(calls.map((c) => c.key)).toEqual(['pi:tap-1', 'reader:tap-1']);
    await expect(t.charge({ attemptId: A, amountMinor: 1, currency: 'AED', readerRef: null, idempotencyKey: 'x' })).rejects.toThrow('NO_READER');
  });
  it('webhook maps a card_present payment_intent.succeeded to a capture; online checkout intents are ignored', async () => {
    const s = new StripeProvider('sk_test_x', 'whsec_x');
    const sign = async (raw: string) => { const t0 = Math.floor(Date.now() / 1000); return new Headers({ 'stripe-signature': `t=${t0},v1=${await hmacSha256Hex('whsec_x', `${t0}.${raw}`)}` }); };
    const ok = JSON.stringify({ id: 'evt_t', type: 'payment_intent.succeeded', data: { object: { id: 'pi_77', payment_method_types: ['card_present'], metadata: { attempt_id: A } } } });
    expect(await s.verifyWebhook(ok, await sign(ok))).toMatchObject({ type: 'payment.captured', attemptId: A, paymentRef: 'pi_77' });
    const online = JSON.stringify({ id: 'evt_o', type: 'payment_intent.succeeded', data: { object: { id: 'pi_9', payment_method_types: ['card'], metadata: { attempt_id: A } } } });
    expect(await s.verifyWebhook(online, await sign(online))).toMatchObject({ type: 'ignored' });
  });
});

describe('einvoice-issue (UAE PINT AE)', () => {
  const buyer = { legalName: 'Gulf Events FZ-LLC', trn: '100200300400503', street: 'Khalifa Street 12', city: 'Abu Dhabi', emirate: 'AUH' };
  it('owner/manager only; validates the TRN; builds PINT AE, sends to the ASP and stores it', async () => {
    const { repo, state } = memoryRepo();
    await expect(einvoiceIssue({ attemptId: A, buyer }, ctx('waiter'), repo, new FakeAsp())).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(einvoiceIssue({ attemptId: A, buyer: { ...buyer, trn: '12' } }, ctx('mgr'), repo, new FakeAsp())).rejects.toBeTruthy();
    const r = await einvoiceIssue({ attemptId: A, buyer }, ctx('mgr'), repo, new FakeAsp());
    expect(r).toMatchObject({ number: 'INV-2027-000001', status: 'accepted' });
    expect(r.xml).toContain('urn:peppol:pint:billing-1@ae-1');
    expect((state.einvoice as { asp: string; buyer: { trn: string } })).toMatchObject({ asp: 'fake_asp', buyer: { trn: '100200300400503' } });
  });
});
