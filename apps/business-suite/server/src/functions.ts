// The server-side functions the app calls (encrypted staff fields, bank file, payments). The logic is the same shared file the app calls.
import { HttpError, hrPrivate, paymentFake, paymentSession, paymentWebhook, shopSweep, wpsExport, type Deps } from './shared/handlers.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { makeClient } from './exec.ts';
import type { Catalog } from './query.ts';
import { makePdf, type PdfLine } from './shared/pdf.ts';
import { loadFonts, makeBilingualPdf } from './pdf-ar.ts';
import { makeProviders, parseCard } from './providers.ts';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { checkType, type FileStore } from './files.ts';
import { stripQuoted } from './inbound.ts';

const same = (a: string, b: string) => a.length === b.length && a.length > 0 && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const aed = (f: number) => `AED ${(f / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Caller { sub?: string; headers: Record<string, string | undefined>; rawBody: string; files?: FileStore }
export type Fn = (body: any, d: Deps, c: Caller) => Promise<unknown>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** needsUser: a signed-in person is required. Others check their own proof (payment signature, cron secret) or are public by design (a shopper getting a payment page). */
export const FUNCTIONS: Record<string, { needsUser: boolean; run: Fn }> = {
  'hr-private': { needsUser: true, run: (b, d) => hrPrivate(b, d) },
  'wps-export': { needsUser: true, run: (b, d) => wpsExport(b, d) },
  'payment-session': { needsUser: false, run: (b, d) => Promise.resolve(paymentSession(b, d)) },
  'payment-fake': { needsUser: false, run: (b, d) => paymentFake(b, d) },
  'payment-webhook': { needsUser: false, run: async (b, d, c) => {
    const signature = c.headers['x-signature'];
    if (signature) return { result: await paymentWebhook({ body: c.rawBody, signature, ts: Number(c.headers['x-timestamp']) }, d) };           // a payment provider: signature in the headers, exact raw body
    if (b && typeof b.body === 'string' && typeof b.signature === 'string') return paymentWebhook({ body: b.body, signature: b.signature, ts: Number(b.ts) }, d);   // the same proof inside a JSON envelope (used by tests and the demo page)
    throw new HttpError(401, 'BAD_SIGNATURE');
  } },
  /** inbound mail from your provider: logged on the matching contact or lead. The company is named in the address the mail was sent to: log+<company id>@your-domain */
  'email-inbound': { needsUser: false, run: async (b, d, c) => {
    const secret = d.env.INBOUND_EMAIL_SECRET ?? ''; if (!same(c.headers['x-inbound-secret'] ?? '', secret)) throw new HttpError(401, 'BAD_SECRET');
    const to = String(b?.to ?? ''); const m = /(?:log|help)\+([0-9a-f-]{36})@/i.exec(to); if (!m || !UUID.test(m[1]!)) throw new HttpError(400, 'NO_COMPANY');
    const help = /help\+/i.test(to); const raw = String(b.text ?? b.body ?? ''); const mid = String(b.message_id ?? '');
    const r = await d.svc.rpc('email_inbound', { p_company: m[1], p_from: String(b.from ?? ''), p_to: to, p_subject: String(b.subject ?? ''), p_body: help ? stripQuoted(raw) : raw, p_message_id: mid });
    if (r.error) throw new HttpError(400, r.error.message);
    // files that came with a ticket email (at most 5, each 4 MB, only the types the file store allows); one bad file never loses the message
    let files = 0; if ((r.data === 'ticket' || r.data === 'ticket_reply') && Array.isArray(b.attachments) && c.files) {
      const tk = (await d.svc.rpc('email_inbound_ticket', { p_company: m[1], p_message_id: mid })).data as string | null;
      if (tk) for (const a of (b.attachments as { name?: unknown; type?: unknown; base64?: unknown }[]).slice(0, 5)) {
        try {
          const bytes = Buffer.from(String(a.base64 ?? ''), 'base64'); if (!bytes.length || bytes.length > 4_000_000) continue; const mime = String(a.type ?? ''); checkType(mime, bytes);
          const key = `${randomUUID().slice(0, 2)}/${randomUUID()}`; await c.files.put(key, bytes);
          const ok = await d.svc.rpc('inbound_attachment_add', { p_company: m[1], p_ticket: tk, p_name: String(a.name ?? 'file').replace(/[\u0000-\u001f\\/]/g, '_'), p_mime: mime, p_size: bytes.length, p_sha: createHash('sha256').update(bytes).digest('hex'), p_key: key });
          if (ok.error) await c.files.remove(key); else files++;
        } catch { /* skipped */ }
      }
    }
    return { result: r.data, files };
  } },
  /** a business card: image text through the OCR adapter, or text the person pasted, then name/company/email/phone picked out */
  'card-scan': { needsUser: true, run: async (b, d) => {
    let text = typeof b?.text === 'string' ? b.text.slice(0, 4000) : '';
    if (!text && typeof b?.image_base64 === 'string') { if (b.image_base64.length > 4_000_000) throw new HttpError(413, 'TOO_LARGE'); text = (await makeProviders(d.env as Record<string, string>).ocr.text(b.image_base64, String(b.mime ?? 'image/jpeg'))).slice(0, 4000); }
    if (!text.trim()) throw new HttpError(422, 'NO_TEXT');
    return { card: parseCard(text) };
  } },
  /** a quote as a PDF, English and Arabic (Arabic needs the font files in server/assets/fonts; without them it is English only). Runs as the signed-in person, so quote visibility rules apply. */
  'quote-pdf': { needsUser: true, run: async (b, d) => {
    const id = String(b?.id ?? ''); if (!UUID.test(id)) throw new HttpError(400, 'INVALID_INPUT');
    const q = (await d.user.from('quote_v').select('*').eq('id', id).maybeSingle()).data as Record<string, number | string | null> | null; if (!q) throw new HttpError(404, 'NOT_FOUND');
    const ls = ((await d.user.from('quote_line_v').select('*').eq('quote_id', id)).data ?? []) as { description: string; qty: number; unit_price: number | null; line_net: number | null }[];
    const co = ((await d.user.from('company').select('name,trn').maybeSingle()).data ?? {}) as { name?: string; trn?: string };
    const fonts = loadFonts(); const t = (en: string, ar: string) => (fonts ? `${en} / ${ar}` : en);   // bilingual labels when the Arabic font is installed, English only otherwise
    const lines: PdfLine[] = [{ text: co.name ?? '', bold: true, size: 16 }, { text: co.trn ? `${t('Tax registration number', 'الرقم الضريبي')} ${co.trn}` : '' }, { text: '' }, { text: `${t('Quote', 'عرض سعر')} ${q.number}`, bold: true, size: 14, right: String(q.status) }, { text: q.expires_on ? `${t('Valid until', 'صالح حتى')} ${q.expires_on}` : '' }, { text: '' },
      { text: t('Description', 'الوصف'), bold: true, right: t('Amount', 'المبلغ') }, ...ls.map((l) => ({ text: `${l.qty} x ${l.description}`.slice(0, 80), right: l.line_net == null ? '' : aed(l.line_net) })), { text: '' },
      ...(q.subtotal == null ? [] : [{ text: t('Subtotal', 'المجموع الفرعي'), right: aed(Number(q.subtotal)) }, { text: t('Discount', 'الخصم'), right: aed(Number(q.discount_total ?? 0)) }, { text: t('VAT 5%', 'ضريبة القيمة المضافة 5%'), right: aed(Number(q.vat ?? 0)) }, { text: t('Total', 'الإجمالي'), bold: true, right: aed(Number(q.grand_total ?? 0)) }]), { text: '' }, { text: String(q.notes ?? '').slice(0, 300) }];
    return { filename: `${q.number}.pdf`, mime: 'application/pdf', base64: (fonts ? makeBilingualPdf(`Quote ${q.number}`, lines, fonts) : Buffer.from(makePdf(`Quote ${q.number}`, lines))).toString('base64') };
  } },
  'shop-sweep': { needsUser: false, run: (_b, d, c) => shopSweep({ cronSecret: c.headers['x-cron-secret'] }, d) },
};
export function depsFor(db: Db, cat: Catalog, cfg: Config, sub: string | undefined): Deps {
  return {
    user: makeClient(db, cat, sub ? { role: 'authenticated', sub } : { role: 'anon' }), svc: makeClient(db, cat, { role: 'service_role' }),
    env: { FIELD_MASTER_KEY: cfg.fieldMasterKey, PSP_PROVIDER: cfg.pspProvider, PSP_WEBHOOK_SECRET: cfg.pspWebhookSecret, SITE_URL: cfg.siteUrl, CRON_SECRET: cfg.cronSecret, INBOUND_EMAIL_SECRET: process.env.INBOUND_EMAIL_SECRET, PSP_API_URL: process.env.PSP_API_URL, PSP_API_KEY: process.env.PSP_API_KEY, OCR_PROVIDER: process.env.OCR_PROVIDER, OCR_WEBHOOK_URL: process.env.OCR_WEBHOOK_URL, OCR_API_KEY: process.env.OCR_API_KEY }, now: () => new Date(),
  };
}
