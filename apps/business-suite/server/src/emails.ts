import type { Db } from './db.ts';
import type { Mail, Mailer } from './mailer.ts';

export interface OrderMailData { store: string; customer: string; number: string; total_fils: number; refunded_fils: number; lines: { qty: number; name: string }[]; carrier: string; tracking: string; note: string; site: string }
const aed = (f: number) => `AED ${(f / 100).toFixed(2)}`;
const items = (d: OrderMailData) => d.lines.map((l) => `  ${l.qty} x ${l.name}`).join('\n');
const foot = (d: OrderMailData) => `\n${d.store}\n`;

/** Customer emails, English then Arabic in one message. Plain text only. The text says what happened and what the customer can do; it never contains payment details. */
export function renderOrderEmail(kind: string, d: OrderMailData): { subject: string; body: string } | null {
  const hi = `Hello ${d.customer},`; const hiAr = `مرحبًا ${d.customer}،`;
  switch (kind) {
    case 'order_paid': return { subject: `${d.store}: we received your order ${d.number} / تم استلام طلبك`, body: `${hi}\n\nThank you. We received your payment of ${aed(d.total_fils)} for order ${d.number}:\n${items(d)}\n\nWe will email you again when it ships.\n${foot(d)}\n${hiAr}\nشكرًا لك. استلمنا دفعتك البالغة ${aed(d.total_fils)} للطلب ${d.number}.\nسنراسلك عند شحنه.\n` };
    case 'order_confirmed': return { subject: `${d.store}: we received your order ${d.number} / تم استلام طلبك`, body: `${hi}\n\nThank you. Order ${d.number} is confirmed and you pay ${aed(d.total_fils)} in cash when it arrives:\n${items(d)}\n\nWe will email you again when it ships.\n${foot(d)}\n${hiAr}\nشكرًا لك. تم تأكيد الطلب ${d.number} وستدفع ${aed(d.total_fils)} نقدًا عند الاستلام.\nسنراسلك عند شحنه.\n` };
    case 'order_shipped': return { subject: `${d.store}: order ${d.number} has shipped / تم شحن طلبك`, body: `${hi}\n\nOrder ${d.number} is on its way.${d.carrier ? `\nCarrier: ${d.carrier}` : ''}\nTracking number: ${d.tracking}\n${foot(d)}\n${hiAr}\nطلبك ${d.number} في الطريق.${d.carrier ? `\nشركة الشحن: ${d.carrier}` : ''}\nرقم التتبع: ${d.tracking}\n` };
    case 'order_delivered': return { subject: `${d.store}: order ${d.number} was delivered / تم تسليم طلبك`, body: `${hi}\n\nOrder ${d.number} was marked as delivered. If something is wrong, reply to this message.\n${foot(d)}\n${hiAr}\nتم تسليم الطلب ${d.number}. إن كان هناك أي مشكلة فرد على هذه الرسالة.\n` };
    case 'order_cancelled': return { subject: `${d.store}: order ${d.number} was cancelled / تم إلغاء طلبك`, body: `${hi}\n\nOrder ${d.number} was cancelled.${d.note ? `\nNote: ${d.note}` : ''}\nIf you paid, the money will be returned to your card; the time depends on your bank.\n${foot(d)}\n${hiAr}\nتم إلغاء الطلب ${d.number}. إن كنت قد دفعت فسيُعاد المبلغ إلى بطاقتك، وتعتمد المدة على بنكك.\n` };
    case 'order_refunded': return { subject: `${d.store}: refund for order ${d.number} / استرداد المبلغ`, body: `${hi}\n\nWe refunded ${aed(d.total_fils)} for order ${d.number}. It can take a few days to show on your card.\n${foot(d)}\n${hiAr}\nأعدنا ${aed(d.total_fils)} للطلب ${d.number}. قد يستغرق ظهوره في بطاقتك بضعة أيام.\n` };
    case 'order_partial_refund': return { subject: `${d.store}: partial refund for order ${d.number} / استرداد جزئي`, body: `${hi}\n\nWe refunded part of order ${d.number} (${aed(d.refunded_fils)} so far).${d.note ? `\n${d.note}` : ''}\nIt can take a few days to show on your card.\n${foot(d)}\n${hiAr}\nأعدنا جزءًا من مبلغ الطلب ${d.number} (${aed(d.refunded_fils)} حتى الآن). قد يستغرق ظهوره بضعة أيام.\n` };
    default: return null;
  }
}

/** the notice that a payslip is ready: says the month and where to look, never an amount */
export function renderPayslipNotice(month: string, site: string): { subject: string; body: string } {
  const link = site ? `${site}/hr/payslips` : '';
  return { subject: `Your payslip for ${month} is ready / كشف راتبك لشهر ${month} جاهز`, body: `Hello,\n\nYour payslip for ${month} is ready. Sign in to view or print it${link ? `: ${link}` : '.'}\n\nمرحبًا،\n\nكشف راتبك لشهر ${month} جاهز. سجّل الدخول لعرضه أو طباعته${link ? `: ${link}` : '.'}\n` };
}
const DOCS: Record<string, string> = { emirates_id: 'Emirates ID / الهوية الإماراتية', passport: 'Passport / جواز السفر', visa: 'Residence visa / تأشيرة الإقامة', labour_card: 'Labour card / بطاقة العمل' };
/** names, document type and date only: never a document number */
export function renderExpiryReminder(p: Record<string, unknown>, site = ''): { subject: string; body: string } {
  const doc = DOCS[String(p.document)] ?? 'Document / مستند'; const name = String(p.name ?? '').slice(0, 120); const left = Number(p.days_left); const on = String(p.expires_on ?? '').replace(/[^0-9-]/g, '').slice(0, 10);
  const en = left < 0 ? `${doc.split(' / ')[0]} of ${name} expired on ${on}.` : `${doc.split(' / ')[0]} of ${name} expires on ${on} (${left} days).`;
  const ar = left < 0 ? `انتهت صلاحية ${doc.split(' / ')[1]} لـ ${name} بتاريخ ${on}.` : `تنتهي صلاحية ${doc.split(' / ')[1]} لـ ${name} بتاريخ ${on} (بعد ${left} يومًا).`;
  const link = site ? `\n${site}/hr/expiry` : '';
  return { subject: `Document expiry: ${name} / انتهاء مستند: ${name}`, body: `${en}\n${ar}${link}\n` };
}
/** a short list of what is running low: SKU, name, how many are left (up to 50) */
export function renderLowStock(p: Record<string, unknown>, site = ''): { subject: string; body: string } {
  const items = (Array.isArray(p.items) ? p.items : []).slice(0, 50) as { sku?: unknown; name?: unknown; left?: unknown }[];
  const list = items.map((i) => `- ${String(i.sku ?? '').slice(0, 60)}  ${String(i.name ?? '').slice(0, 100)}: ${Number(i.left) || 0}`).join('\n');
  return { subject: `Low stock: ${items.length} item${items.length === 1 ? '' : 's'} / مخزون منخفض: ${items.length}`, body: `These items are at or below their low-stock level / هذه المنتجات وصلت إلى حد المخزون المنخفض أو أقل:\n\n${list}\n${site ? `\n${site}/shop/inventory\n` : ''}` };
}
/** a polite reminder that an invoice is past its due date */
export function renderInvoiceReminder(p: Record<string, unknown>, _site = ''): { subject: string; body: string } {
  const n = String(p.number ?? '').slice(0, 40), co = String(p.company ?? '').slice(0, 120), who = String(p.customer ?? '').slice(0, 120), due = String(p.due ?? '').slice(0, 10), bal = ((Number(p.balance_fils) || 0) / 100).toFixed(2);
  return { subject: `Reminder: invoice ${n} / تذكير: الفاتورة ${n}`, body: `Dear ${who},\n\nInvoice ${n} from ${co} was due on ${due}. The balance is AED ${bal}. If you have already paid, please ignore this message.\n\nعزيزي ${who}،\n\nكان موعد استحقاق الفاتورة ${n} من ${co} بتاريخ ${due}. المبلغ المتبقي ${bal} درهم. إذا سددتها بالفعل فتجاهل هذه الرسالة.` };
}
/** a campaign email: the marketer's text, then why the person got it and the unsubscribe link (in both languages) */
export function renderCampaign(p: Record<string, unknown>, site = ''): { subject: string; body: string } {
  const token = /^[0-9a-f]{32}$/.test(String(p.token ?? '')) ? String(p.token) : ''; const link = site && token ? `${site}/unsubscribe/${token}` : '';
  const foot = `\n\n--\nYou are receiving this because you agreed to hear from us. / تصلك هذه الرسالة لأنك وافقت على استلام رسائلنا.\n${link ? `Unsubscribe / إلغاء الاشتراك: ${link}` : 'To stop these emails, reply with "unsubscribe". / لإيقاف هذه الرسائل، رد بكلمة "إلغاء الاشتراك".'}\n`;
  return { subject: String(p.subject ?? '').slice(0, 250), body: `${String(p.body ?? '').slice(0, 5000)}${foot}` };
}
/** help portal emails: the request number and the customer's private link (the link is the only key to their request: it is built from a checked 32-character token) */
export function renderTicketMail(kind: string, p: Record<string, unknown>, site = ''): { subject: string; body: string } {
  const token = /^[0-9a-f]{32}$/.test(String(p.token ?? '')) ? String(p.token) : ''; const slug = String(p.slug ?? '').replace(/[^a-z0-9-]/g, '').slice(0, 40); const number = Math.trunc(Number(p.number)) || 0; const subject = String(p.subject ?? '').slice(0, 150);
  const link = site && token && slug ? `${site}/help/${slug}?number=${number}&token=${token}` : '';
  if (kind === 'ticket_received') return { subject: `We received your request #${number} / استلمنا طلبك #${number} [Ticket #${number}]`, body: `We received your request "${subject}". Its number is ${number}. We will reply as soon as we can.\n${link ? `Follow it and reply here: ${link}\n` : ''}\nاستلمنا طلبك "${subject}" ورقمه ${number}. سنرد عليك بأقرب وقت.\n${link ? `تابعه وردّ من هنا: ${link}\n` : ''}` };
  const body = String(p.body ?? '').slice(0, 1500);
  return { subject: `Reply to your request #${number} / رد على طلبك #${number} [Ticket #${number}]`, body: `We replied to your request "${subject}":\n\n${body}\n\n${link ? `Read it and answer here: ${link}\n` : ''}\nرددنا على طلبك "${subject}".\n${link ? `اقرأ الرد وأجب من هنا: ${link}\n` : ''}` };
}
interface Due { id: number; kind: string; to_email: string; payload: Record<string, unknown>; attempts: number }
/** Sends what is due (up to 20 at a time, safe with several servers), retries a failure with a growing wait, and gives up after 5 tries. */
/** a person's own email from a record (the text is theirs; we add only an opt-out line when the shop or CRM sends marketing, so none here) */
export function renderCrmEmail(p: Record<string, unknown>): { subject: string; body: string } { return { subject: String(p.subject ?? '').slice(0, 250), body: String(p.body ?? '').slice(0, 10000) }; }
/** one reminder to a shopper who left items in the cart: names the items by SKU only and links back to the shop */
export function renderAbandonedCart(p: Record<string, unknown>, site = ''): { subject: string; body: string } {
  const name = String(p.name ?? '').slice(0, 80); const items = (Array.isArray(p.items) ? p.items : []).slice(0, 10).map((x) => `- ${String(x).slice(0, 60)}`).join('\n');
  return { subject: 'You left something in your cart / تركت شيئًا في سلتك', body: `Hello ${name},\n\nYou left these items in your cart:\n${items}\n${site ? `\nContinue here: ${site}/store\n` : ''}\nYou get this because you agreed to hear from us; reply STOP to opt out.\n\nمرحبًا ${name}، تركت منتجات في سلتك. تصلك هذه الرسالة لأنك وافقت على استلام رسائلنا.\n` };
}
export async function dispatchEmails(db: Db, mailer: Pick<Mailer, 'send'>, site = ''): Promise<string> {
  const due = (await db.owner(async (q) => (await q(`update email_event set attempts = attempts + 1, next_try_at = now() + make_interval(mins => attempts * 3 + 1)
    where id in (select id from email_event where status = 'queued' and next_try_at <= now() order by id limit 20 for update skip locked) returning id, kind, to_email, payload, attempts`)).rows as Due[])).sort((a, b) => a.id - b.id);
  let sent = 0, failed = 0;
  for (const e of due) {
    try {
      let mail: { subject: string; body: string } | null;
      if (e.kind === 'payslip_ready') mail = renderPayslipNotice(String(e.payload.month ?? '').replace(/[^0-9-]/g, '').slice(0, 7), site);
      else if (e.kind === 'ticket_received' || e.kind === 'ticket_reply') mail = renderTicketMail(e.kind, e.payload, site);
      else if (e.kind === 'campaign') mail = renderCampaign(e.payload, site);
      else if (e.kind === 'invoice_reminder') mail = renderInvoiceReminder(e.payload, site);
      else if (e.kind === 'low_stock') mail = renderLowStock(e.payload, site);
      else if (e.kind === 'expiry_reminder') mail = renderExpiryReminder(e.payload, site);
      else if (e.kind === 'crm_email') mail = renderCrmEmail(e.payload);
      else if (e.kind === 'abandoned_cart') mail = renderAbandonedCart(e.payload, site);
      else if (e.kind === 'automation' || e.kind === 'report_digest') mail = { subject: String(e.payload.subject ?? ''), body: String(e.payload.body ?? '') };
      else {
        const d = await db.owner(async (q) => {
          const o = (await q(`select o.number, o.total_fils, o.refunded_fils, c.name as customer, s.store_name, f.carrier, f.tracking from shop_order o join shop_customer c on c.id = o.customer_id
            left join shop_setting s on s.company_id = o.company_id left join fulfilment f on f.order_id = o.id where o.id = $1`, [e.payload.order_id])).rows[0];
          if (!o) return null;
          const lines = (await q('select qty, name_en as name from shop_order_line where order_id = $1 order by id', [e.payload.order_id])).rows;
          return { store: o.store_name || 'Our shop', customer: o.customer, number: o.number, total_fils: o.total_fils, refunded_fils: o.refunded_fils, lines, carrier: o.carrier ?? '', tracking: o.tracking ?? '', note: String(e.payload.note ?? ''), site } as OrderMailData;
        });
        mail = d ? renderOrderEmail(e.kind, d) : null;
      }
      if (!mail || !mail.subject.trim()) { await db.owner((q) => q("update email_event set status = 'skipped', last_error = 'nothing to send' where id = $1", [e.id])); continue; }
      const m: Mail = { kind: e.kind, to: e.to_email, subject: mail.subject.slice(0, 250), body: mail.body }; await mailer.send(m);
      await db.owner((q) => q("update email_event set status = 'sent', sent_at = now(), last_error = null where id = $1", [e.id])); sent++;
    } catch (err) {
      failed++; await db.owner((q) => q("update email_event set status = case when attempts >= 5 then 'failed' else 'queued' end, last_error = $2 where id = $1", [e.id, String((err as Error).message).slice(0, 300)]));
    }
  }
  return `${sent} sent, ${failed} failed`;
}
