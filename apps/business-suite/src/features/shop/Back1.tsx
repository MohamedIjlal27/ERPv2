import { useState } from 'react';
import { View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { EMIRATE_LABEL, nextSteps, refundable, type Emirate, type OrderStatus, type PaymentStatus } from '@/core/commerce';
import { parseAmount } from '@/core/money';
import { api, shop, type ShopCustomer, type ShopOrder } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Skeleton, Stack, Text, TextField, type Column } from '@/ui';
import { download, Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';
import { printLabel, printPickList, printTaxInvoice } from './printDocs';
import { Ltr } from '../hr/Hr1';

const crmHostLike = async () => (await api.list('contact').catch(() => [])).map((c) => ({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' ') }));
export const OSTATUS: Record<OrderStatus, { l: Pair; tone: 'neutral' | 'warning' | 'info' | 'success' | 'danger' }> = {
  pending_payment: { l: { en: 'Waiting for payment', ar: 'بانتظار الدفع' }, tone: 'warning' }, paid: { l: { en: 'Paid, to pack', ar: 'مدفوع، للتجهيز' }, tone: 'info' }, packed: { l: { en: 'Packed', ar: 'تم التجهيز' }, tone: 'info' },
  shipped: { l: { en: 'Shipped', ar: 'تم الشحن' }, tone: 'info' }, delivered: { l: { en: 'Delivered', ar: 'تم التسليم' }, tone: 'success' }, cancelled: { l: { en: 'Cancelled', ar: 'ملغي' }, tone: 'neutral' }, refunded: { l: { en: 'Refunded', ar: 'تم الاسترداد' }, tone: 'danger' },
};
/** a cash-on-delivery order is "paid" in the order flow (ready to pack) but nothing is paid yet: say so */
export const orderBadge = (o: { status: OrderStatus; payment_status: string }): { l: Pair; tone: 'neutral' | 'warning' | 'success' | 'danger' | 'info' } => (o.status === 'paid' && o.payment_status === 'cod_pending' ? { l: { en: 'Confirmed', ar: 'مؤكد' }, tone: 'info' } : OSTATUS[o.status]);
export const PSTATUS: Record<PaymentStatus, { l: Pair; tone: 'neutral' | 'warning' | 'success' | 'danger' | 'info' }> = {
  unpaid: { l: { en: 'Unpaid', ar: 'غير مدفوع' }, tone: 'neutral' }, cod_pending: { l: { en: 'Pay on delivery', ar: 'الدفع عند الاستلام' }, tone: 'info' }, paid: { l: { en: 'Paid', ar: 'مدفوع' }, tone: 'success' }, failed: { l: { en: 'Payment failed', ar: 'فشل الدفع' }, tone: 'danger' }, refund_due: { l: { en: 'Refund due', ar: 'استرداد مستحق' }, tone: 'warning' }, refunded: { l: { en: 'Refunded', ar: 'تم الاسترداد' }, tone: 'info' },
};
const ACTION: Partial<Record<OrderStatus, Pair>> = { packed: { en: 'Mark as packed', ar: 'تحديد كمجهز' }, shipped: { en: 'Ship with tracking', ar: 'شحن مع رقم تتبع' }, delivered: { en: 'Mark as delivered', ar: 'تحديد كمسلَّم' }, cancelled: { en: 'Cancel order', ar: 'إلغاء الطلب' } };

export function Orders() {
  const { L, dateTime } = useI18n(); const router = useRouter(); const orders = useLoad(() => shop.orders(), []); const custs = useLoad(() => shop.customers().catch(() => []), []); const [st, setSt] = useState('');
  if (orders.error === 'FORBIDDEN') return <Page title={L({ en: 'Orders', ar: 'الطلبات' })}><DeniedState /></Page>;
  const name = (id: string) => custs.data?.find((c) => c.id === id)?.name ?? '';
  const rows = (orders.data ?? []).filter((o) => !st || o.status === st);
  const cols: Column<ShopOrder>[] = [
    { key: 'n', label: L({ en: 'Order', ar: 'الطلب' }), primary: true, render: (o) => <View><Text weight="600" tone="accent"><Ltr>{o.number}</Ltr></Text><Text variant="caption" tone="text-muted">{dateTime(o.placed_at)}</Text></View>, sort: (o) => o.placed_at },
    { key: 'c', label: L({ en: 'Customer', ar: 'العميل' }), render: (o) => <Text>{name(o.customer_id) || '–'}</Text> },
    { key: 'e', label: L({ en: 'Emirate', ar: 'الإمارة' }), hideOnPhone: true, render: (o) => <Text>{o.ship_to.emirate ? L(EMIRATE_LABEL[o.ship_to.emirate as Emirate]) : '–'}</Text> },
    { key: 't', label: L({ en: 'Total', ar: 'الإجمالي' }), align: 'end', render: (o) => <Amount fils={o.total_fils} />, sort: (o) => o.total_fils },
    { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (o) => <Badge tone={orderBadge(o).tone} label={L(orderBadge(o).l)} /> },
    { key: 'p', label: L({ en: 'Payment', ar: 'الدفع' }), hideOnPhone: true, render: (o) => <Badge tone={PSTATUS[o.payment_status].tone} label={L(PSTATUS[o.payment_status].l)} /> },
  ];
  return (
    <Page title={L({ en: 'Orders', ar: 'الطلبات' })}>
      <Card><View style={{ flexBasis: 240, maxWidth: 320 }}><Select label={L({ en: 'Status', ar: 'الحالة' })} value={st} onChange={setSt} placeholder={L({ en: 'All orders', ar: 'كل الطلبات' })} options={(Object.keys(OSTATUS) as OrderStatus[]).map((s) => ({ value: s, label: L(OSTATUS[s].l) }))} /></View></Card>
      <DataTable caption={L({ en: 'Orders', ar: 'الطلبات' })} columns={cols} rows={rows} rowKey={(o) => o.id} loading={orders.loading} onRowPress={(o) => router.push(`/shop/orders/${o.id}` as never)} rowLabel={(o) => `${L({ en: 'Open order', ar: 'فتح الطلب' })} ${o.number}`} empty={<EmptyState title={L({ en: 'No orders yet', ar: 'لا طلبات بعد' })} />} />
    </Page>
  );
}

export function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>(); const { session } = useSession(); const { L, dateTime, locale, money } = useI18n(); const errText = useErrorText(); const me = useLoad(() => shop.me(), []);
  const orders = useLoad(() => shop.orders(), []); const lines = useLoad(() => shop.orderLines(id), [id]); const events = useLoad(() => shop.orderEvents(id), [id]); const ful = useLoad(() => shop.fulfilment(id), [id]); const custs = useLoad(() => shop.customers().catch(() => []), []);
  const [dlg, setDlg] = useState<'ship' | 'cancel' | 'refund' | 'partial' | null>(null); const [amt, setAmt] = useState(''); const [qtys, setQtys] = useState<Record<string, string>>({}); const [carrier, setCarrier] = useState(''); const [tracking, setTracking] = useState(''); const [note, setNote] = useState(''); const [restock, setRestock] = useState(true); const [err, setErr] = useState<string | null>(null);
  const o = (orders.data ?? []).find((x) => x.id === id); const reload = () => { orders.reload(); events.reload(); ful.reload(); lines.reload(); };
  if (orders.loading) return <Page title="…"><Skeleton height={200} /></Page>;
  if (!o) return <Page title={L({ en: 'Order', ar: 'طلب' })}><EmptyState title={L({ en: 'Order not found', ar: 'الطلب غير موجود' })} /></Page>;
  const cust = (custs.data ?? []).find((c) => c.id === o.customer_id);
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setDlg(null); setNote(''); reload(); } catch (e) { setErr(errText(e)); } };
  const steps = me.data?.canEditOrders ? nextSteps(o.status) : [];
  return (
    <Page title={o.number} actions={<>{steps.map((s) => <Button key={s} variant={s === 'cancelled' ? 'secondary' : 'primary'} label={L(ACTION[s]!)} onPress={() => { setErr(null); if (s === 'shipped') setDlg('ship'); else if (s === 'cancelled') setDlg('cancel'); else void act(() => shop.setStatus(o.id, s, o.version)); }} testID={`to-${s}`} />)}
      {me.data?.canRefund && refundable(o.payment_status) ? <Button variant="secondary" label={L({ en: 'Refund', ar: 'استرداد' })} onPress={() => { setErr(null); setDlg('refund'); }} testID="refund" /> : null}
      {me.data?.canRefund && o.payment_status === 'paid' ? <Button variant="secondary" label={L({ en: 'Partial refund', ar: 'استرداد جزئي' })} onPress={() => { setErr(null); setAmt(''); setQtys({}); setNote(''); setDlg('partial'); }} testID="partial-refund" /> : null}</>}>
      {err && !dlg ? <Banner tone="danger" body={err} /> : null}
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Print', ar: 'طباعة' })}</Text><HRow gap={2} wrap>
        <Button size="sm" variant="secondary" label={L({ en: 'Pick list', ar: 'قائمة التجهيز' })} onPress={() => printPickList(o, lines.data ?? [], locale)} testID="print-pick" />
        <Button size="sm" variant="secondary" label={L({ en: 'Delivery label', ar: 'ملصق التوصيل' })} onPress={() => printLabel(o, cust, ful.data ?? null, session?.company.name ?? '', locale)} testID="print-label" />
        <Button size="sm" variant="secondary" label={L({ en: 'Tax invoice', ar: 'فاتورة ضريبية' })} onPress={() => printTaxInvoice(o, lines.data ?? [], cust, { name: session?.company.name ?? '', trn: session?.company.trn ?? '' }, locale)} testID="print-invoice" disabled={o.payment_status === 'unpaid' || o.payment_status === 'failed'} /></HRow>
        <Text variant="caption" tone="text-muted">{L({ en: 'Opens a print page: print it or save it as a PDF. Ask your accountant to review the tax invoice layout before you give it to customers.', ar: 'تفتح صفحة طباعة: اطبعها أو احفظها كملف PDF. اطلب من محاسبك مراجعة تصميم الفاتورة الضريبية قبل تسليمها للعملاء.' })}</Text></Card>
      <Link href={'/shop' as never}><View style={{ minHeight: 44, justifyContent: 'center' }}><Text tone="accent" weight="600">{L({ en: '← All orders', ar: 'جميع الطلبات →' })}</Text></View></Link>
      <HRow gap={2} wrap><Badge tone={orderBadge(o).tone} label={L(orderBadge(o).l)} /><Badge tone={PSTATUS[o.payment_status].tone} label={L(PSTATUS[o.payment_status].l)} /><Text tone="text-muted">{dateTime(o.placed_at)}</Text></HRow>
      {o.payment_status === 'refund_due' ? <Banner tone="warning" title={L({ en: 'Money is owed to the customer', ar: 'مبلغ مستحق للعميل' })} body={L({ en: 'Refund it at your payment provider, then record it here with the Refund button.', ar: 'أعده عبر مزود الدفع ثم سجّله هنا بزر «استرداد».' })} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        <Card style={{ flexBasis: 300, flexGrow: 1, gap: 4 }}><Text variant="h3" level={2}>{L({ en: 'Customer', ar: 'العميل' })}</Text>{cust ? <><Text weight="600">{cust.name}</Text><Ltr>{cust.email}</Ltr><Ltr>{cust.phone || '–'}</Ltr></> : <Text tone="text-muted">–</Text>}
          <Text variant="h3" level={2} style={{ marginTop: 8 }}>{L({ en: 'Deliver to', ar: 'التوصيل إلى' })}</Text>{o.ship_to.line1 ? <Text>{o.ship_to.line1}, {o.ship_to.area} {o.ship_to.emirate ? L(EMIRATE_LABEL[o.ship_to.emirate as Emirate]) : ''}</Text> : <Text tone="text-muted">{L({ en: 'Removed (privacy request)', ar: 'تمت إزالته (طلب خصوصية)' })}</Text>}
          {ful.data ? <><Text variant="h3" level={2} style={{ marginTop: 8 }}>{L({ en: 'Tracking', ar: 'التتبع' })}</Text><Ltr>{ful.data.carrier} {ful.data.tracking}</Ltr></> : null}</Card>
        <Card style={{ flexBasis: 300, flexGrow: 2, flexShrink: 1, gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Items', ar: 'المنتجات' })}</Text>
          {(lines.data ?? []).map((l) => <HRow key={l.id} justify="space-between" gap={3}><Text style={{ flexShrink: 1 }}>{l.qty} × {locale === 'ar' && l.name_ar ? l.name_ar : l.name_en} <Ltr tone="text-muted">{l.sku}</Ltr></Text><Amount fils={l.line_net_fils} /></HRow>)}
          <HRow justify="space-between"><Text tone="text-muted">{L({ en: 'Delivery', ar: 'التوصيل' })}</Text><Amount fils={o.shipping_fils} /></HRow>{o.discount_fils ? <HRow justify="space-between"><Text tone="text-muted">{L({ en: 'Discount', ar: 'الخصم' })}{o.promo_code ? ` (${o.promo_code})` : ''}</Text><Amount fils={-o.discount_fils} /></HRow> : null}
          <HRow justify="space-between"><Text tone="text-muted">{L({ en: 'Total before VAT', ar: 'الإجمالي قبل الضريبة' })}</Text><Amount fils={o.net_fils} /></HRow><HRow justify="space-between"><Text tone="text-muted">{L({ en: 'VAT (5%)', ar: 'الضريبة (5%)' })}</Text><Amount fils={o.vat_fils} /></HRow><HRow justify="space-between"><Text variant="h3" level={2}>{L({ en: 'Total', ar: 'الإجمالي' })}</Text><Amount fils={o.total_fils} variant="h3" /></HRow></Card>
      </View>
      <Card style={{ gap: 4 }}><Text variant="h3" level={2}>{L({ en: 'Timeline', ar: 'السجل' })}</Text>{(events.data ?? []).map((e) => <HRow key={e.id} gap={3} wrap><Text tone="text-muted" style={{ minWidth: 160 }}>{dateTime(e.at)}</Text><Text weight="600">{e.kind}</Text><Text tone="text-muted">{e.note}</Text></HRow>)}</Card>
      {dlg === 'ship' ? <Dialog title={L({ en: 'Ship this order', ar: 'شحن هذا الطلب' })} size="sm" onClose={() => setDlg(null)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setDlg(null)} /><Button label={L({ en: 'Mark as shipped', ar: 'تحديد كمشحون' })} disabled={!tracking.trim()} onPress={() => void act(() => shop.setStatus(o.id, 'shipped', o.version, { carrier, tracking }))} testID="ship-confirm" /></>}>
        {err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Carrier', ar: 'شركة الشحن' })} value={carrier} onChangeText={setCarrier} /><TextField label={L({ en: 'Tracking number', ar: 'رقم التتبع' })} value={tracking} onChangeText={setTracking} ltr required /></Dialog> : null}
      {dlg === 'cancel' ? <Dialog title={L({ en: 'Cancel this order', ar: 'إلغاء هذا الطلب' })} size="sm" onClose={() => setDlg(null)} footer={<><Button variant="ghost" label={L({ en: 'Keep order', ar: 'إبقاء الطلب' })} onPress={() => setDlg(null)} /><Button label={L({ en: 'Cancel the order', ar: 'إلغاء الطلب' })} onPress={() => void act(() => shop.setStatus(o.id, 'cancelled', o.version, { note }))} testID="cancel-confirm" /></>}>
        {err ? <Banner tone="danger" body={err} /> : null}<Text>{o.payment_status === 'paid' ? L({ en: 'The stock goes back on the shelf and the refund is marked as due.', ar: 'يعود المخزون إلى الرف ويُسجَّل الاسترداد كمستحق.' }) : L({ en: 'The reserved stock is released.', ar: 'يُفرج عن المخزون المحجوز.' })}</Text><TextField label={L({ en: 'Note (optional)', ar: 'ملاحظة (اختياري)' })} value={note} onChangeText={setNote} /></Dialog> : null}
      {o.refunded_fils > 0 && o.payment_status === 'paid' ? <Banner tone="info" body={`${L({ en: 'Refunded so far', ar: 'المسترد حتى الآن' })}: ${money(o.refunded_fils)} · ${L({ en: 'left to refund', ar: 'المتبقي للاسترداد' })}: ${money(o.total_fils - o.refunded_fils)}`} /> : null}
      {dlg === 'partial' ? <Dialog title={L({ en: 'Partial refund', ar: 'استرداد جزئي' })} size="sm" onClose={() => setDlg(null)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setDlg(null)} /><Button label={L({ en: 'Record refund', ar: 'تسجيل الاسترداد' })} disabled={!note.trim() || !parseAmount(amt)} onPress={() => void act(() => shop.refundPartial(o.id, parseAmount(amt) ?? 0, (lines.data ?? []).map((l) => ({ line_id: l.id, qty: Number(qtys[l.id] || 0) })).filter((r) => r.qty > 0), note))} testID="partial-confirm" /></>}>
        {err ? <Banner tone="danger" body={err} /> : null}<Text>{L({ en: 'Records that part of the amount went back to the customer. Make the refund at your payment provider first.', ar: 'يسجل أن جزءًا من المبلغ أُعيد للعميل. أجرِ الاسترداد لدى مزود الدفع أولًا.' })} {L({ en: 'Left to refund', ar: 'المتبقي للاسترداد' })}: {money(o.total_fils - o.refunded_fils)}</Text>
        <TextField label={L({ en: 'Amount (AED, incl. VAT)', ar: 'المبلغ (درهم، شامل الضريبة)' })} value={amt} onChangeText={setAmt} ltr inputMode="decimal" required />
        {(lines.data ?? []).filter((l) => l.qty - l.restocked > 0).map((l) => <TextField key={l.id} label={`${L({ en: 'Put back in stock', ar: 'إعادة للمخزون' })}: ${locale === 'ar' && l.name_ar ? l.name_ar : l.name_en} (${L({ en: 'up to', ar: 'حتى' })} ${l.qty - l.restocked})`} value={qtys[l.id] ?? ''} onChangeText={(x) => setQtys({ ...qtys, [l.id]: x })} ltr inputMode="numeric" />)}
        <TextField label={L({ en: 'Reason', ar: 'السبب' })} value={note} onChangeText={setNote} required /></Dialog> : null}
      {dlg === 'refund' ? <Dialog title={L({ en: 'Record a refund', ar: 'تسجيل استرداد' })} size="sm" onClose={() => setDlg(null)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setDlg(null)} /><Button label={L({ en: 'Refund', ar: 'استرداد' })} disabled={!note.trim()} onPress={() => void act(() => shop.refund(o.id, restock, note))} testID="refund-confirm" /></>}>
        {err ? <Banner tone="danger" body={err} /> : null}<Text>{L({ en: 'This records that the whole amount went back to the customer. Make the refund at your payment provider first.', ar: 'يسجل هذا أن المبلغ كاملًا أُعيد للعميل. أجرِ الاسترداد لدى مزود الدفع أولًا.' })}</Text>
        <Checkbox label={L({ en: 'Put the items back in stock', ar: 'أعد المنتجات إلى المخزون' })} checked={restock} onChange={setRestock} /><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={note} onChangeText={setNote} required /></Dialog> : null}
    </Page>
  );
}

// ---------------------------------------------------------------- customers
export function Customers() {
  const { L } = useI18n(); const me = useLoad(() => shop.me(), []); const list = useLoad(() => shop.customers(), []); const orders = useLoad(() => shop.orders().catch(() => []), []); const [open, setOpen] = useState<ShopCustomer | null>(null); const [q, setQ] = useState('');
  if (list.error === 'FORBIDDEN') return <Page title={L({ en: 'Customers', ar: 'العملاء' })}><DeniedState /></Page>;
  const rows = (list.data ?? []).filter((c) => `${c.name} ${c.email}`.toLowerCase().includes(q.toLowerCase()));
  const count = (id: string) => (orders.data ?? []).filter((o) => o.customer_id === id).length;
  return (
    <Page title={L({ en: 'Customers', ar: 'العملاء' })}>
      <Card><TextField label={L({ en: 'Search', ar: 'بحث' })} value={q} onChangeText={setQ} /></Card>
      <DataTable caption={L({ en: 'Customers', ar: 'العملاء' })} rows={rows} rowKey={(c) => c.id} loading={list.loading} onRowPress={setOpen} rowLabel={(c) => `${L({ en: 'Open', ar: 'فتح' })} ${c.name}`} columns={[
        { key: 'n', label: L({ en: 'Name', ar: 'الاسم' }), primary: true, render: (c) => <Text weight="600" tone="accent">{c.name}</Text>, sort: (c) => c.name }, { key: 'e', label: L({ en: 'Email', ar: 'البريد' }), hideOnPhone: true, render: (c) => <Ltr>{c.email}</Ltr> },
        { key: 'o', label: L({ en: 'Orders', ar: 'الطلبات' }), align: 'end', render: (c) => <Ltr>{count(c.id)}</Ltr> }, { key: 'm', label: L({ en: 'Offers', ar: 'العروض' }), hideOnPhone: true, render: (c) => (c.marketing_consent ? <Badge tone="success" label={L({ en: 'Agreed', ar: 'موافق' })} /> : <Badge label={L({ en: 'No', ar: 'لا' })} />) }]} />
      {open ? <CustomerDialog c={open} canEdit={!!me.data?.canCustomers} linkEnabled={!!me.data?.linkEnabled} onClose={() => setOpen(null)} onChanged={() => { list.reload(); setOpen(null); }} /> : null}
      <Text variant="caption" tone="text-muted">{L({ en: 'Customers are created from orders. Opening one shows their orders; exporting and erasing follow the UAE personal data law.', ar: 'يُنشأ العملاء من الطلبات. يعرض فتح العميل طلباته؛ والتصدير والمحو وفق قانون حماية البيانات الشخصية.' })}</Text>
    </Page>
  );
}
function CustomerDialog({ c, canEdit, linkEnabled, onClose, onChanged }: { c: ShopCustomer; canEdit: boolean; linkEnabled: boolean; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [err, setErr] = useState<string | null>(null); const orders = useLoad(() => shop.orders(), []); const contacts = useLoad(() => crmHostLike(), []); const [contact, setContact] = useState(c.crm_contact_id ?? ''); const books = useLoad(() => shop.priceBooks().catch(() => []), []); const [book, setBook] = useState(c.price_book_id ?? ''); const [ok, setOk] = useState<string | null>(null);
  const mine = (orders.data ?? []).filter((o) => o.customer_id === c.id); const act = async (f: () => Promise<unknown>, msg?: string) => { setErr(null); setOk(null); try { await f(); if (msg) setOk(msg); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={c.name} size="lg" onClose={onClose} footer={<Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />}>
      {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={ok} /> : null}
      <Stack gap={2}><Ltr>{c.email}</Ltr><Ltr>{c.phone || '–'}</Ltr>{c.anonymised_at ? <Badge tone="neutral" label={L({ en: 'Anonymised', ar: 'مجهول الهوية' })} /> : null}</Stack>
      <Text variant="h3" level={2}>{L({ en: 'Orders', ar: 'الطلبات' })}</Text>{mine.length ? mine.map((o) => <HRow key={o.id} gap={3} wrap><Link href={`/shop/orders/${o.id}` as never}><Text tone="accent" weight="600"><Ltr>{o.number}</Ltr></Text></Link><Badge tone={OSTATUS[o.status].tone} label={L(OSTATUS[o.status].l)} /><Amount fils={o.total_fils} /></HRow>) : <Text tone="text-muted">{L({ en: 'None.', ar: 'لا يوجد.' })}</Text>}
      {canEdit && !c.anonymised_at ? <>
        <Text variant="h3" level={2}>{L({ en: 'Price book', ar: 'قائمة الأسعار' })}</Text>
        <Select label={L({ en: 'Prices this customer sees when signed in', ar: 'الأسعار التي يراها العميل عند تسجيل الدخول' })} value={book} onChange={(b) => { setBook(b); void act(() => shop.setCustomerBook(c.id, b || null), L({ en: 'Saved.', ar: 'تم الحفظ.' })); }} placeholder={L({ en: '(normal prices)', ar: '(الأسعار العادية)' })} options={(books.data ?? []).map((b) => ({ value: b.id, label: b.name }))} testID="customer-book" />
        <Text variant="h3" level={2}>{L({ en: 'Link to a CRM contact', ar: 'ربط بجهة اتصال في CRM' })}</Text>
        {linkEnabled ? <HRow gap={2} wrap align="flex-end"><View style={{ flexBasis: 260, flexGrow: 1 }}><Select label={L({ en: 'Contact', ar: 'جهة الاتصال' })} value={contact} onChange={setContact} placeholder={L({ en: '(not linked)', ar: '(غير مرتبط)' })} options={(contacts.data ?? []).map((x) => ({ value: x.id, label: x.name }))} /></View>
          <Button variant="secondary" label={L({ en: 'Save link', ar: 'حفظ الربط' })} onPress={() => void act(async () => { await shop.linkContact(c.id, contact || null); }, L({ en: 'Saved.', ar: 'تم الحفظ.' }))} testID="save-link" /></HRow>
          : <Banner tone="info" body={L({ en: 'Linking shop orders to CRM contacts is switched off. An administrator can turn it on in Settings. It is never automatic: you choose the contact.', ar: 'ربط طلبات المتجر بجهات اتصال CRM متوقف. يمكن للمسؤول تفعيله من الإعدادات. ولا يتم تلقائيًا: أنت تختار جهة الاتصال.' })} />}
        <HRow gap={2} wrap><Button variant="secondary" label={L({ en: 'Download data (JSON)', ar: 'تنزيل البيانات (JSON)' })} onPress={() => void act(async () => download(`customer-${c.id}.json`, JSON.stringify(await shop.exportCustomer(c.id), null, 2), 'application/json'))} />
          <Button variant="danger" label={L({ en: 'Erase this customer', ar: 'محو هذا العميل' })} onPress={() => void act(async () => { await shop.anonymiseCustomer(c.id); onChanged(); })} testID="erase-customer" /></HRow>
        <Text variant="caption" tone="text-muted">{L({ en: 'Erasing removes name, email, phone and delivery addresses. Orders and totals stay for your accounts. It is refused while an order is still open.', ar: 'يزيل المحو الاسم والبريد والهاتف وعناوين التوصيل. تبقى الطلبات والمجاميع لحساباتك. يُرفض ما دام هناك طلب مفتوح.' })}</Text></> : null}
    </Dialog>
  );
}
