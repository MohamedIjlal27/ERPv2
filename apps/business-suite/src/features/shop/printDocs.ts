import type { Fulfilment, Invoice, InvoiceLine, ShopCustomer, ShopOrder, ShopOrderLine } from '@/data';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const aed = (fils: number) => (fils / 100).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CSS = "body{font:14px system-ui,'IBM Plex Sans Arabic',sans-serif;margin:28px;color:#14181f}table{width:100%;border-collapse:collapse;margin:12px 0}td,th{padding:6px 8px;border-bottom:1px solid #d8dde6;text-align:start;vertical-align:top}.n{text-align:end;font-variant-numeric:tabular-nums}.tot td{font-weight:700;border-top:2px solid #14181f}small{color:#4b5563}h1{font-size:22px;margin:0}.box{border:2px solid #14181f;padding:14px;margin-bottom:12px}";
type Lang = 'en' | 'ar' | 'both';
const tr = (lang: Lang, e: string, a: string) => (lang === 'both' ? `${esc(e)} / ${esc(a)}` : lang === 'ar' ? esc(a) : esc(e));
/** opens a print window (the person prints or saves as PDF from the browser); the server makes no PDF files */
function open(title: string, lang: Lang, body: string) {
  const w = window.open('', '_blank', 'width=820,height=1000'); if (!w) return;
  w.document.write(`<!doctype html><html lang="${lang === 'ar' ? 'ar' : 'en'}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}<script>window.onload=function(){window.print()}</script></body></html>`); w.document.close();
}
const nameOf = (l: ShopOrderLine, lang: Lang) => (lang === 'ar' && l.name_ar ? l.name_ar : lang === 'both' && l.name_ar ? `${l.name_en} / ${l.name_ar}` : l.name_en);
const addr = (o: ShopOrder) => [o.ship_to.line1, o.ship_to.area, o.ship_to.emirate?.replace(/_/g, ' ')].filter(Boolean).map(esc).join(', ');

/** what to take off the shelf: SKU, name, quantity, a tick box */
export function printPickList(o: ShopOrder, lines: ShopOrderLine[], lang: Lang) {
  const rows = lines.map((l) => `<tr><td>☐</td><td dir="ltr">${esc(l.sku)}</td><td>${esc(nameOf(l, lang))}</td><td class="n">${l.qty}</td></tr>`).join('');
  open(`${o.number} pick list`, lang, `<h1>${tr(lang, 'Pick list', 'قائمة التجهيز')} · ${esc(o.number)}</h1><small>${esc(new Date(o.placed_at).toLocaleDateString('en-GB'))}</small><table><tr><th></th><th>SKU</th><th>${tr(lang, 'Item', 'المنتج')}</th><th class="n">${tr(lang, 'Qty', 'الكمية')}</th></tr>${rows}</table>${o.note ? `<p><b>${tr(lang, 'Note', 'ملاحظة')}:</b> ${esc(o.note)}</p>` : ''}`);
}
/** a parcel label to stick on the box */
export function printLabel(o: ShopOrder, c: ShopCustomer | undefined, f: Fulfilment | null, store: string, lang: Lang) {
  open(`${o.number} label`, lang, `<div class="box"><small>${tr(lang, 'From', 'من')}: ${esc(store)}</small><h1>${tr(lang, 'Deliver to', 'التوصيل إلى')}</h1><p style="font-size:20px"><b>${esc(c?.name ?? '')}</b><br>${addr(o)}<br><span dir="ltr">${esc(o.ship_to.phone || c?.phone || '')}</span></p><p>${tr(lang, 'Order', 'الطلب')}: <b dir="ltr">${esc(o.number)}</b>${f?.tracking ? `<br>${esc(f.carrier)} <span dir="ltr">${esc(f.tracking)}</span>` : ''}</p></div>`);
}
/** a UAE tax invoice layout: supplier name and TRN, number, date, customer, lines with VAT, totals in AED. Wording needs your accountant's review before you rely on it. */
export function printTaxInvoice(o: ShopOrder, lines: ShopOrderLine[], c: ShopCustomer | undefined, company: { name: string; trn: string }, lang: Lang) {
  const rows = lines.map((l) => `<tr><td>${esc(nameOf(l, lang))}<br><small dir="ltr">${esc(l.sku)}</small></td><td class="n">${l.qty}</td><td class="n">${aed(l.unit_price_fils)}</td><td class="n">${aed(l.line_net_fils)}</td><td class="n">${l.taxable ? '5%' : '0%'}</td></tr>`).join('');
  const r = (e: string, a: string, v: number, cls = '') => `<tr class="${cls}"><td colspan="3"></td><td>${tr(lang, e, a)}</td><td class="n">${aed(v)}</td></tr>`;
  open(`${o.number} tax invoice`, lang, `<h1>${tr(lang, 'Tax invoice', 'فاتورة ضريبية')}</h1><p><b>${esc(company.name)}</b><br>${tr(lang, 'Tax registration number', 'رقم التسجيل الضريبي')}: <span dir="ltr">${esc(company.trn || '—')}</span></p>
    <table><tr><td>${tr(lang, 'Invoice number', 'رقم الفاتورة')}</td><td dir="ltr">${esc(o.number)}</td><td>${tr(lang, 'Date', 'التاريخ')}</td><td dir="ltr">${esc((o.paid_at ?? o.placed_at).slice(0, 10))}</td></tr>
    <tr><td>${tr(lang, 'Customer', 'العميل')}</td><td colspan="3">${esc(c?.name ?? '')} · ${addr(o)}</td></tr></table>
    <table><tr><th>${tr(lang, 'Description', 'الوصف')}</th><th class="n">${tr(lang, 'Qty', 'الكمية')}</th><th class="n">${tr(lang, 'Unit price', 'سعر الوحدة')}</th><th class="n">${tr(lang, 'Amount', 'المبلغ')}</th><th class="n">${tr(lang, 'VAT', 'الضريبة')}</th></tr>${rows}
    ${r('Delivery', 'التوصيل', o.shipping_fils)}${o.discount_fils ? r('Discount', 'الخصم', -o.discount_fils) : ''}${r('Total before VAT', 'الإجمالي قبل الضريبة', o.net_fils)}${r('VAT 5%', 'ضريبة القيمة المضافة 5%', o.vat_fils)}${r('Total (AED)', 'الإجمالي (درهم)', o.total_fils, 'tot')}${o.refunded_fils ? r('Refunded', 'المسترد', -o.refunded_fils) : ''}</table>
    <small>${tr(lang, 'Amounts in UAE dirhams. Prepared from the order record.', 'المبالغ بالدرهم الإماراتي. أُعدت من سجل الطلب.')}</small>`);
}

/** a customer invoice (tax invoice): supplier and customer details, lines, VAT 5%, what was paid and what is due */
export function printInvoice(inv: Invoice, lines: InvoiceLine[], company: { name: string; trn: string }, lang: Lang) {
  const rows = lines.map((l) => `<tr><td>${esc(l.description)}</td><td class="n">${l.qty}</td><td class="n">${aed(l.unit_price_fils)}</td><td class="n">${l.discount_bp ? `${(l.discount_bp / 100).toFixed(2)}%` : ''}</td><td class="n">${aed(l.line_net_fils)}</td></tr>`).join('');
  const r = (e: string, a: string, v: number, cls = '') => `<tr class="${cls}"><td colspan="3"></td><td>${tr(lang, e, a)}</td><td class="n">${aed(v)}</td></tr>`;
  open(`${inv.number ?? 'Draft'} tax invoice`, lang, `<h1>${tr(lang, inv.status === 'void' ? 'Tax invoice (void)' : 'Tax invoice', inv.status === 'void' ? 'فاتورة ضريبية (ملغاة)' : 'فاتورة ضريبية')}</h1><p><b>${esc(company.name)}</b><br>${tr(lang, 'Tax registration number', 'رقم التسجيل الضريبي')}: <span dir="ltr">${esc(company.trn || '—')}</span></p>
    <table><tr><td>${tr(lang, 'Invoice number', 'رقم الفاتورة')}</td><td dir="ltr">${esc(inv.number ?? '')}</td><td>${tr(lang, 'Date', 'التاريخ')}</td><td dir="ltr">${esc(inv.issue_date ?? '')}</td></tr>
    <tr><td>${tr(lang, 'Customer', 'العميل')}</td><td>${esc(inv.customer_name)}${inv.customer_address ? `<br>${esc(inv.customer_address)}` : ''}</td><td>${tr(lang, 'Customer TRN', 'الرقم الضريبي للعميل')}</td><td dir="ltr">${esc(inv.customer_trn || '—')}</td></tr>
    <tr><td>${tr(lang, 'Due', 'الاستحقاق')}</td><td dir="ltr">${esc(inv.due_date ?? '')}</td><td colspan="2"></td></tr></table>
    <table><tr><th>${tr(lang, 'Description', 'الوصف')}</th><th class="n">${tr(lang, 'Qty', 'الكمية')}</th><th class="n">${tr(lang, 'Unit price', 'سعر الوحدة')}</th><th class="n">${tr(lang, 'Discount', 'الخصم')}</th><th class="n">${tr(lang, 'Amount', 'المبلغ')}</th></tr>${rows}
    ${r('Total before VAT', 'الإجمالي قبل الضريبة', inv.subtotal_fils)}${r('VAT 5%', 'ضريبة القيمة المضافة 5%', inv.vat_fils)}${r('Total (AED)', 'الإجمالي (درهم)', inv.total_fils, 'tot')}${inv.paid_fils ? r('Paid', 'المدفوع', -inv.paid_fils) + r('Balance due', 'المبلغ المستحق', inv.total_fils - inv.paid_fils, 'tot') : ''}</table>
    ${inv.notes ? `<p>${esc(inv.notes)}</p>` : ''}<small>${tr(lang, 'Amounts in UAE dirhams.', 'المبالغ بالدرهم الإماراتي.')}</small>`);
}
