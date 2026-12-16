import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { HttpError } from './shared/handlers.ts';
import { Auth, AuthError } from './auth.ts';
import type { Config } from './config.ts';
import { Db, DbError } from './db.ts';
import { FUNCTIONS, depsFor } from './functions.ts';
import { Catalog, runRpc, runSpec, type Spec } from './query.ts';
import { renderProduct, renderShop, renderSitemap, type Catalog as ShopCatalog } from './storefront.ts';
import { handleMcp } from './mcp.ts';
import { OPENAPI } from './openapi.ts';
import { open as openFile, openProductImage, portalUpload, remove as removeFile, upload, type FileStore } from './files.ts';

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.map': 'application/json', '.txt': 'text/plain' };

/** Request counters for /metrics (per process; a serverless host gets one set per warm instance). */
class Metrics {
  started = Date.now(); total = 0; ms = 0; by = new Map<string, number>(); slow = 0;
  add(status: number, ms: number) { this.total++; this.ms += ms; const k = `${Math.floor(status / 100)}xx`; this.by.set(k, (this.by.get(k) ?? 0) + 1); if (ms > 1000) this.slow++; }
  text() { return [`# TYPE http_requests_total counter`, ...[...this.by].sort().map(([k, n]) => `http_requests_total{class="${k}"} ${n}`), `# TYPE http_request_ms_sum counter`, `http_request_ms_sum ${this.ms}`, `# TYPE http_slow_requests_total counter`, `http_slow_requests_total ${this.slow}`, `# TYPE process_uptime_seconds gauge`, `process_uptime_seconds ${Math.round((Date.now() - this.started) / 1000)}`, ''].join('\n'); }
}
class Limiter {
  private hits = new Map<string, { n: number; reset: number }>();
  allow(key: string, max: number, windowMs: number, now = Date.now()): boolean { const h = this.hits.get(key); if (!h || h.reset < now) { this.hits.set(key, { n: 1, reset: now + windowMs }); if (this.hits.size > 20_000) this.hits.clear(); return true; } h.n++; return h.n <= max; }
}
const statusOf = (e: DbError) => (e.code === '42501' || /^FORBIDDEN$|permission denied/.test(e.message) ? 403 : e.code === '42P01' || e.code === '42883' ? 404 : e.message === 'RATE_LIMITED' ? 429 : e.code?.startsWith('23') || e.code === 'P0001' || e.code === 'INVALID' ? 400 : 400);

type Log = (level: 'debug' | 'info' | 'warn' | 'error', m: string) => void;
export function createApp(cfg: Config, db: Db, cat: Catalog, auth: Auth, log: Log, files?: FileStore, jobsRunner?: () => Promise<string[]>): Server {
  return createServer(createHandler(cfg, db, cat, auth, log, files, jobsRunner));
}
/** The request listener on its own: a long-running server wraps it in an HTTP server, a serverless host calls it once per request. */
export function createHandler(cfg: Config, db: Db, cat: Catalog, auth: Auth, log: Log, files?: FileStore, jobsRunner?: () => Promise<string[]>): RequestListener {
  const limiter = new Limiter(); const metrics = new Metrics();
  const cors = (req: IncomingMessage, res: ServerResponse) => {
    const o = req.headers.origin; const allowed = cfg.allowedOrigins.includes('*') || (o && cfg.allowedOrigins.includes(o));
    if (o && allowed) { res.setHeader('access-control-allow-origin', o); res.setHeader('vary', 'origin'); }
    res.setHeader('access-control-allow-headers', 'authorization, content-type, x-signature, x-timestamp, x-cron-secret, x-request-id'); res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS'); res.setHeader('access-control-max-age', '600');
  };
  const send = (res: ServerResponse, status: number, body: unknown) => { const s = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(status === 413 ? { connection: 'close' } : {}) }); res.end(s); };
  const readBuffer = (req: IncomingMessage, limit: number): Promise<Buffer> => new Promise((ok, no) => {
    const parts: Buffer[] = []; let n = 0; let failed = false;
    req.on('data', (c: Buffer) => { n += c.length; if (n > limit) { if (!failed) { failed = true; no(new HttpError(413, 'TOO_LARGE')); req.pause(); } } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no);
  });
  const readBody = async (req: IncomingMessage): Promise<string> => (await readBuffer(req, cfg.bodyLimit)).toString('utf8');
  const json = <T,>(raw: string): T => { try { return (raw ? JSON.parse(raw) : {}) as T; } catch { throw new HttpError(400, 'INVALID_INPUT', 'json'); } };
  const bearer = (req: IncomingMessage) => { const h = req.headers.authorization; return h?.startsWith('Bearer ') ? h.slice(7) : undefined; };

  async function api(req: IncomingMessage, res: ServerResponse, path: string, ip: string, url: URL) {
    if (path.startsWith('/files')) return fileRoute(req, res, path, url);
    // shortcut: an inbound email with files may be larger than other bodies; the header only gates the size, the function checks the secret itself. Upgrade by verifying the secret here before reading.
    const raw = req.method === 'POST' ? (path === '/functions/email-inbound' && req.headers['x-inbound-secret'] ? (await readBuffer(req, 12 * 1024 * 1024)).toString('utf8') : await readBody(req)) : '';
    if (path.startsWith('/auth/')) {
      if (!limiter.allow(`auth:${ip}`, cfg.authRatePerMin, 60_000)) throw new AuthError(429, 'RATE_LIMITED');
      if (path === '/auth/customer/otp') { const b = json<{ slug: string; email: string }>(raw); await auth.requestCustomerCode(b.slug, b.email); return send(res, 200, { ok: true }); }
      if (path === '/auth/customer/verify') { const b = json<{ slug: string; email: string; token: string }>(raw); return send(res, 200, await auth.verifyCustomerCode(b.slug, b.email, b.token, String(req.headers['user-agent'] ?? ''))); }
      if (path === '/auth/otp') { await auth.requestCode(json<{ email: string }>(raw).email); return send(res, 200, { ok: true }); }
      if (path === '/auth/verify') { const b = json<{ email: string; token: string }>(raw); return send(res, 200, await auth.verifyCode(b.email, b.token, String(req.headers['user-agent'] ?? ''))); }
      const c = await auth.check(bearer(req));
      if (path === '/auth/session') return send(res, 200, c ? { user: { id: c.sub }, expires_at: c.exp } : { user: null });
      if (path === '/auth/logout') { if (c) await auth.logout(c); return send(res, 200, { ok: true }); }
      if (path === '/auth/logout-all') { if (c) await auth.logoutEverywhere(c); return send(res, 200, { ok: true }); }
      throw new HttpError(404, 'NOT_FOUND');
    }
    const token = bearer(req); const claims = token ? await auth.check(token) : null; if (token && !claims) throw new AuthError(401, 'JWT expired');
    const actor = claims ? ({ role: 'authenticated', sub: claims.sub } as const) : ({ role: 'anon' } as const);
    if (path === '/rest') return send(res, 200, { data: await runSpec(db, cat, actor, json<Spec>(raw)) });
    if (path.startsWith('/rpc/')) return send(res, 200, { data: await runRpc(db, cat, actor, decodeURIComponent(path.slice(5)), json<{ args?: Record<string, unknown> }>(raw).args ?? {}) });
    if (path.startsWith('/functions/')) {
      const name = decodeURIComponent(path.slice(11)); const f = FUNCTIONS[name]; if (!f) throw new HttpError(404, 'NOT_FOUND');
      if (f.needsUser && !claims) throw new HttpError(401, 'NOT_SIGNED_IN');
      const headers: Record<string, string | undefined> = {}; for (const k of ['x-signature', 'x-timestamp', 'x-cron-secret', 'x-inbound-secret']) { const v = req.headers[k]; headers[k] = Array.isArray(v) ? v[0] : v; }
      return send(res, 200, { data: await f.run(json(raw), depsFor(db, cat, cfg, claims?.sub), { sub: claims?.sub, headers, rawBody: raw, files }) });
    }
    throw new HttpError(404, 'NOT_FOUND');
  }

  async function fileRoute(req: IncomingMessage, res: ServerResponse, path: string, url: URL) {
    if (!files) throw new HttpError(404, 'FILES_NOT_CONFIGURED');
    const claims = await auth.check(bearer(req)); if (!claims) throw new AuthError(401, 'JWT expired'); const actor = { role: 'authenticated', sub: claims.sub } as const;
    if (req.method === 'PUT' && path === '/files') {
      const q = { type: url.searchParams.get('type') ?? '', id: url.searchParams.get('id') ?? '', name: url.searchParams.get('name') ?? '', mime: String(req.headers['content-type'] ?? '').split(';')[0]!.trim() };
      return send(res, 200, { data: { id: await upload(db, cat, files, actor, q, await readBuffer(req, cfg.maxFileBytes + 1024), cfg.maxFileBytes) } });
    }
    const [, , id, action] = path.split('/'); if (!id) throw new HttpError(404, 'NOT_FOUND');
    if (req.method === 'POST' && action === 'delete') { await readBuffer(req, 1024); await removeFile(db, cat, files, actor, id); return send(res, 200, { data: { ok: true } }); }
    if (req.method === 'GET' && !action) {
      const f = await openFile(db, cat, files, actor, id);
      res.writeHead(200, { 'content-type': f.mime, 'content-length': f.size, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'cache-control': 'private, no-store', 'content-security-policy': "sandbox; default-src 'none'" }); return void f.stream.pipe(res);
    }
    throw new HttpError(404, 'NOT_FOUND');
  }

  function serveStatic(req: IncomingMessage, res: ServerResponse, path: string) {
    if (!cfg.staticDir) return send(res, 404, { error: 'NOT_FOUND' });
    const rel = normalize(decodeURIComponent(path)).replace(/^(\.\.[/\\])+/, ''); let file = join(cfg.staticDir, rel);
    if (!file.startsWith(cfg.staticDir)) return send(res, 403, { error: 'FORBIDDEN' });
    if (!existsSync(file) || statSync(file).isDirectory()) { file = existsSync(`${file}.html`) ? `${file}.html` : join(cfg.staticDir, 'index.html'); }
    const hashed = /\.[0-9a-f]{8,}\./.test(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' }); if (req.method === 'HEAD') return res.end(); createReadStream(file).pipe(res);
  }

  return (req, res) => {
    const started = Date.now(); const fwd = cfg.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim() : ''; const ip = fwd || String(req.socket.remoteAddress ?? ''); const url = new URL(req.url ?? '/', 'http://x'); const path = cfg.basePath && url.pathname.startsWith(`${cfg.basePath}/`) ? url.pathname.slice(cfg.basePath.length) : url.pathname;
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('x-frame-options', 'DENY'); if (cfg.https) res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'");
    const given = String(req.headers['x-request-id'] ?? ''); const rid = /^[A-Za-z0-9._-]{8,64}$/.test(given) ? given : randomUUID(); res.setHeader('x-request-id', rid);
    res.on('finish', () => { const ms = Date.now() - started; if (path !== '/healthz' && path !== '/metrics') metrics.add(res.statusCode, ms); log(res.statusCode >= 500 || ms > 1000 ? 'warn' : 'debug', `${rid} ${req.method} ${path} ${res.statusCode} ${ms}ms`); });
    cors(req, res); if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    void (async () => {
      try {
        if (req.method === 'GET' && path.startsWith('/shop-image/') && files) { const [, , slug, pid] = path.split('/'); const f2 = await openProductImage(db, cat, files, slug ?? '', pid ?? ''); res.writeHead(200, { 'content-type': f2.mime, 'content-length': f2.size, 'cache-control': 'public, max-age=300', 'content-security-policy': "sandbox; default-src 'none'" }); return void f2.stream.pipe(res); }
        if ((req.method === 'GET' || req.method === 'HEAD') && path.startsWith('/s/')) {
          const [, , slug = '', kind, pid] = path.split('/'); if (!/^[a-z0-9][a-z0-9-]{0,62}$/i.test(slug)) throw new HttpError(404, 'NOT_FOUND');
          if (!limiter.allow(`ssr:${ip}`, 120, 60_000)) return send(res, 429, { message: 'RATE_LIMITED' });
          const cat2 = (await runRpc(db, cat, { role: 'anon' }, 'shop_catalog', { p_shop: slug }).catch(() => null)) as ShopCatalog | null; if (!cat2) throw new HttpError(404, 'NOT_FOUND');
          const origin = (cfg.siteUrl || undefined) ?? `http://${req.headers.host ?? 'localhost'}`;
          const out = kind === 'sitemap.xml' ? renderSitemap(cat2, slug, origin) : kind === 'p' ? renderProduct(cat2, slug, pid ?? '', origin) : kind === undefined || kind === '' ? renderShop(cat2, slug, origin) : null; if (out === null) throw new HttpError(404, 'NOT_FOUND');
          res.writeHead(200, { 'content-type': kind === 'sitemap.xml' ? 'application/xml; charset=utf-8' : 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' }); return void res.end(req.method === 'HEAD' ? undefined : out);
        }
        if (path === '/cron' && (req.method === 'GET' || req.method === 'POST')) {
          const given = bearer(req) ?? String(req.headers['x-cron-secret'] ?? ''); if (!jobsRunner || !given || given !== cfg.cronSecret) throw new HttpError(401, 'NOT_SIGNED_IN');
          return send(res, 200, { ran: await jobsRunner() });
        }
        if (path === '/metrics') { const g = bearer(req) ?? String(req.headers['x-cron-secret'] ?? ''); if (!g || g !== cfg.cronSecret) throw new HttpError(401, 'NOT_SIGNED_IN'); res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' }); const jr = ((await db.owner((q) => q('select distinct on (job) job as name, ok, extract(epoch from now() - coalesce(finished_at, started_at))::int as age from server.job_run order by job, id desc').then((r) => r.rows)).catch(() => [])) as { name: string; ok: boolean | null; age: number }[]); return void res.end(metrics.text() + jr.map((j) => `job_last_ok{job="${j.name}"} ${j.ok ? 1 : 0}\njob_last_run_age_seconds{job="${j.name}"} ${j.age}`).join('\n') + '\n'); }
        if (path === '/healthz') { await db.owner((q) => q('select 1')); return send(res, 200, { ok: true }); }
        if (!limiter.allow(`all:${ip}`, 1200, 60_000)) return send(res, 429, { message: 'RATE_LIMITED' });
        if (req.method === 'PUT' && path === '/portal/ticket-file') {
          if (!files) throw new HttpError(404, 'FILES_NOT_CONFIGURED'); if (!limiter.allow(`pf:${ip}`, 20, 3_600_000)) throw new HttpError(429, 'RATE_LIMITED');
          const q = { slug: String(url.searchParams.get('slug') ?? '').toLowerCase(), number: Number(url.searchParams.get('number')), token: url.searchParams.get('token') ?? '', name: url.searchParams.get('name') ?? '', mime: String(req.headers['content-type'] ?? '').split(';')[0]!.trim() };
          if (!/^[a-z0-9-]{3,40}$/.test(q.slug) || !Number.isInteger(q.number)) throw new HttpError(404, 'NOT_FOUND');
          return send(res, 200, { data: { id: await portalUpload(db, cat, files, q, await readBuffer(req, cfg.maxFileBytes + 1024), cfg.maxFileBytes) } });
        }
        if (path.startsWith('/v1/')) {
          if (path === '/v1/openapi.json' && req.method === 'GET') return send(res, 200, OPENAPI);
          const route: Record<string, { fn: string; post?: boolean }> = { '/v1/leads': { fn: 'api_leads' }, '/v1/contacts': { fn: 'api_contacts' }, '/v1/products': { fn: 'api_products' }, '/v1/orders': { fn: 'api_orders' } };
          const r = route[path]; const post = req.method === 'POST' && path === '/v1/leads'; if (!r || (req.method !== 'GET' && !post)) throw new HttpError(404, 'NOT_FOUND');
          const k = bearer(req); if (!k) throw new HttpError(401, 'NOT_SIGNED_IN'); if (!limiter.allow(`v1:${ip}`, 600, 60_000)) throw new HttpError(429, 'RATE_LIMITED');
          const out = post ? await runRpc(db, cat, { role: 'anon', ip }, 'api_lead_create', { p_key: k, p: json(await readBody(req)) }) : await runRpc(db, cat, { role: 'anon', ip }, r.fn, { p_key: k });
          return send(res, 200, out);
        }
        if (req.method === 'POST' && path === '/mcp') { const reply = await handleMcp(db, cat, json(await readBody(req)), bearer(req), ip); if (reply === null) { res.writeHead(202); return res.end(); } return send(res, 200, reply); }
        if (req.method === 'POST' && (path === '/rest' || path.startsWith('/rpc/') || path.startsWith('/functions/') || path.startsWith('/auth/') || path.startsWith('/files/'))) return await api(req, res, path, ip, url);
        if (req.method === 'GET' && (path === '/auth/session' || path.startsWith('/files/'))) return await api(req, res, path, ip, url);
        if (req.method === 'PUT' && path === '/files') return await api(req, res, path, ip, url);
        if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, path);
        send(res, 405, { message: 'METHOD_NOT_ALLOWED' });
      } catch (e) {
        if (e instanceof DbError) return send(res, statusOf(e), { message: e.message, details: e.detail, code: e.code });
        if (e instanceof AuthError) return send(res, e.status, { message: e.message });
        if (e instanceof HttpError) return send(res, e.status, { error: e.message, detail: e.detail, message: e.message });
        log('error', `unhandled: ${(e as Error).stack ?? e}`); send(res, 500, { message: 'UNKNOWN' });
      }
    })();
  };
}
