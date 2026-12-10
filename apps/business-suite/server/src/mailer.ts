import type { Config } from './config.ts';
import type { Db } from './db.ts';

export interface Mail { kind: string; to: string; subject: string; body: string }
/** Every message goes into server.outbox first, then is delivered by the chosen adapter. 'console' (development) prints it; 'webhook' posts it as JSON to your email provider or a relay you control. */
export class Mailer {
  constructor(private db: Db, private cfg: Config, private log: (level: 'info' | 'warn' | 'error', msg: string) => void = () => undefined) {}
  async send(m: Mail): Promise<void> {
    const id = await this.db.owner(async (q) => (await q('insert into server.outbox (kind, to_email, subject, body) values ($1, $2, $3, $4) returning id', [m.kind, m.to, m.subject, m.body])).rows[0]!.id as number);
    try {
      if (this.cfg.mailMode === 'webhook') {
        if (!this.cfg.mailWebhookUrl) throw new Error('MAIL_WEBHOOK_URL is not set');
        const r = await fetch(this.cfg.mailWebhookUrl, { method: 'POST', headers: { 'content-type': 'application/json', ...(this.cfg.mailWebhookToken ? { authorization: `Bearer ${this.cfg.mailWebhookToken}` } : {}) }, body: JSON.stringify({ from: this.cfg.mailFrom, to: m.to, subject: m.subject, text: m.body }), signal: AbortSignal.timeout(10_000) });
        if (!r.ok) throw new Error(`mail relay answered ${r.status}`);
      } else this.log('info', `[mail to ${m.to}] ${m.subject}\n${m.body}`);
      await this.db.owner((q) => q("update server.outbox set status = 'sent', sent_at = now(), attempts = attempts + 1 where id = $1", [id]));
    } catch (e) {
      await this.db.owner((q) => q("update server.outbox set status = 'failed', attempts = attempts + 1, last_error = $2 where id = $1", [id, String((e as Error).message).slice(0, 300)]));
      throw e;
    }
  }
}
