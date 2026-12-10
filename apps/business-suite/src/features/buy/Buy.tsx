import { useState } from 'react';
import { Platform, View } from 'react-native';
import { filsToInput, parseAmount } from '@/core/money';
import { purchasing, type PoStatus, type PurchaseOrder, type Supplier } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const STATUS: Record<PoStatus, { l: Pair; tone: 'neutral' | 'info' | 'warning' | 'success' }> = { draft: { l: { en: 'Draft', ar: 'مسودة' }, tone: 'neutral' }, sent: { l: { en: 'Sent', ar: 'أُرسل' }, tone: 'info' }, partial: { l: { en: 'Partly received', ar: 'استُلم جزئيًا' }, tone: 'warning' }, received: { l: { en: 'Received', ar: 'تم الاستلام' }, tone: 'success' }, cancelled: { l: { en: 'Cancelled', ar: 'ملغي' }, tone: 'neutral' } };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function Suppliers() {
  const { L } = useI18n(); const title = L({ en: 'Suppliers', ar: 'الموردون' }); const me = useLoad(() => purchasing.me(), []); const list = useLoad(() => purchasing.suppliers(), []); const [edit, setEdit] = useState<Supplier | 'new' | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'Add a supplier', ar: 'إضافة مورد' })} onPress={() => setEdit('new')} testID="new-supplier" /> : undefined}>
      <DataTable caption={title} rows={list.data ?? []} rowKey={(s) => s.id} loading={list.loading} onRowPress={setEdit} rowLabel={(s) => `${L({ en: 'Open supplier', ar: 'فتح المورد' })} ${s.name}`}
        empty={<EmptyState title={L({ en: 'No suppliers yet', ar: 'لا يوجد موردون بعد' })} body={L({ en: 'Add the businesses you buy from.', ar: 'أضف الجهات التي تشتري منها.' })} />}
        columns={[{ key: 'n', label: L({ en: 'Name', ar: 'الاسم' }), primary: true, render: (s) => <Text weight="600">{s.name}</Text>, sort: (s) => s.name }, { key: 't', label: 'TRN', hideOnPhone: true, render: (s) => <Text style={{ writingDirection: 'ltr' }}>{s.trn || '–'}</Text> },
          { key: 'e', label: L({ en: 'Email', ar: 'البريد' }), hideOnPhone: true, render: (s) => <Text>{s.email || '–'}</Text> }, { key: 'd', label: L({ en: 'Pays in (days)', ar: 'السداد خلال (أيام)' }), align: 'end', render: (s) => <Text>{s.payment_days}</Text> }, { key: 'a', label: '', render: (s) => (s.active ? null : <Badge label={L({ en: 'Inactive', ar: 'غير نشط' })} />) }]} />
      {edit ? <SupplierDialog supplier={edit === 'new' ? null : edit} canEdit={edit === 'new' ? !!me.data?.canCreate : !!me.data?.canEdit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} /> : null}
    </Page>
  );
}
function SupplierDialog({ supplier, canEdit, onClose, onSaved }: { supplier: Supplier | null; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [v, setV] = useState({ name: supplier?.name ?? '', trn: supplier?.trn ?? '', email: supplier?.email ?? '', phone: supplier?.phone ?? '', address: supplier?.address ?? '', days: String(supplier?.payment_days ?? 30), note: supplier?.note ?? '', active: supplier?.active ?? true }); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await purchasing.saveSupplier(supplier?.id ?? null, { name: v.name, trn: v.trn, email: v.email, phone: v.phone, address: v.address, payment_days: Number(v.days), note: v.note, active: v.active }); onSaved(); } catch (e) { setErr(errText(e)); } };
  const f = (k: 'name' | 'trn' | 'email' | 'phone' | 'address' | 'days' | 'note', label: Pair, o: { ltr?: boolean; multiline?: boolean } = {}) => <TextField label={L(label)} value={v[k]} onChangeText={(x) => setV({ ...v, [k]: x })} ltr={o.ltr} multiline={o.multiline} readOnly={!canEdit} />;
  return (
    <Dialog title={supplier ? supplier.name : L({ en: 'New supplier', ar: 'مورد جديد' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{canEdit ? <Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void save()} disabled={!v.name.trim()} testID="save-supplier" /> : null}</>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}{f('name', { en: 'Name', ar: 'الاسم' })}{f('trn', { en: 'Tax registration number (15 digits, optional)', ar: 'رقم التسجيل الضريبي (15 رقمًا، اختياري)' }, { ltr: true })}{f('email', { en: 'Email', ar: 'البريد الإلكتروني' }, { ltr: true })}{f('phone', { en: 'Phone', ar: 'الهاتف' }, { ltr: true })}{f('address', { en: 'Address', ar: 'العنوان' })}{f('days', { en: 'Payment terms (days)', ar: 'مدة السداد (أيام)' }, { ltr: true })}{f('note', { en: 'Note', ar: 'ملاحظة' }, { multiline: true })}
        <Checkbox label={L({ en: 'Active (can receive new orders)', ar: 'نشط (يمكن إصدار طلبات له)' })} checked={v.active} onChange={(x) => setV({ ...v, active: x })} /></Stack>
    </Dialog>
  );
}

export function PurchaseOrders() {
  const { L, locale } = useI18n(); const title = L({ en: 'Purchase orders', ar: 'أوامر الشراء' }); const me = useLoad(() => purchasing.me(), []); const orders = useLoad(() => purchasing.orders(), []); const sups = useLoad(() => purchasing.suppliers().catch(() => []), []); const [open, setOpen] = useState<string | 'new' | null>(null); void locale;
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const name = (id: string) => sups.data?.find((s) => s.id === id)?.name ?? '–';
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'New purchase order', ar: 'أمر شراء جديد' })} onPress={() => setOpen('new')} testID="new-po" /> : undefined}>
      <DataTable caption={title} rows={orders.data ?? []} rowKey={(o) => o.id} loading={orders.loading} onRowPress={(o) => setOpen(o.id)} rowLabel={(o) => `${L({ en: 'Open order', ar: 'فتح الأمر' })} ${o.number}`}
        empty={<EmptyState title={L({ en: 'No purchase orders yet', ar: 'لا توجد أوامر شراء بعد' })} />}
        columns={[{ key: 'n', label: '#', primary: true, render: (o) => <Text weight="600" style={{ writingDirection: 'ltr' }}>{o.number}</Text>, sort: (o) => o.number }, { key: 's', label: L({ en: 'Supplier', ar: 'المورد' }), render: (o) => <Text>{name(o.supplier_id)}</Text> },
          { key: 'st', label: L({ en: 'Status', ar: 'الحالة' }), render: (o) => <Badge tone={STATUS[o.status].tone} label={L(STATUS[o.status].l)} /> }, { key: 't', label: L({ en: 'Total', ar: 'الإجمالي' }), align: 'end', render: (o) => <Amount fils={o.total_fils} />, sort: (o) => o.total_fils },
          { key: 'o', label: L({ en: 'Owed', ar: 'المستحق' }), align: 'end', hideOnPhone: true, render: (o) => <Amount fils={o.received_value_fils - o.paid_fils} /> }]} />
      {open ? <OrderDialog id={open} onClose={() => setOpen(null)} onChanged={() => { orders.reload(); }} suppliers={sups.data ?? []} me={me.data} /> : null}
    </Page>
  );
}

interface LineForm { variant_id: string; qty: string; cost: string }
function OrderDialog({ id, onClose, onChanged, suppliers, me }: { id: string | 'new'; onClose: () => void; onChanged: () => void; suppliers: Supplier[]; me: Awaited<ReturnType<typeof purchasing.me>> | null }) {
  const { L, money } = useI18n(); const errText = useErrorText(); const isNew = id === 'new'; const orders = useLoad(() => purchasing.orders(), [id]); const o = isNew ? null : (orders.data ?? []).find((x) => x.id === id) ?? null;
  const lines = useLoad(() => (isNew ? Promise.resolve([]) : purchasing.lines(id)), [id, o?.version]); const pays = useLoad(() => (isNew ? Promise.resolve([]) : purchasing.payments(id)), [id, o?.version]); const variants = useLoad(() => purchasing.variants().catch(() => []), []);
  const [sup, setSup] = useState(''); const [exp, setExp] = useState(''); const [note, setNote] = useState(''); const [form, setForm] = useState<LineForm[] | null>(null); const [err, setErr] = useState<string | null>(null); const [recv, setRecv] = useState<Record<string, string> | null>(null); const [pay, setPay] = useState<{ amount: string; method: 'bank' | 'cash' | 'cheque'; ref: string } | null>(null); const [busy, setBusy] = useState(false);
  const draft = isNew || o?.status === 'draft'; const rows: LineForm[] = form ?? (isNew ? [{ variant_id: '', qty: '1', cost: '' }] : (lines.data ?? []).map((l) => ({ variant_id: l.variant_id, qty: String(l.qty), cost: filsToInput(l.unit_cost_fils) })));
  const supplier = sup || o?.supplier_id || ''; const parsed = rows.map((r) => ({ variant_id: r.variant_id, qty: Math.trunc(Number(r.qty)), unit_cost_fils: parseAmount(r.cost) })); const bad = !supplier || parsed.some((p) => !p.variant_id || !(p.qty >= 1) || p.unit_cost_fils === null);
  const sub = parsed.reduce((s, p) => s + (p.qty >= 1 && p.unit_cost_fils ? p.qty * p.unit_cost_fils : 0), 0); const vat = Math.round(sub * 0.05);
  const run = async (f: () => Promise<unknown>, after?: () => void) => { setBusy(true); setErr(null); try { await f(); onChanged(); orders.reload(); lines.reload(); pays.reload(); after?.(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const save = () => run(async () => { const input = { supplier_id: supplier, expected_on: exp || (o?.expected_on ?? null), note: note || (o?.note ?? ''), lines: parsed.map((p) => ({ variant_id: p.variant_id, qty: p.qty, unit_cost_fils: p.unit_cost_fils! })) }; const nid = await purchasing.saveOrder(isNew ? null : id, input, o?.version); if (isNew) onClose(); else { setForm(null); } void nid; });
  const print = () => { if (Platform.OS !== 'web' || !o) return; const w = window.open('', '_blank', 'width=820,height=1000'); if (!w) return; const sname = suppliers.find((s) => s.id === o.supplier_id);
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(o.number)}</title><style>body{font:14px system-ui,sans-serif;margin:28px;color:#14181f}table{width:100%;border-collapse:collapse;margin:12px 0}td,th{padding:6px 8px;border-bottom:1px solid #d8dde6;text-align:start}.n{text-align:end}h1{font-size:22px;margin:0}</style></head><body><h1>Purchase order / أمر شراء · ${esc(o.number)}</h1><p>${esc(sname?.name ?? '')}${sname?.trn ? ` · TRN ${esc(sname.trn)}` : ''}</p>${o.expected_on ? `<p>Expected / المتوقع: ${esc(o.expected_on)}</p>` : ''}<table><tr><th>SKU</th><th>Item / المنتج</th><th class="n">Qty</th><th class="n">Unit cost (AED)</th><th class="n">Amount</th></tr>${(lines.data ?? []).map((l) => `<tr><td>${esc(l.sku)}</td><td>${esc(l.name)}</td><td class="n">${l.qty}</td><td class="n">${(l.unit_cost_fils / 100).toFixed(2)}</td><td class="n">${((l.qty * l.unit_cost_fils) / 100).toFixed(2)}</td></tr>`).join('')}<tr><td colspan="4">VAT 5% / ضريبة</td><td class="n">${(o.vat_fils / 100).toFixed(2)}</td></tr><tr><td colspan="4"><b>Total / الإجمالي</b></td><td class="n"><b>${(o.total_fils / 100).toFixed(2)}</b></td></tr></table>${o.note ? `<p>${esc(o.note)}</p>` : ''}<script>window.onload=function(){window.print()}</script></body></html>`); w.document.close(); };
  const owed = o ? o.received_value_fils - o.paid_fils : 0; const canRecv = !!me?.canReceive && (o?.status === 'sent' || o?.status === 'partial'); const canPay = !!me?.canPay && owed > 0;
  return (
    <Dialog title={o ? o.number : L({ en: 'New purchase order', ar: 'أمر شراء جديد' })} size="lg" onClose={onClose} footer={<>
      <Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
      {o && !isNew ? <Button variant="secondary" label={L({ en: 'Print', ar: 'طباعة' })} onPress={print} /> : null}
      {draft && me?.canEdit !== false ? <Button variant="secondary" label={L({ en: 'Save draft', ar: 'حفظ كمسودة' })} loading={busy} disabled={bad} onPress={() => void save()} testID="save-po" /> : null}
      {o?.status === 'draft' && me?.canEdit ? <Button label={L({ en: 'Send to supplier', ar: 'إرسال إلى المورد' })} loading={busy} onPress={() => void run(() => purchasing.setStatus(o.id, 'sent', o.version))} testID="send-po" /> : null}
      {o && (o.status === 'draft' || o.status === 'sent') && me?.canEdit ? <Button variant="ghost" label={L({ en: 'Cancel order', ar: 'إلغاء الأمر' })} onPress={() => void run(() => purchasing.setStatus(o.id, 'cancelled', o.version))} /> : null}
      {canRecv ? <Button label={L({ en: 'Receive goods', ar: 'استلام البضاعة' })} onPress={() => setRecv({})} testID="receive-po" /> : null}
      {canPay ? <Button label={L({ en: 'Pay supplier', ar: 'دفع للمورد' })} onPress={() => setPay({ amount: filsToInput(owed), method: 'bank', ref: '' })} testID="pay-po" /> : null}</>}>
      <Stack gap={3}>
        {err ? <Banner tone="danger" body={err} /> : null}
        {o ? <HRow gap={2} wrap><Badge tone={STATUS[o.status].tone} label={L(STATUS[o.status].l)} /><Text tone="text-muted">{L({ en: 'Owed to the supplier', ar: 'المستحق للمورد' })}: {money(owed)}</Text></HRow> : null}
        <Select label={L({ en: 'Supplier', ar: 'المورد' })} value={supplier} disabled={!draft} onChange={setSup} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={suppliers.filter((s) => s.active || s.id === supplier).map((s) => ({ value: s.id, label: s.name }))} />
        <HRow gap={3} wrap><View style={{ minWidth: 180, flex: 1 }}><TextField label={L({ en: 'Expected on', ar: 'التاريخ المتوقع' })} value={exp || o?.expected_on || ''} onChangeText={setExp} ltr hint="YYYY-MM-DD" readOnly={!draft} /></View><View style={{ minWidth: 220, flex: 2 }}><TextField label={L({ en: 'Note', ar: 'ملاحظة' })} value={note || o?.note || ''} onChangeText={setNote} readOnly={!draft} /></View></HRow>
        <Text variant="h3">{L({ en: 'Items', ar: 'المنتجات' })}</Text>
        {draft ? rows.map((r, i) => (
          <HRow key={i} gap={2} wrap align="flex-end">
            <View style={{ flexBasis: 260, flexGrow: 3 }}><Select label={`${L({ en: 'Item', ar: 'المنتج' })} ${i + 1}`} value={r.variant_id} onChange={(vid) => { const vv = variants.data?.find((x) => x.id === vid); setForm(rows.map((x, k) => (k === i ? { ...x, variant_id: vid, cost: x.cost || (vv?.cost_fils != null ? filsToInput(vv.cost_fils) : '') } : x))); }} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={(variants.data ?? []).map((x) => ({ value: x.id, label: `${x.sku} · ${x.product}` }))} /></View>
            <View style={{ flexBasis: 90 }}><TextField label={`${L({ en: 'Qty', ar: 'الكمية' })} ${i + 1}`} value={r.qty} onChangeText={(t) => setForm(rows.map((x, k) => (k === i ? { ...x, qty: t } : x)))} ltr inputMode="numeric" /></View>
            <View style={{ flexBasis: 130 }}><TextField label={`${L({ en: 'Unit cost (AED)', ar: 'تكلفة الوحدة (درهم)' })} ${i + 1}`} value={r.cost} onChangeText={(t) => setForm(rows.map((x, k) => (k === i ? { ...x, cost: t } : x)))} ltr inputMode="decimal" /></View>
            {rows.length > 1 ? <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove item', ar: 'حذف المنتج' })} ${i + 1}`} onPress={() => setForm(rows.filter((_, k) => k !== i))} /> : null}
          </HRow>)) : (lines.data ?? []).map((l) => <HRow key={l.id} justify="space-between" gap={3}><Text style={{ flexShrink: 1 }}>{l.sku} · {l.name}</Text><Text>{l.received}/{l.qty} × {money(l.unit_cost_fils)}</Text></HRow>)}
        {draft ? <HRow><Button size="sm" variant="secondary" label={L({ en: 'Add an item', ar: 'إضافة منتج' })} onPress={() => setForm([...rows, { variant_id: '', qty: '1', cost: '' }])} /></HRow> : null}
        <Card style={{ gap: 4 }}>
          <HRow justify="space-between"><Text>{L({ en: 'Goods', ar: 'البضاعة' })}</Text><Amount fils={draft ? sub : o?.subtotal_fils ?? 0} /></HRow><HRow justify="space-between"><Text>{L({ en: 'VAT (5%)', ar: 'الضريبة (5%)' })}</Text><Amount fils={draft ? vat : o?.vat_fils ?? 0} /></HRow>
          <HRow justify="space-between"><Text weight="600">{L({ en: 'Total', ar: 'الإجمالي' })}</Text><Amount fils={draft ? sub + vat : o?.total_fils ?? 0} /></HRow></Card>
        {(pays.data ?? []).length ? <><Text variant="h3">{L({ en: 'Payments', ar: 'الدفعات' })}</Text>{(pays.data ?? []).map((p) => <HRow key={p.id} justify="space-between"><Text>{p.paid_on} · {p.method}{p.ref ? ` · ${p.ref}` : ''}</Text><Amount fils={p.amount_fils} /></HRow>)}</> : null}
        {recv ? <Card style={{ gap: 8 }}><Text variant="h3">{L({ en: 'Goods received now', ar: 'البضاعة المستلمة الآن' })}</Text>
          {(lines.data ?? []).filter((l) => l.qty > l.received).map((l) => <TextField key={l.id} label={`${l.sku} (${L({ en: 'still due', ar: 'المتبقي' })} ${l.qty - l.received})`} value={recv[l.id] ?? ''} onChangeText={(t) => setRecv({ ...recv, [l.id]: t })} ltr inputMode="numeric" />)}
          <HRow gap={2}><Button label={L({ en: 'Add to stock', ar: 'إضافة إلى المخزون' })} loading={busy} onPress={() => void run(() => purchasing.receive(id, Object.entries(recv).filter(([, q]) => Number(q) > 0).map(([line_id, q]) => ({ line_id, qty: Math.trunc(Number(q)) }))), () => setRecv(null))} disabled={!Object.values(recv).some((q) => Number(q) > 0)} testID="confirm-receive" /><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setRecv(null)} /></HRow></Card> : null}
        {pay ? <Card style={{ gap: 8 }}><Text variant="h3">{L({ en: 'Pay the supplier', ar: 'دفع للمورد' })}</Text>
          <TextField label={L({ en: 'Amount (AED)', ar: 'المبلغ (درهم)' })} value={pay.amount} onChangeText={(t) => setPay({ ...pay, amount: t })} ltr inputMode="decimal" /><Select label={L({ en: 'How', ar: 'الطريقة' })} value={pay.method} onChange={(m) => setPay({ ...pay, method: m as typeof pay.method })} options={[{ value: 'bank', label: L({ en: 'Bank transfer', ar: 'تحويل بنكي' }) }, { value: 'cash', label: L({ en: 'Cash', ar: 'نقدًا' }) }, { value: 'cheque', label: L({ en: 'Cheque', ar: 'شيك' }) }]} /><TextField label={L({ en: 'Reference (optional)', ar: 'المرجع (اختياري)' })} value={pay.ref} onChangeText={(t) => setPay({ ...pay, ref: t })} ltr />
          <HRow gap={2}><Button label={L({ en: 'Record payment', ar: 'تسجيل الدفعة' })} loading={busy} onPress={() => void run(() => purchasing.pay(id, parseAmount(pay.amount) ?? 0, pay.method, pay.ref), () => setPay(null))} disabled={!parseAmount(pay.amount)} testID="confirm-pay" /><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setPay(null)} /></HRow></Card> : null}
      </Stack>
    </Dialog>
  );
}
export type { PurchaseOrder };
