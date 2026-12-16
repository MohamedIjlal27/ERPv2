import { useState } from 'react';
import { View } from 'react-native';
import { warehouses, type Warehouse } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { ReorderPanel } from '../shop/Back3';

export function Warehouses() {
  const { L } = useI18n(); const title = L({ en: 'Warehouses', ar: 'المستودعات' }); const me = useLoad(() => warehouses.me(), []); const whs = useLoad(() => warehouses.warehouses(), []); const vars = useLoad(() => warehouses.variants(), []);
  const stock = useLoad(() => warehouses.stock(), []); const transfers = useLoad(() => warehouses.transfers(), []); const sell = useLoad(() => warehouses.sellWarehouse().catch(() => null), []); const [dlg, setDlg] = useState<'wh' | 'transfer' | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const active = (whs.data ?? []).filter((w) => w.active); const wname = (id: string) => whs.data?.find((w) => w.id === id)?.name_en ?? '–'; const vname = (id: string) => { const v = vars.data?.find((x) => x.id === id); return v ? `${v.sku} · ${v.product}` : '–'; };
  const reload = () => { whs.reload(); stock.reload(); transfers.reload(); vars.reload(); };
  const rows = (vars.data ?? []).filter((v) => v.on_hand > 0).map((v) => ({ ...v, by: active.map((w) => stock.data?.find((s) => s.variant_id === v.id && s.warehouse_id === w.id)?.qty ?? 0) }));
  return (
    <Page title={title} actions={me.data?.canEdit ? <HRow gap={2}><Button variant="secondary" label={L({ en: 'New warehouse', ar: 'مستودع جديد' })} onPress={() => setDlg('wh')} testID="new-wh" /><Button label={L({ en: 'Move stock', ar: 'نقل مخزون' })} onPress={() => setDlg('transfer')} disabled={active.length < 2} testID="new-transfer" /></HRow> : undefined}>
      <Banner tone="info" body={L({ en: 'The company total stays in Inventory. The main warehouse holds whatever the other warehouses do not. Online sales draw on the warehouse chosen below; production uses the main warehouse.', ar: 'يبقى إجمالي الشركة في المخزون. يحتفظ المستودع الرئيسي بما لا تحتفظ به المستودعات الأخرى. تسحب المبيعات عبر الإنترنت من المستودع المختار أدناه، ويستخدم الإنتاج المستودع الرئيسي.' })} />
      {me.data?.canEdit ? <SellFrom whs={active} value={sell.data ?? null} onSaved={() => sell.reload()} /> : null}
      <DataTable caption={L({ en: 'Stock by warehouse', ar: 'المخزون حسب المستودع' })} rows={rows} rowKey={(r) => r.id} loading={vars.loading || stock.loading} empty={<EmptyState title={L({ en: 'No stock yet', ar: 'لا يوجد مخزون بعد' })} />}
        columns={[{ key: 'v', label: L({ en: 'Item', ar: 'المنتج' }), primary: true, render: (r) => <Text weight="600">{r.sku} · {r.product}</Text> },
          ...active.map((w, i) => ({ key: w.id, label: w.name_en, align: 'end' as const, render: (r: (typeof rows)[number]) => <Text>{r.by[i]}</Text> })), { key: 't', label: L({ en: 'Total', ar: 'الإجمالي' }), align: 'end' as const, render: (r: (typeof rows)[number]) => <Text weight="600">{r.on_hand}</Text> }]} />
      <Text variant="h3">{L({ en: 'Transfers', ar: 'التحويلات' })}</Text>
      <DataTable caption={L({ en: 'Transfers', ar: 'التحويلات' })} rows={transfers.data ?? []} rowKey={(t) => t.id} loading={transfers.loading} empty={<EmptyState title={L({ en: 'No transfers yet', ar: 'لا توجد تحويلات بعد' })} />}
        columns={[{ key: 'n', label: '#', primary: true, render: (t) => <Text weight="600" style={{ writingDirection: 'ltr' }}>{t.number}</Text> }, { key: 'r', label: L({ en: 'Route', ar: 'المسار' }), render: (t) => <Text>{wname(t.from_id)} → {wname(t.to_id)}</Text> },
          { key: 'l', label: L({ en: 'Items', ar: 'الأصناف' }), render: (t) => <Text>{t.lines.map((l) => `${vname(l.variant_id)} × ${l.qty}`).join(', ')}</Text> }]} />
      {me.data?.canEdit ? <ReorderPanel /> : null}
      {dlg === 'wh' ? <WarehouseDialog onClose={() => setDlg(null)} onSaved={() => { setDlg(null); reload(); }} /> : null}
      {dlg === 'transfer' ? <TransferDialog whs={active} vars={vars.data ?? []} stock={stock.data ?? []} onClose={() => setDlg(null)} onSaved={() => { setDlg(null); reload(); }} /> : null}
      {whs.data?.some((w) => !w.active) ? <HRow gap={2} wrap>{whs.data.filter((w) => !w.active).map((w) => <Badge key={w.id} tone="neutral" label={`${w.name_en} (${L({ en: 'closed', ar: 'مغلق' })})`} />)}</HRow> : null}
    </Page>
  );
}

function SellFrom({ whs, value, onSaved }: { whs: Warehouse[]; value: string | null; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [err, setErr] = useState<string | null>(null); const main = whs.find((w) => w.is_main)?.id ?? '';
  const change = async (id: string) => { setErr(null); try { await warehouses.setSellWarehouse(id === main ? null : id); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Stack gap={2}>
      <Select label={L({ en: 'Online sales draw from', ar: 'تسحب المبيعات عبر الإنترنت من' })} value={value ?? main} onChange={(v) => void change(v)} options={whs.map((w) => ({ value: w.id, label: w.name_en }))} />
      {err ? <Banner tone="danger" body={err} /> : null}
    </Stack>
  );
}

function WarehouseDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [code, setCode] = useState(''); const [en, setEn] = useState(''); const [ar, setAr] = useState(''); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await warehouses.saveWarehouse(null, { code, name_en: en, name_ar: ar }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={L({ en: 'New warehouse', ar: 'مستودع جديد' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void save()} disabled={!code.trim() || !en.trim()} testID="save-wh" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <TextField label={L({ en: 'Code', ar: 'الرمز' })} value={code} onChangeText={setCode} ltr hint="A-Z 0-9" /><TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={en} onChangeText={setEn} /><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={ar} onChangeText={setAr} /></Stack>
    </Dialog>
  );
}

function TransferDialog({ whs, vars, stock, onClose, onSaved }: { whs: Warehouse[]; vars: { id: string; sku: string; product: string }[]; stock: { warehouse_id: string; variant_id: string; qty: number }[]; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [from, setFrom] = useState(whs.find((w) => w.is_main)?.id ?? ''); const [to, setTo] = useState(''); const [note, setNote] = useState(''); const [lines, setLines] = useState([{ variant_id: '', qty: '1' }]); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const held = (v: string) => stock.find((s) => s.warehouse_id === from && s.variant_id === v)?.qty ?? 0; const opts = vars.filter((v) => held(v.id) > 0).map((v) => ({ value: v.id, label: `${v.sku} · ${v.product} (${held(v.id)})` }));
  const bad = !from || !to || from === to || lines.some((l) => !l.variant_id || !(Number(l.qty) >= 1) || Number(l.qty) > held(l.variant_id));
  const save = async () => { setBusy(true); setErr(null); try { await warehouses.transfer({ from_id: from, to_id: to, note, lines: lines.map((l) => ({ variant_id: l.variant_id, qty: Math.trunc(Number(l.qty)) })) }); onSaved(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const wopts = whs.map((w) => ({ value: w.id, label: w.name_en }));
  return (
    <Dialog title={L({ en: 'Move stock', ar: 'نقل مخزون' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Move', ar: 'نقل' })} loading={busy} disabled={bad} onPress={() => void save()} testID="save-transfer" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <Select label={L({ en: 'From', ar: 'من' })} value={from} onChange={(v) => { setFrom(v); setLines([{ variant_id: '', qty: '1' }]); }} options={wopts} /><Select label={L({ en: 'To', ar: 'إلى' })} value={to} onChange={setTo} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={wopts.filter((o) => o.value !== from)} />
        {lines.map((l, i) => <HRow key={i} gap={2} wrap align="flex-end"><View style={{ flexBasis: 260, flexGrow: 3 }}><Select label={`${L({ en: 'Item', ar: 'المنتج' })} ${i + 1}`} value={l.variant_id} onChange={(v) => setLines(lines.map((x, k) => (k === i ? { ...x, variant_id: v } : x)))} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={opts.filter((o) => o.value === l.variant_id || !lines.some((x) => x.variant_id === o.value))} /></View>
          <View style={{ flexBasis: 100 }}><TextField label={`${L({ en: 'Qty', ar: 'الكمية' })} ${i + 1}`} value={l.qty} onChangeText={(t) => setLines(lines.map((x, k) => (k === i ? { ...x, qty: t } : x)))} ltr inputMode="numeric" /></View></HRow>)}
        <HRow><Button size="sm" variant="secondary" label={L({ en: 'Add an item', ar: 'إضافة صنف' })} onPress={() => setLines([...lines, { variant_id: '', qty: '1' }])} /></HRow>
        <TextField label={L({ en: 'Note', ar: 'ملاحظة' })} value={note} onChangeText={setNote} /></Stack>
    </Dialog>
  );
}
