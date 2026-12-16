import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeHttpKit, type HttpKit } from '../../src/data/server/testkit';
import { Auth } from '../src/auth.ts';
import { DbFileStore } from '../src/files.ts';
import { createApp } from '../src/http.ts';
import { Scheduler, standardJobs } from '../src/jobs.ts';

const port = Number(process.env.SUITE_PGPORT ?? 0);
describe.skipIf(!port || process.env.SUITE_KIT !== 'http')('the Node server against a real database', () => {
  let k: HttpKit; let base = '';
  const call = async (path: string, body: unknown = {}, headers: Record<string, string> = {}, method = 'POST') => { const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }); let j: Record<string, any> = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j, headers: r.headers }; };
  const login = async (email: string) => { await k.db.owner((q) => q('delete from server.login_code where email = $1', [email])); await call('/auth/otp', { email }); const r = await call('/auth/verify', { email, token: k.sent.get(email) }); return r.j.access_token as string; };
  beforeAll(async () => { k = makeHttpKit(port); base = await k.base(); });
  afterAll(async () => { await k.close(); });

  it('sign-in: unknown people are refused, one code a minute, five wrong tries lock the code, a code works once and expires', async () => {
    expect((await call('/auth/otp', { email: 'nobody@nowhere.example' })).status).toBe(400); expect((await call('/auth/otp', { email: 'not an email' })).status).toBe(400);
    await k.db.owner((q) => q("delete from server.login_code where email = 'sana@demo.ae'")); expect((await call('/auth/otp', { email: 'sana@demo.ae' })).status).toBe(200); expect((await call('/auth/otp', { email: 'sana@demo.ae' })).status).toBe(429);
    for (let i = 0; i < 5; i++) expect((await call('/auth/verify', { email: 'sana@demo.ae', token: '000000' })).status).toBe(400);
    expect((await call('/auth/verify', { email: 'sana@demo.ae', token: k.sent.get('sana@demo.ae') })).status).toBe(400);   // locked even with the right code
    const t = await login('omar@demo.ae'); expect(t).toBeTruthy(); expect((await call('/auth/verify', { email: 'omar@demo.ae', token: k.sent.get('omar@demo.ae') })).status).toBe(400);   // replay
    await k.db.owner((q) => q("delete from server.login_code where email = 'omar@demo.ae'")); await call('/auth/otp', { email: 'omar@demo.ae' }); await k.db.owner((q) => q("update server.login_code set expires_at = now() - interval '1 minute' where email = 'omar@demo.ae'"));
    expect((await call('/auth/verify', { email: 'omar@demo.ae', token: k.sent.get('omar@demo.ae') })).status).toBe(400);
    const stored = (await k.db.owner((q) => q("select code_hash from server.login_code limit 1"))).rows[0] as { code_hash?: string } | undefined; if (stored) expect(stored.code_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a token works until sign-out, then never again; tampered tokens and deactivated people are refused', async () => {
    const t = await login('karim@demo.ae'); expect((await call('/rpc/session_info', {}, { authorization: `Bearer ${t}` })).j.data.user.name).toBe('Karim');
    expect((await call('/rpc/session_info', {}, { authorization: `Bearer ${t.slice(0, -2)}xx` })).status).toBe(401);
    await call('/auth/logout', {}, { authorization: `Bearer ${t}` }); k.cfg.jwtTtlSeconds; expect((await call('/rpc/session_info', {}, { authorization: `Bearer ${t}` })).status).toBe(401);
    const t2 = await login('maya@demo.ae'); await k.db.owner((q) => q("update user_profile set active = false where email = 'maya@demo.ae'")); expect((await call('/rpc/session_info', {}, { authorization: `Bearer ${t2}` })).status).toBe(401);
    await k.db.owner((q) => q("update user_profile set active = true where email = 'maya@demo.ae'"));
    const all = await login('dana@demo.ae'); const other = await login('dana@demo.ae'); await call('/auth/logout-all', {}, { authorization: `Bearer ${all}` }); expect((await call('/auth/session', {}, { authorization: `Bearer ${other}` })).j.user).toBeNull();
  });

  it('the database decides: anonymous callers see nothing private, staff cannot call set-up functions, odd queries are refused', async () => {
    expect((await call('/rest', { table: 'user_profile', mode: 'select' })).j.data).toEqual([]); expect((await call('/rest', { table: 'login_code', mode: 'select' })).status).not.toBe(200);
    const t = await login('karim@demo.ae'); const auth = { authorization: `Bearer ${t}` };
    expect((await call('/rpc/bootstrap_company', { args: { p_name: 'Evil' } }, auth)).status).toBe(403);
    expect((await call('/rest', { table: 'user_profile', mode: 'delete' }, auth)).status).toBe(400); expect((await call('/rest', { table: 'user_profile; drop table x', mode: 'select' }, auth)).status).not.toBe(200);
    expect((await call('/rest', { table: 'company', mode: 'select', filters: [{ op: 'eq', col: "id' or '1'='1", val: 1 }] }, auth)).status).toBe(400);
    expect((await call('/rpc/pg_sleep', { args: { seconds: 5 } }, auth)).status).toBe(404); expect((await call('/rest', { table: 'pg_shadow', mode: 'select' }, auth)).status).not.toBe(200);
    expect(((await call('/rest', { table: 'company', mode: 'select' }, auth)).j.data as unknown[]).length).toBe(1);   // only their own company
  });

  it('functions: signed-in ones refuse anonymous callers; the payment callback takes a signed raw body in headers', async () => {
    expect((await call('/functions/hr-private', { op: 'read', employee_id: 'x' })).status).toBe(401); expect((await call('/functions/unknown', {})).status).toBe(404);
    const body = JSON.stringify({ id: 'evt-h', ref: 'nope', result: 'succeeded', amount_fils: 1 }); const ts = String(Math.floor(Date.now() / 1000));
    expect((await call('/functions/payment-webhook', body, { 'x-signature': 'bad', 'x-timestamp': ts })).status).toBe(401); expect((await call('/functions/payment-webhook', body)).status).toBe(401);
    const { signEvent } = await import('../../src/core/psp'); const sig = await signEvent(body, Number(ts), 'test-secret'); const ok = await call('/functions/payment-webhook', body, { 'x-signature': sig, 'x-timestamp': ts }); expect(ok.status).toBe(200); expect(typeof ok.j.data.result).toBe('string');
  });

  it('server-rendered storefront: real HTML for the shop, a sitemap, and 404 for an unknown shop', async () => {
    const r = await fetch(`${base}/s/gulf-trading`); expect(r.status).toBe(200); expect(r.headers.get('content-type')).toContain('text/html'); const h = await r.text(); expect(h).toContain('Gulf Coffee (demo)'); expect(h).toContain('rel="canonical"');
    const sm = await (await fetch(`${base}/s/gulf-trading/sitemap.xml`)).text(); expect(sm).toContain('<urlset'); expect((await fetch(`${base}/s/no-such-shop`)).status).toBe(404); expect((await fetch(`${base}/s/gulf-trading/p/not-a-product`)).status).toBe(404);
  });

  it('public API v1: an administrator makes a key, another system creates a lead and reads products with it, a wrong key or scope is refused', async () => {
    const t = await login('noura@demo.ae'); const mk = async (scopes: string[]) => (await call('/rpc/api_key_create', { args: { p_name: `v1-${scopes[0]}`, p_scopes: scopes } }, { authorization: `Bearer ${t}` })).j.data as string;
    const w = await mk(['write_leads']); const r = await mk(['read_products', 'read_leads']); const g = (path: string, key?: string) => call(path, {}, key ? { authorization: `Bearer ${key}` } : {}, 'GET');
    expect((await g('/v1/leads')).status).toBe(401); expect((await g('/v1/leads', 'sk_nope')).status).toBe(403);
    const created = await call('/v1/leads', { last_name: 'V1Lead', email: 'v1lead@x.ae' }, { authorization: `Bearer ${w}` }); expect(created.status).toBe(200); expect(created.j.duplicate).toBe(false);
    expect((await call('/v1/leads', { last_name: 'V1Lead', email: 'v1lead@x.ae' }, { authorization: `Bearer ${w}` })).j.duplicate).toBe(true);
    expect((await call('/v1/leads', { last_name: '' }, { authorization: `Bearer ${w}` })).status).toBe(400); expect((await g('/v1/leads', w)).status).toBe(403);
    const leads = await g('/v1/leads', r); expect(leads.status).toBe(200); expect(leads.j.some((l: { last_name: string }) => l.last_name === 'V1Lead')).toBe(true);
    expect(Array.isArray((await g('/v1/products', r)).j)).toBe(true); expect((await g('/v1/orders', r)).status).toBe(403); expect((await g('/v1/openapi.json')).j.paths['/v1/leads'].post).toBeTruthy(); expect((await g('/v1/nothing', r)).status).toBe(404);
  });

  it('limits and headers: big bodies are refused, no CORS without an allow list, security headers are set, health works', async () => {
    expect((await call('/rest', 'x'.repeat(1_100_000))).status).toBe(413); const r = await fetch(`${base}/healthz`, { headers: { origin: 'https://evil.example' } });
    expect(r.status).toBe(200); expect(r.headers.get('access-control-allow-origin')).toBeNull(); expect(r.headers.get('x-frame-options')).toBe('DENY'); expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(r.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/); expect((await fetch(`${base}/healthz`, { headers: { 'x-request-id': 'trace-12345678' } })).headers.get('x-request-id')).toBe('trace-12345678'); expect((await fetch(`${base}/healthz`, { headers: { 'x-request-id': 'bad id\t' } })).headers.get('x-request-id')).not.toBe('bad id');
    expect((await fetch(`${base}/metrics`)).status).toBe(401);
    const mt = await fetch(`${base}/metrics`, { headers: { authorization: `Bearer ${k.cfg.cronSecret}` } }); expect(mt.status).toBe(200); expect(await mt.text()).toContain('http_requests_total');
  });

  it('serverless parts: /cron needs the secret and runs due jobs once; files can live in the database; a base path is stripped', async () => {
    const sched = new Scheduler(k.db, [{ name: 'test-job', everyMs: 3_600_000, run: async () => 'ok' }], () => undefined);
    const cfg = { ...k.cfg, basePath: '/api', cronSecret: 'cron-test-secret' }; const store = new DbFileStore(k.db);
    const app = createApp(cfg, k.db, k.cat, new Auth(k.db, cfg, { send: async () => undefined } as never), () => undefined, store, () => sched.runDue()); await new Promise<void>((ok) => app.listen(0, '127.0.0.1', ok)); const u = `http://127.0.0.1:${(app.address() as { port: number }).port}`;
    expect((await fetch(`${u}/api/cron`)).status).toBe(401); expect((await fetch(`${u}/api/cron`, { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
    const first = await fetch(`${u}/api/cron`, { headers: { authorization: 'Bearer cron-test-secret' } }); expect(first.status).toBe(200); expect(((await first.json()) as { ran: string[] }).ran).toContain('test-job');
    expect(((await (await fetch(`${u}/api/cron`, { headers: { authorization: 'Bearer cron-test-secret' } })).json()) as { ran: string[] }).ran).not.toContain('test-job');
    expect((await fetch(`${u}/api/healthz`)).status).toBe(200);
    await store.put('t/blob-1', Buffer.from('abc')); expect(await store.has('t/blob-1')).toBe(true); const chunks: Buffer[] = []; for await (const c of await store.stream('t/blob-1')) chunks.push(c as Buffer); expect(Buffer.concat(chunks).toString()).toBe('abc');
    await store.remove('t/blob-1'); expect(await store.has('t/blob-1')).toBe(false); await k.db.owner((q) => q("delete from server.job_run where job = 'test-job'")); await new Promise<void>((ok) => app.close(() => ok()));
  });

  it('serves the built app from a folder, falls back to index.html, and never leaves the folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'suite-static-')); writeFileSync(join(dir, 'index.html'), '<h1>app</h1>'); writeFileSync(join(dir, 'secret-outside.txt'), 'no');
    const app = createApp({ ...k.cfg, staticDir: dir }, k.db, k.cat, new Auth(k.db, k.cfg, { send: async () => undefined } as never), () => undefined); await new Promise<void>((ok) => app.listen(0, '127.0.0.1', ok)); const p = (app.address() as { port: number }).port;
    expect(await (await fetch(`http://127.0.0.1:${p}/crm/leads`)).text()).toContain('<h1>app</h1>'); const t = await fetch(`http://127.0.0.1:${p}/..%2F..%2Fetc%2Fpasswd`); expect(await t.text()).toContain('<h1>app</h1>');
    await new Promise<void>((ok) => app.close(() => ok())); void createServer;
  });

  it('scheduled jobs run once at a time and are recorded', async () => {
    const jobs = standardJobs(k.db, k.cat); const sch = new Scheduler(k.db, jobs, () => undefined); for (const j of jobs) await sch.runOnce(j);
    const runs = (await k.db.owner((q) => q('select job, ok, detail from server.job_run order by id'))).rows as { job: string; ok: boolean; detail: string }[]; expect(runs.map((r) => r.job)).toEqual(jobs.map((j) => j.name)); expect(runs.every((r) => r.ok)).toBe(true);
  });

  it('MCP: an assistant lists tools and reads leads with a key, and a key without the scope is refused', async () => {
    const t = await login('noura@demo.ae'); const auth = { authorization: `Bearer ${t}` };
    const key = (await call('/rpc/api_key_create', { args: { p_name: 'Assistant', p_scopes: ['read_leads'] } }, auth)).j.data as string; expect(key.startsWith('sk_')).toBe(true);
    const rpc = (body: unknown, k?: string) => call('/mcp', body, k ? { authorization: `Bearer ${k}` } : {});
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).j.result.serverInfo.name).toBe('business-suite');
    expect((await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).j.result.tools.map((x: { name: string }) => x.name)).toEqual(['list_leads', 'list_contacts', 'list_products', 'list_orders']);
    expect((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    const ok = (await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_leads', arguments: {} } }, key)).j.result; expect(ok.isError).toBeUndefined(); expect(Array.isArray(JSON.parse(ok.content[0].text))).toBe(true);
    expect((await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_contacts', arguments: {} } }, key)).j.result.isError).toBe(true);
    expect((await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_leads', arguments: {} } })).j.result.isError).toBe(true);
    expect((await rpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'list_leads', arguments: {} } }, 'sk_wrong')).j.result.isError).toBe(true);
    expect((await rpc({ jsonrpc: '2.0', id: 7, method: 'nope' })).j.error.code).toBe(-32601);
  });

  it('provider queues: live SMS and push alerts are sent by the server, inbound mail is logged, a card is read, a quote becomes a PDF', async () => {
    const { dispatchProvider, makeProviders } = await import('../src/providers.ts'); const sent: string[] = [];
    const p = { ...makeProviders({}), sms: { send: async (to: string) => { if (/9999$/.test(to)) throw new Error('refused'); sent.push(to); } }, push: { send: async (m: { title: string }) => { sent.push(m.title); } } };
    const co = (await k.db.owner((q) => q('select company_id from user_profile where email = $1', ['noura@demo.ae']))).rows[0] as { company_id: string };
    await k.db.owner(async (q) => { await q("insert into integration_conn (company_id, provider, account, live) values ($1, 'sms', 'test', true) on conflict (company_id, provider) do update set live = true", [co.company_id]);
      await q("insert into sms_message (company_id, to_phone, body, status) values ($1, '+971501110000', 'one', 'queued'), ($1, '+971501119999', 'two', 'queued')", [co.company_id]); });
    expect(await dispatchProvider(k.db, k.cat, p, 'sms')).toBe('1 sent, 1 failed'); expect(sent).toEqual(['+971501110000']);
    const st = (await k.db.owner((q) => q("select to_phone, status from sms_message where body in ('one','two') order by body"))).rows as { to_phone: string; status: string }[]; expect(st.map((r) => r.status)).toEqual(['sent', 'failed']);
    expect(await dispatchProvider(k.db, k.cat, p, 'sms')).toBe('0 sent, 0 failed');   // nothing is sent twice
    // inbound mail needs the shared secret and finds the company from the address
    process.env.INBOUND_EMAIL_SECRET = 'inbound-test-secret';
    const mail = { from: 'Someone <someone@new.example>', to: `log+${co.company_id}@mail.example`, subject: 'Hi', text: 'Hello', message_id: 'int-1' };
    expect((await call('/functions/email-inbound', mail)).status).toBe(401); expect((await call('/functions/email-inbound', mail, { 'x-inbound-secret': 'wrong' })).status).toBe(401);
    // a ticket by email with files, then a reply that quotes the history
    const sec = { 'x-inbound-secret': 'inbound-test-secret' }; const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n').toString('base64');
    const tk = await call('/functions/email-inbound', { from: 'Lina <lina@new.example>', to: `help+${co.company_id}@mail.example`, subject: 'Broken scanner', text: 'It will not scan', message_id: 'int-t1', attachments: [{ name: 'photo.pdf', type: 'application/pdf', base64: pdf }, { name: 'bad.exe', type: 'application/x-msdownload', base64: 'AAAA' }] }, sec);
    expect(tk.j.data.result).toBe('ticket'); expect(tk.j.data.files).toBe(1);
    const num = (await k.db.owner((q) => q("select number from ticket where requester_email = 'lina@new.example'"))).rows[0].number as number;
    const rp = await call('/functions/email-inbound', { from: 'lina@new.example', to: `help+${co.company_id}@mail.example`, subject: `Re: [Ticket #${num}]`, text: 'Still broken\n\nOn Mon, 3 Dec 2026, Support wrote:\n> We will look', message_id: 'int-t2' }, sec); expect(rp.j.data.result).toBe('ticket_reply');
    expect((await k.db.owner((q) => q("select c.body from ticket_comment c join ticket t on t.id = c.ticket_id where t.requester_email = 'lina@new.example' and c.from_customer"))).rows[0].body).toBe('Still broken');
    expect((await k.db.owner((q) => q("select count(*)::int n from attachment where parent_type = 'ticket'"))).rows[0].n).toBe(1);
    // the customer adds a file on the public help page with their private link
    const tok = (await k.db.owner((q) => q("select portal_token from ticket where requester_email = 'lina@new.example'"))).rows[0].portal_token as string;
    await k.db.owner((q) => q("insert into desk_setting (company_id, portal_enabled, portal_slug) values ($1, true, 'int-help') on conflict (company_id) do update set portal_enabled = true, portal_slug = 'int-help'", [co.company_id]));
    const put = async (qs: Record<string, string>, type: string, body: Buffer) => { const r = await fetch(`${base}/portal/ticket-file?${new URLSearchParams(qs)}`, { method: 'PUT', headers: { 'content-type': type }, body }); return { status: r.status, j: await r.json().catch(() => ({})) as { data?: { id: string }; message?: string } }; };
    const good = { slug: 'int-help', number: String(num), token: tok, name: 'receipt.pdf' };
    { const bad = await put({ ...good, token: 'f'.repeat(32) }, 'application/pdf', Buffer.from(pdf, 'base64')); expect([bad.status, bad.j.message]).toEqual([400, 'NOT_FOUND']); }
    expect((await put(good, 'application/pdf', Buffer.from('not a pdf'))).status).toBeGreaterThanOrEqual(400);
    expect((await put(good, 'application/pdf', Buffer.from(pdf, 'base64'))).j.data?.id).toBeTruthy();
    const pst = (await call('/rpc/portal_ticket_status', { args: { p_slug: 'int-help', p_number: num, p_token: tok } })).j.data as { files: { name: string }[] }; expect(pst.files.map((f) => f.name).sort()).toEqual(['photo.pdf', 'receipt.pdf']);
    await k.db.owner((q) => q("delete from attachment where name = 'receipt.pdf'"));
    expect((await call('/functions/email-inbound', mail, { 'x-inbound-secret': 'inbound-test-secret' })).j.data.result).toBe('unmatched'); expect((await call('/functions/email-inbound', { ...mail, to: 'nobody@x.example' }, { 'x-inbound-secret': 'inbound-test-secret' })).status).toBe(400);
    // card scan and quote pdf need a signed-in person
    const t = await login('noura@demo.ae'); const auth = { authorization: `Bearer ${t}` };
    expect((await call('/functions/card-scan', { text: 'Omar Said\nomar@said.ae' })).status).toBe(401);
    expect((await call('/functions/card-scan', { text: 'Omar Said\nBuyer\nomar@said.ae\n+971 55 111 2222' }, auth)).j.data.card).toMatchObject({ email: 'omar@said.ae', first_name: 'Omar' }); expect((await call('/functions/card-scan', { image_base64: 'AAAA' }, auth)).status).toBe(422);
    let q = (await call('/rest', { table: 'quote_v', mode: 'select', limit: 1 }, auth)).j.data as { id: string }[];
    if (!q.length) { const acc = (await call('/rpc/record_create', { args: { p_object: 'account', p_values: { name: 'PDF Test Co' } } }, auth)).j.data as string; const opp = { id: (await call('/rpc/record_create', { args: { p_object: 'opportunity', p_values: { name: 'PDF deal', account_id: acc, amount: 1000, close_date: '2026-12-20' } } }, auth)).j.data as string }; const qid = (await call('/rpc/quote_save', { args: { p_id: null, p_header: { opportunity_id: opp.id, discount_bp: 0, shipping_fils: 0 }, p_lines: [{ product_id: null, description: 'Item', qty: 1, unit_price: 10000, discount_bp: 0 }], p_version: 0 } }, auth)).j.data as string; q = [{ id: qid }]; }
    expect(q.length).toBeGreaterThan(0); { const pdf = (await call('/functions/quote-pdf', { id: q[0].id }, auth)).j.data; expect(pdf.mime).toBe('application/pdf'); expect(Buffer.from(pdf.base64, 'base64').toString('latin1').startsWith('%PDF-1.4')).toBe(true); }
    expect((await call('/functions/quote-pdf', { id: 'not-a-uuid' }, auth)).status).toBe(400);
    await k.db.owner(async (q2) => { await q2("delete from sms_message where body in ('one','two')"); await q2("delete from email_log where message_id = 'int-1'"); });
  });

  it('webhooks are really sent: signed, retried later when they fail, and private addresses are refused', async () => {
    const { dispatchWebhooks, hmacHex } = await import('../src/webhooks.ts');
    const co = (await k.db.owner((q) => q('select company_id from user_profile where email = $1', ['noura@demo.ae']))).rows[0] as { company_id: string };
    const w = (await k.db.owner((q) => q("insert into webhook (company_id, url, events, secret) values ($1, 'https://hooks.example/in', '{lead.created}', 'whsec_test') returning id", [co.company_id]))).rows[0] as { id: string };
    await k.db.owner((q) => q("insert into webhook_delivery (company_id, webhook_id, event, payload, signature) values ($1, $2, 'lead.created', '{\"a\":1}', 'sig1')", [co.company_id, w.id]));
    const seen: { url: string; headers: Record<string, string>; body: string }[] = []; let status = 500;
    const fetchFn = (async (url: string, init: { headers: Record<string, string>; body: string }) => { seen.push({ url, headers: init.headers, body: init.body }); return new Response('', { status }); }) as unknown as typeof fetch;
    expect(await dispatchWebhooks(k.db, { allowPrivate: true, fetchFn })).toBe('0 sent, 1 failed'); expect(seen[0]!.url).toBe('https://hooks.example/in'); expect(seen[0]!.headers['x-suite-signature-hmac']).toBe(`sha256=${hmacHex('whsec_test', seen[0]!.body)}`);
    expect(await dispatchWebhooks(k.db, { allowPrivate: true, fetchFn })).toBe('0 sent, 0 failed');   // waits before the next try
    await k.db.owner((q) => q("update webhook_delivery set last_attempt_at = now() - interval '5 minutes' where webhook_id = $1", [w.id])); status = 200;
    expect(await dispatchWebhooks(k.db, { allowPrivate: true, fetchFn })).toBe('1 sent, 0 failed');
    expect((await k.db.owner((q) => q('select status, attempts, response_code from webhook_delivery where webhook_id = $1', [w.id]))).rows[0]).toMatchObject({ status: 'sent', attempts: 2, response_code: 200 });
    await k.db.owner((q) => q("insert into webhook_delivery (company_id, webhook_id, event, payload, signature) values ($1, $2, 'ping', '{}', 's')", [co.company_id, w.id])); await k.db.owner((q) => q("update webhook set url = 'https://127.0.0.1/x' where id = $1", [w.id]));
    expect(await dispatchWebhooks(k.db, { fetchFn })).toBe('0 sent, 1 failed'); expect(seen).toHaveLength(2);   // never reached the stub: refused first
    await k.db.owner((q) => q('delete from webhook where id = $1', [w.id]));
  });
});
