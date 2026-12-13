import { mkdirSync, writeFileSync } from 'node:fs';
import pg from 'pg';

/** Signs the demo people in through the real API (emailed code, read from the outbox table) once, and saves each browser state, so the tests do not wait for the one-code-a-minute limit. */
export const PEOPLE = ['noura', 'karim', 'dana', 'maya'] as const;
export default async function setup() {
  const base = `http://127.0.0.1:${process.env.E2E_SERVER_PORT ?? 8798}`; const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL }); await db.connect(); mkdirSync('e2e-server/.auth', { recursive: true });
  for (const who of PEOPLE) {
    const email = `${who}@demo.ae`; const post = (p: string, b: unknown) => fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    const o = await post('/auth/otp', { email }); if (!o.ok) throw new Error(`otp ${email}: ${o.status} ${await o.text()}`);
    const code = ((await db.query("select body from server.outbox where to_email = $1 order by id desc limit 1", [email])).rows[0].body as string).match(/code is (\d{6})/)![1];
    const v = await post('/auth/verify', { email, token: code }); const j = (await v.json()) as { access_token: string }; if (!j.access_token) throw new Error(`verify ${email}`);
    writeFileSync(`e2e-server/.auth/${who}.json`, JSON.stringify({ cookies: [], origins: [{ origin: base, localStorage: [{ name: 'bs:server:token', value: j.access_token }] }] }));
  }
  await db.end();
}
