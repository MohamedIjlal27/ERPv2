import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { sign, verify, type Claims } from './jwt.ts';
import type { Mailer } from './mailer.ts';

export class AuthError extends Error { constructor(readonly status: number, message: string) { super(message); } }
const hash = (email: string, code: string, secret: string) => createHash('sha256').update(`${secret}|${email}|${code}`).digest('hex');
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;

/** Sign-in by emailed six digit code: hashed at rest, 10 minutes, five tries, one request a minute per person. */
export class Auth {
  private seen = new Map<string, { at: number; ok: boolean }>();
  constructor(private db: Db, private cfg: Config, private mailer: Mailer, private now: () => number = Date.now) {}

  async requestCode(emailRaw: string): Promise<void> {
    const email = String(emailRaw ?? '').trim().toLowerCase(); if (!EMAIL.test(email)) throw new AuthError(400, 'Signups not allowed for otp');
    const person = await this.db.owner(async (q) => (await q('select auth_user_id, name from user_profile where lower(email) = $1 and active limit 1', [email])).rows[0] as { auth_user_id: string; name: string } | undefined);
    if (!person) throw new AuthError(400, 'Signups not allowed for otp');
    const code = await this.issueCode(email);
    await this.mailer.send({ kind: 'login_code', to: email, subject: 'Your sign-in code / رمز الدخول', body: `Hello ${person.name},\n\nYour sign-in code is ${code}. It works for 10 minutes. If you did not ask for it, ignore this message.\n\nمرحبًا ${person.name}،\nرمز الدخول: ${code} (صالح 10 دقائق). إن لم تطلبه فتجاهل هذه الرسالة.` });
  }

  /** checks and uses up a code; `key` is the email for staff, or shop + email for a customer (the two never mix) */
  private async consume(q: (sql: string, params?: unknown[]) => Promise<import('pg').QueryResult>, key: string, token: string): Promise<void> {
    const bad = new AuthError(400, 'Token has expired or is invalid');
    const row = (await q('select code_hash, expires_at, attempts from server.login_code where email = $1 for update', [key])).rows[0] as { code_hash: string; expires_at: Date; attempts: number } | undefined;
    if (!row || row.expires_at.getTime() < this.now() || row.attempts >= 5) throw bad;
    const want = Buffer.from(row.code_hash, 'hex'); const got = Buffer.from(hash(key, String(token ?? '').trim(), this.cfg.jwtSecret), 'hex');
    if (want.length !== got.length || !timingSafeEqual(want, got)) { await q('update server.login_code set attempts = attempts + 1 where email = $1', [key]); throw bad; }
    await q('delete from server.login_code where email = $1', [key]);
  }
  private async issueCode(key: string): Promise<string> {
    return this.db.owner(async (q) => {
      const last = (await q('select sent_at from server.login_code where email = $1', [key])).rows[0] as { sent_at: Date } | undefined;
      if (last && this.now() - last.sent_at.getTime() < 60_000) throw new AuthError(429, 'RATE_LIMITED');
      const c = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await q(`insert into server.login_code (email, code_hash, expires_at, attempts, sent_at) values ($1, $2, now() + interval '10 minutes', 0, now())
        on conflict (email) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = now()`, [key, hash(key, c, this.cfg.jwtSecret)]);
      return c;
    });
  }
  private async startSession(userId: string, userAgent: string) {
    const sid = await this.db.owner(async (q) => (await q("insert into server.session (user_id, expires_at, user_agent) values ($1, now() + make_interval(secs => $2), $3) returning id", [userId, this.cfg.jwtTtlSeconds, userAgent.slice(0, 200)])).rows[0]!.id as string);
    const { token: jwt, claims } = sign({ sub: userId, role: 'authenticated', sid }, this.cfg.jwtSecret, this.cfg.jwtTtlSeconds, this.now());
    return { access_token: jwt, expires_at: claims.exp, user: { id: userId } };
  }

  /** A shopper's sign-in (or first visit): a code to their email for one shop. They get an account only after proving the address. */
  async requestCustomerCode(slugRaw: string, emailRaw: string): Promise<void> {
    const slug = String(slugRaw ?? '').trim().toLowerCase(); const email = String(emailRaw ?? '').trim().toLowerCase();
    if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw new AuthError(404, 'SHOP_CLOSED'); if (!EMAIL.test(email)) throw new AuthError(400, 'INVALID_INPUT');
    const shop = await this.db.owner(async (q) => (await q('select store_name from shop_setting where slug = $1 and enabled', [slug])).rows[0] as { store_name: string } | undefined); if (!shop) throw new AuthError(404, 'SHOP_CLOSED');
    const code = await this.issueCode(`c:${slug}:${email}`);
    await this.mailer.send({ kind: 'customer_code', to: email, subject: `${shop.store_name}: your sign-in code / رمز الدخول`, body: `Your sign-in code for ${shop.store_name} is ${code}. It works for 10 minutes. If you did not ask for it, ignore this message.\n\nرمز الدخول إلى ${shop.store_name}: ${code} (صالح 10 دقائق). إن لم تطلبه فتجاهل هذه الرسالة.` });
  }
  async verifyCustomerCode(slugRaw: string, emailRaw: string, token: string, userAgent = '') {
    const slug = String(slugRaw ?? '').trim().toLowerCase(); const email = String(emailRaw ?? '').trim().toLowerCase();
    const userId = await this.db.owner(async (q) => { await this.consume(q, `c:${slug}:${email}`, token); return (await q('select customer_account_login($1, $2) as id', [slug, email])).rows[0].id as string; });
    return this.startSession(userId, userAgent);
  }

  async verifyCode(emailRaw: string, token: string, userAgent = ''): Promise<{ access_token: string; expires_at: number; user: { id: string } }> {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    const userId = await this.db.owner(async (q) => {
      await this.consume(q, email, token);
      const p = (await q('select auth_user_id from user_profile where lower(email) = $1 and active limit 1', [email])).rows[0] as { auth_user_id: string } | undefined; if (!p) throw new AuthError(400, 'Token has expired or is invalid');
      await q('insert into auth.users (id) values ($1) on conflict do nothing', [p.auth_user_id]); return p.auth_user_id;
    });
    return this.startSession(userId, userAgent);
  }
  /** The signed-in person behind a bearer token, or null (bad token, expired, signed out, person deactivated). */
  async check(bearer: string | undefined): Promise<Claims | null> {
    if (!bearer) return null; const c = verify(bearer, this.cfg.jwtSecret, this.now()); if (!c) return null;
    const hit = this.seen.get(c.sid); if (hit && this.now() - hit.at < 10_000) return hit.ok ? c : null;
    const ok = await this.db.owner(async (q) => (await q(`select 1 from server.session s where s.id = $1 and s.revoked_at is null and s.expires_at > now() and (exists (select 1 from user_profile p where p.auth_user_id = s.user_id and p.active) or exists (select 1 from shop_customer c where c.auth_user_id = s.user_id and c.anonymised_at is null))`, [c.sid])).rowCount === 1);
    this.seen.set(c.sid, { at: this.now(), ok }); if (this.seen.size > 5000) this.seen.clear();
    if (ok) void this.db.owner((q) => q('update server.session set last_seen = now() where id = $1 and last_seen < now() - interval \'1 minute\'', [c.sid])).catch(() => undefined);
    return ok ? c : null;
  }
  async logout(c: Claims): Promise<void> { this.seen.delete(c.sid); await this.db.owner((q) => q('update server.session set revoked_at = now() where id = $1', [c.sid])); }
  async logoutEverywhere(c: Claims): Promise<void> { this.seen.clear(); await this.db.owner((q) => q('update server.session set revoked_at = now() where user_id = $1 and revoked_at is null', [c.sub])); }
}
