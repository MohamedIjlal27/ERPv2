import { useState } from 'react';
import { View } from 'react-native';
import { manufacturing, type Bom, type MoStatus, type ProductionOrder } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const STATUS: Record<MoStatus, { l: Pair; tone: 'neutral' | 'info' | 'success' }> = { draft: { l: { en: 'Draft', ar: 'مسودة' }, tone: 'neutral' }, released: { l: { en: 'Released', ar: 'مُصرَّح' }, tone: 'info' }, done: { l: { en: 'Done', ar: 'منتهٍ' }, tone: 'success' }, cancelled: { l: { en: 'Cancelled', ar: 'ملغي' }, tone: 'neutral' } };
const useBits = () => ({ me: useLoad(() => manufacturing.me(), []), vars: useLoad(() => manufacturing.variants(), []), boms: useLoad(() => manufacturing.boms(), []) });

export function Boms() {
  const { L } = useI18n(); const title = L({ en: 'Bills of materials', ar: 'قوائم المواد' }); const { me, vars, boms } = useBits(); const [open, setOpen] = useState<Bom | 'new' | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const nm = (id: string) => { const v = vars.data?.find((x) => x.id === id); return v ? `${v.sku} · ${v.product}` : '–'; };
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'New recipe', ar: 'وصفة جديدة' })} onPress={() => setOpen('new')} testID="new-bom" /> : undefined}>
      <Banner tone="info" body={L({ en: 'A recipe says what goes into one batch of a finished item. A production order makes some batches: the components leave stock and the finished goods arrive.', ar: 'تحدد الوصفة ما يدخل في دفعة واحدة من المنتج النهائي. يصنع أمر الإنتاج عدة دفعات: تخرج المكونات من المخزون وتدخل البضاعة التامة.' })} />
      <DataTable caption={title} rows={boms.data ?? []} rowKey={(b) => b.id} loading={boms.loading} onRowPress={setOpen} rowLabel={(b) => `${L({ en: 'Open recipe', ar: 'فتح الوصفة' })} ${nm(b.variant_id)}`} empty={<EmptyState title={L({ en: 'No recipes yet', ar: 'لا توجد وصفات بعد' })} />}
        columns={[{ key: 'f', label: L({ en: 'Finished item', ar: 'المنتج النهائي' }), primary: true, render: (b) => <Text weight="600">{nm(b.variant_id)}</Text> }, { key: 'y', label: L({ en: 'Makes per batch', ar: 'الناتج لكل دفعة' }), align: 'end', render: (b) => <Text>{b.yield_qty}</Text> }, { key: 'a', label: '', render: (b) => (b.active ? null : <Badge label={L({ en: 'Inactive', ar: 'غير نشط' })} />) }]} />
      {open ? <BomDialog bom={open === 'new' ? null : open} vars={vars.data ?? []} canEdit={open === 'new' ? !!me.data?.canCreate : !!me.data?.canEdit} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); boms.reload(); }} /> : null}
    </Page>
  );
}
function BomDialog({ bom, vars, canEdit, onClose, onSaved }: { bom: Bom | null; vars: { id: string; sku: string; product: string }[]; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const existing = useLoad(() => (bom ? manufacturing.bomLines(bom.id) : Promise.resolve([])), [bom?.id]);
  const [fin, setFin] = useState(bom?.variant_id ?? ''); const [yq, setYq] = useState(String(bom?.yield_qty ?? 1)); const [note, setNote] = useState(bom?.note ?? ''); const [lines, setLines] = useState<{ variant_id: string; qty: string }[] | null>(null); const [err, setErr] = useState<string | null>(null);
  const rows = lines ?? (bom ? (existing.data ?? []).map((l) => ({ variant_id: l.variant_id, qty: String(l.qty) })) : [{ variant_id: '', qty: '1' }]); const opts = vars.map((v) => ({ value: v.id, label: `${v.sku} · ${v.product}` }));
  const bad = !fin || !(Number(yq) >= 1) || rows.some((r) => !r.variant_id || !(Number(r.qty) >= 1));
  const save = async () => { setErr(null); try { await manufacturing.saveBom(bom?.id ?? null, { variant_id: fin, yield_qty: Math.trunc(Number(yq)), note, lines: rows.map((r) => ({ variant_id: r.variant_id, qty: Math.trunc(Number(r.qty)) })) }, bom?.version); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={bom ? L({ en: 'Recipe', ar: 'وصفة' }) : L({ en: 'New recipe', ar: 'وصفة جديدة' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{canEdit ? <Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void save()} disabled={bad} testID="save-bom" /> : null}</>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <Select label={L({ en: 'Finished item', ar: 'المنتج النهائي' })} value={fin} onChange={setFin} disabled={!canEdit || !!bom} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={opts} /><TextField label={L({ en: 'Makes per batch', ar: 'الناتج لكل دفعة' })} value={yq} onChangeText={setYq} ltr inputMode="numeric" readOnly={!canEdit} /><TextField label={L({ en: 'Note', ar: 'ملاحظة' })} value={note} onChangeText={setNote} readOnly={!canEdit} />
        <Text variant="h3">{L({ en: 'Components for one batch', ar: 'مكونات الدفعة الواحدة' })}</Text>
        {rows.map((r, i) => <HRow key={i} gap={2} wrap align="flex-end"><View style={{ flexBasis: 260, flexGrow: 3 }}><Select label={`${L({ en: 'Component', ar: 'المكوّن' })} ${i + 1}`} value={r.variant_id} onChange={(v) => setLines(rows.map((x, k) => (k === i ? { ...x, variant_id: v } : x)))} disabled={!canEdit} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={opts.filter((o) => o.value !== fin)} /></View>
          <View style={{ flexBasis: 100 }}><TextField label={`${L({ en: 'Qty', ar: 'الكمية' })} ${i + 1}`} value={r.qty} onChangeText={(t) => setLines(rows.map((x, k) => (k === i ? { ...x, qty: t } : x)))} ltr inputMode="numeric" readOnly={!canEdit} /></View>{canEdit && rows.length > 1 ? <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove component', ar: 'حذف المكوّن' })} ${i + 1}`} onPress={() => setLines(rows.filter((_, k) => k !== i))} /> : null}</HRow>)}
        {canEdit ? <HRow><Button size="sm" variant="secondary" label={L({ en: 'Add a component', ar: 'إضافة مكوّن' })} onPress={() => setLines([...rows, { variant_id: '', qty: '1' }])} /></HRow> : null}</Stack>
    </Dialog>
  );
}

export function Production() {
  const { L } = useI18n(); const title = L({ en: 'Production orders', ar: 'أوامر الإنتاج' }); const { me, vars, boms } = useBits(); const orders = useLoad(() => manufacturing.orders(), []); const [open, setOpen] = useState<ProductionOrder | 'new' | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const bomName = (id: string) => { const b = boms.data?.find((x) => x.id === id); const v = vars.data?.find((x) => x.id === b?.variant_id); return v ? `${v.sku} · ${v.product}` : '–'; };
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'New production order', ar: 'أمر إنتاج جديد' })} onPress={() => setOpen('new')} testID="new-mo" /> : undefined}>
      <DataTable caption={title} rows={orders.data ?? []} rowKey={(o) => o.id} loading={orders.loading} onRowPress={setOpen} rowLabel={(o) => `${L({ en: 'Open order', ar: 'فتح الأمر' })} ${o.number}`} empty={<EmptyState title={L({ en: 'No production orders yet', ar: 'لا توجد أوامر إنتاج بعد' })} />}
        columns={[{ key: 'n', label: '#', primary: true, render: (o) => <Text weight="600" style={{ writingDirection: 'ltr' }}>{o.number}</Text>, sort: (o) => o.number }, { key: 'f', label: L({ en: 'Item', ar: 'المنتج' }), render: (o) => <Text>{bomName(o.bom_id)}</Text> }, { key: 'r', label: L({ en: 'Batches', ar: 'الدفعات' }), align: 'end', render: (o) => <Text>{o.runs}</Text> },
          { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (o) => <Badge tone={STATUS[o.status].tone} label={L(STATUS[o.status].l)} /> }]} />
      {open ? <OrderDialog order={open === 'new' ? null : open} boms={(boms.data ?? []).filter((b) => b.active)} vars={vars.data ?? []} me={me.data} onClose={() => setOpen(null)} onChanged={() => { orders.reload(); vars.reload(); }} bomName={bomName} /> : null}
    </Page>
  );
}
function OrderDialog({ order, boms, vars, me, onClose, onChanged, bomName }: { order: ProductionOrder | null; boms: Bom[]; vars: { id: string; sku: string; product: string; free: number }[]; me: Awaited<ReturnType<typeof manufacturing.me>> | null; onClose: () => void; onChanged: () => void; bomName: (id: string) => string }) {
  const { L, money } = useI18n(); const errText = useErrorText(); const [bom, setBom] = useState(order?.bom_id ?? ''); const [runs, setRuns] = useState(String(order?.runs ?? 1)); const [planned, setPlanned] = useState(order?.planned_on ?? ''); const [note, setNote] = useState(order?.note ?? ''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const comps = useLoad(() => (bom ? manufacturing.bomLines(bom) : Promise.resolve([])), [bom]); const draft = !order || order.status === 'draft'; const n = Math.trunc(Number(runs)) || 0;
  const run = async (f: () => Promise<unknown>, close = false) => { setBusy(true); setErr(null); try { await f(); onChanged(); if (close) onClose(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const b = boms.find((x) => x.id === bom); const short = (comps.data ?? []).filter((l) => (vars.find((v) => v.id === l.variant_id)?.free ?? 0) < l.qty * n);
  return (
    <Dialog title={order ? order.number : L({ en: 'New production order', ar: 'أمر إنتاج جديد' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
      {draft && (me?.canEdit || (!order && me?.canCreate)) ? <Button variant="secondary" label={L({ en: 'Save draft', ar: 'حفظ كمسودة' })} loading={busy} disabled={!bom || n < 1} onPress={() => void run(() => manufacturing.saveOrder(order?.id ?? null, { bom_id: bom, runs: n, planned_on: planned || null, note }), !order)} testID="save-mo" /> : null}
      {order?.status === 'draft' && me?.canEdit ? <Button label={L({ en: 'Release', ar: 'تصريح' })} onPress={() => void run(() => manufacturing.setStatus(order.id, 'released', order.version), true)} testID="release-mo" /> : null}
      {order && (order.status === 'draft' || order.status === 'released') && me?.canEdit ? <Button variant="ghost" label={L({ en: 'Cancel order', ar: 'إلغاء الأمر' })} onPress={() => void run(() => manufacturing.setStatus(order.id, 'cancelled', order.version), true)} /> : null}
      {order?.status === 'released' && me?.canComplete ? <Button label={L({ en: 'Confirm: made', ar: 'تأكيد: تم الإنتاج' })} loading={busy} onPress={() => void run(() => manufacturing.complete(order.id), true)} testID="complete-mo" /> : null}</>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        {order ? <Badge tone={STATUS[order.status].tone} label={L(STATUS[order.status].l)} /> : null}
        <Select label={L({ en: 'Recipe', ar: 'الوصفة' })} value={bom} onChange={setBom} disabled={!draft} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={boms.map((x) => ({ value: x.id, label: bomName(x.id) }))} />
        <TextField label={L({ en: 'Batches to make', ar: 'عدد الدفعات' })} value={runs} onChangeText={setRuns} ltr inputMode="numeric" readOnly={!draft} /><TextField label={L({ en: 'Planned for', ar: 'مخطط في' })} value={planned} onChangeText={setPlanned} ltr hint="YYYY-MM-DD" readOnly={!draft} /><TextField label={L({ en: 'Note', ar: 'ملاحظة' })} value={note} onChangeText={setNote} readOnly={!draft} />
        {bom && n > 0 ? <Card style={{ gap: 4 }}><Text variant="h3">{L({ en: 'What it uses', ar: 'ما يستهلكه' })}</Text>{(comps.data ?? []).map((l) => { const v = vars.find((x) => x.id === l.variant_id); const need = l.qty * n; return <HRow key={l.id} justify="space-between" gap={3}><Text style={{ flexShrink: 1 }}>{v?.sku} · {v?.product}</Text><Text tone={(v?.free ?? 0) < need ? 'danger' : 'text'}>{need} / {v?.free ?? 0} {L({ en: 'free', ar: 'متاح' })}</Text></HRow>; })}
          <Text weight="600">{L({ en: 'Makes', ar: 'ينتج' })}: {(b?.yield_qty ?? 0) * n}</Text>{short.length && order?.status !== 'done' ? <Text tone="danger">{L({ en: 'Not enough of some components: confirming will be refused until they are in stock.', ar: 'بعض المكونات غير كافية: سيُرفض التأكيد حتى تتوفر في المخزون.' })}</Text> : null}</Card> : null}
        {order?.status === 'done' ? <Card style={{ gap: 4 }}><HRow justify="space-between"><Text>{L({ en: 'Made', ar: 'المنتَج' })}</Text><Text>{order.produced_qty}</Text></HRow><HRow justify="space-between"><Text>{L({ en: 'Cost of components', ar: 'تكلفة المكونات' })}</Text><Amount fils={order.cost_fils} /></HRow><Text tone="text-muted">{L({ en: 'Cost per item', ar: 'التكلفة للوحدة' })}: {money(Math.round(order.cost_fils / Math.max(1, order.produced_qty)))}</Text></Card> : null}</Stack>
    </Dialog>
  );
}
