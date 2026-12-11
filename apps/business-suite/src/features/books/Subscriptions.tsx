import { useState } from 'react';
import { View } from 'react-native';
import { parseAmount } from '@/core/money';
import { invoicing, type Subscription } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const PERIOD: Record<Subscription['period'], Pair> = { monthly: { en: 'Monthly', ar: 'شهري' }, quarterly: { en: 'Quarterly', ar: 'ربع سنوي' }, yearly: { en: 'Yearly', ar: 'سنوي' } };
const ST: Record<Subscription['status'], { l: Pair; tone: 'success' | 'neutral' | 'info' }> = { active: { l: { en: 'Active', ar: 'نشط' }, tone: 'success' }, paused: { l: { en: 'Paused', ar: 'متوقف مؤقتا' }, tone: 'info' }, ended: { l: { en: 'Ended', ar: 'منتهٍ' }, tone: 'neutral' } };
const total = (s: Subscription) => { const net = s.lines.reduce((n, l) => n + Math.round(l.qty * l.unit_price_fils * (10000 - (l.discount_bp ?? 0)) / 10000), 0); return net + Math.round(net * 0.05); };

export function Subscriptions() {
  const { L } = useI18n(); const title = L({ en: 'Subscriptions', ar: 'الاشتراكات' }); const me = useLoad(() => invoicing.me(), []); const list = useLoad(() => invoicing.subscriptions(), []); const errText = useErrorText();
  const [open, setOpen] = useState<Subscription | 'new' | null>(null); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const run = async () => { setErr(null); setMsg(null); try { const n = await invoicing.runSubscriptions(); setMsg(L({ en: `${n} invoice(s) made.`, ar: `تم إنشاء ${n} فاتورة.` })); list.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Page title={title} actions={me.data?.canCreate ? <HRow gap={2}><Button variant="secondary" label={L({ en: 'Run due subscriptions', ar: 'تشغيل الاشتراكات المستحقة' })} onPress={() => void run()} testID="run-subs" /><Button label={L({ en: 'New subscription', ar: 'اشتراك جديد' })} onPress={() => setOpen('new')} testID="new-sub" /></HRow> : undefined}>
      {err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}
      <DataTable caption={title} rows={list.data ?? []} rowKey={(s) => s.id} loading={list.loading} onRowPress={me.data?.canEdit ? setOpen : undefined} rowLabel={(s) => `${L({ en: 'Open subscription', ar: 'فتح الاشتراك' })} ${s.customer_name}`} empty={<EmptyState title={L({ en: 'No subscriptions yet', ar: 'لا توجد اشتراكات بعد' })} />}
        columns={[{ key: 'c', label: L({ en: 'Customer', ar: 'العميل' }), primary: true, render: (s) => <Text weight="600">{s.customer_name}</Text> }, { key: 'p', label: L({ en: 'Every', ar: 'كل' }), render: (s) => <Text>{L(PERIOD[s.period])}</Text> }, { key: 'n', label: L({ en: 'Next invoice', ar: 'الفاتورة القادمة' }), render: (s) => <Text style={{ writingDirection: 'ltr' }}>{s.status === 'ended' ? '–' : s.next_run}</Text> },
          { key: 't', label: L({ en: 'Amount incl. VAT', ar: 'المبلغ شامل الضريبة' }), align: 'end', render: (s) => <Amount fils={total(s)} /> }, { key: 'r', label: L({ en: 'Invoices made', ar: 'الفواتير المنشأة' }), align: 'end', render: (s) => <Text>{s.runs}</Text> }, { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (s) => <Badge tone={ST[s.status].tone} label={L(ST[s.status].l)} /> }]} />
      {open ? <SubDialog sub={open === 'new' ? null : open} onClose={() => setOpen(null)} onChanged={() => list.reload()} /> : null}
    </Page>
  );
}

function SubDialog({ sub, onClose, onChanged }: { sub: Subscription | null; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const custs = useLoad(() => invoicing.customers().catch(() => []), []);
  const first = sub?.lines[0]; const [acct, setAcct] = useState(sub?.account_id ?? ''); const [name, setName] = useState(sub?.customer_name ?? ''); const [trn, setTrn] = useState(sub?.customer_trn ?? ''); const [period, setPeriod] = useState<string>(sub?.period ?? 'monthly');
  const [next, setNext] = useState(sub?.next_run ?? ''); const [end, setEnd] = useState(sub?.end_date ?? ''); const [auto, setAuto] = useState(sub?.auto_issue ? 'yes' : 'no'); const [desc, setDesc] = useState(first?.description ?? ''); const [qty, setQty] = useState(String(first?.qty ?? 1)); const [price, setPrice] = useState(first ? (first.unit_price_fils / 100).toFixed(2) : '');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const multi = (sub?.lines.length ?? 0) > 1;
  const go = async (f: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await f(); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const input = () => ({ account_id: acct || null, customer_name: name, customer_trn: trn, period: period as Subscription['period'], next_run: next, end_date: end || null, auto_issue: auto === 'yes', ...(multi ? {} : { lines: [{ description: desc, qty: Math.trunc(Number(qty)), unit_price_fils: parseAmount(price) ?? 0 }] }) });
  const bad = (!acct && !name.trim()) || !next || (!multi && (!desc.trim() || !(Number(qty) >= 1) || parseAmount(price) === null));
  return (
    <Dialog title={sub ? L({ en: 'Subscription', ar: 'الاشتراك' }) : L({ en: 'New subscription', ar: 'اشتراك جديد' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
      {sub && sub.status !== 'ended' ? <Button variant="ghost" label={sub.status === 'paused' ? L({ en: 'Resume', ar: 'استئناف' }) : L({ en: 'Pause', ar: 'إيقاف مؤقت' })} onPress={() => void go(() => invoicing.setSubscriptionStatus(sub.id, sub.status === 'paused' ? 'active' : 'paused'))} /> : null}
      {sub && sub.status !== 'ended' ? <Button variant="ghost" label={L({ en: 'End', ar: 'إنهاء' })} onPress={() => void go(() => invoicing.setSubscriptionStatus(sub.id, 'ended'))} /> : null}
      <Button label={L({ en: 'Save', ar: 'حفظ' })} loading={busy} disabled={bad} onPress={() => void go(() => invoicing.saveSubscription(sub?.id ?? null, input(), sub?.version))} testID="save-sub" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <Select label={L({ en: 'Customer (from CRM)', ar: 'العميل (من العملاء)' })} value={acct} onChange={(v) => { setAcct(v); const c = custs.data?.find((x) => x.id === v); if (c) { setName(c.name); setTrn(c.trn); } }} placeholder={L({ en: '(type a name below instead)', ar: '(اكتب الاسم أدناه)' })} options={(custs.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
        <HRow gap={3} wrap><View style={{ flex: 2, minWidth: 220 }}><TextField label={L({ en: 'Customer name', ar: 'اسم العميل' })} value={name} onChangeText={setName} /></View><View style={{ flex: 1, minWidth: 160 }}><TextField label={L({ en: 'Customer TRN', ar: 'الرقم الضريبي للعميل' })} value={trn} onChangeText={setTrn} ltr hint="15 digits" /></View></HRow>
        {multi ? <Banner tone="info" body={L({ en: `This subscription has ${sub!.lines.length} lines; they are kept as they are.`, ar: `يحتوي الاشتراك على ${sub!.lines.length} أسطر ويبقى كما هو.` })} /> : <HRow gap={2} wrap align="flex-end"><View style={{ flexBasis: 240, flexGrow: 3 }}><TextField label={L({ en: 'What is billed', ar: 'ما يتم فوترته' })} value={desc} onChangeText={setDesc} /></View><View style={{ flexBasis: 70 }}><TextField label={L({ en: 'Qty', ar: 'الكمية' })} value={qty} onChangeText={setQty} ltr inputMode="numeric" /></View><View style={{ flexBasis: 120 }}><TextField label={L({ en: 'Price (AED)', ar: 'السعر (درهم)' })} value={price} onChangeText={setPrice} ltr inputMode="decimal" /></View></HRow>}
        <HRow gap={3} wrap align="flex-end"><View style={{ flex: 1, minWidth: 140 }}><Select label={L({ en: 'Every', ar: 'كل' })} value={period} onChange={setPeriod} options={(['monthly', 'quarterly', 'yearly'] as const).map((p) => ({ value: p, label: L(PERIOD[p]) }))} /></View><View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'First / next invoice', ar: 'أول / تاريخ الفاتورة القادمة' })} value={next} onChangeText={setNext} ltr hint="YYYY-MM-DD" /></View><View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'Ends on (optional)', ar: 'ينتهي في (اختياري)' })} value={end} onChangeText={setEnd} ltr hint="YYYY-MM-DD" /></View></HRow>
        <Select label={L({ en: 'When due', ar: 'عند الاستحقاق' })} value={auto} onChange={setAuto} options={[{ value: 'no', label: L({ en: 'Make a draft for me to check', ar: 'إنشاء مسودة للمراجعة' }) }, { value: 'yes', label: L({ en: 'Issue the invoice straight away', ar: 'إصدار الفاتورة مباشرة' }) }]} />
      </Stack>
    </Dialog>
  );
}
