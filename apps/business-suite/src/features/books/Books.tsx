import { useState } from 'react';
import { View } from 'react-native';
import { toCsv } from '@/core/csv';
import { parseAmount } from '@/core/money';
import { accounting, type AccountType, type JournalEntry, type LedgerAccount } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { download, Page, useErrorText, useLoad } from '../common';

const TYPE: Record<AccountType, Pair> = { asset: { en: 'Asset', ar: 'أصل' }, liability: { en: 'Liability', ar: 'التزام' }, equity: { en: 'Equity', ar: 'حقوق ملكية' }, income: { en: 'Income', ar: 'إيراد' }, expense: { en: 'Expense', ar: 'مصروف' } };
const SRC: Record<string, Pair> = { manual: { en: 'Manual', ar: 'يدوي' }, order: { en: 'Shop sale', ar: 'بيع من المتجر' }, refund: { en: 'Refund', ar: 'استرداد' }, receipt: { en: 'Goods received', ar: 'استلام بضاعة' }, supplier_payment: { en: 'Supplier payment', ar: 'دفعة لمورد' }, reversal: { en: 'Reversal', ar: 'عكس قيد' }, payroll: { en: 'Payroll', ar: 'الرواتب' }, payroll_payment: { en: 'Salaries paid', ar: 'صرف الرواتب' }, asset_purchase: { en: 'Asset bought', ar: 'شراء أصل' }, depreciation: { en: 'Depreciation', ar: 'الإهلاك' }, asset_disposal: { en: 'Asset sold', ar: 'بيع أصل' }, invoice: { en: 'Invoice', ar: 'فاتورة' }, invoice_payment: { en: 'Receipt', ar: 'إيصال' }, credit_note: { en: 'Credit note', ar: 'إشعار دائن' } };
const today = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;
const REVIEW = { en: 'Reports are built from the entries in this ledger. Have your accountant review the treatment (VAT, when sales count, cost of sales) before you rely on them for a VAT return or accounts.', ar: 'تُبنى التقارير من القيود في هذا الدفتر. اطلب من محاسبك مراجعة المعالجة (الضريبة، وقت احتساب المبيعات، تكلفة المبيعات) قبل الاعتماد عليها في إقرار الضريبة أو الحسابات.' };

export function Journal() {
  const { L, locale } = useI18n(); const title = L({ en: 'Journal', ar: 'دفتر اليومية' }); const me = useLoad(() => accounting.me(), []); const list = useLoad(() => accounting.entries(), []); const [open, setOpen] = useState<JournalEntry | 'new' | null>(null); const [src, setSrc] = useState('');
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const rows = (list.data ?? []).filter((e) => !src || e.source === src);
  return (
    <Page title={title} actions={me.data?.canPost ? <Button label={L({ en: 'New journal entry', ar: 'قيد يومية جديد' })} onPress={() => setOpen('new')} testID="new-entry" /> : undefined}>
      <Banner tone="info" body={L({ en: 'Sales, refunds, goods received and supplier payments appear here by themselves. Entries are never edited or deleted: a mistake is fixed with a reversing entry.', ar: 'تظهر المبيعات والمستردات واستلام البضاعة ودفعات الموردين هنا تلقائيًا. لا تُعدَّل القيود ولا تُحذف: يُصحَّح الخطأ بقيد عكسي.' })} />
      <Card><View style={{ maxWidth: 320 }}><Select label={L({ en: 'Show', ar: 'عرض' })} value={src} onChange={setSrc} placeholder={L({ en: 'Everything', ar: 'الكل' })} options={Object.entries(SRC).map(([v, l]) => ({ value: v, label: L(l) }))} /></View></Card>
      <DataTable caption={title} rows={rows} rowKey={(e) => e.id} loading={list.loading} onRowPress={setOpen} rowLabel={(e) => `${L({ en: 'Open entry', ar: 'فتح القيد' })} ${e.number}`} empty={<EmptyState title={L({ en: 'No entries yet', ar: 'لا توجد قيود بعد' })} />}
        columns={[{ key: 'n', label: '#', primary: true, render: (e) => <Text weight="600" style={{ writingDirection: 'ltr' }}>{e.number}</Text>, sort: (e) => e.number }, { key: 'd', label: L({ en: 'Date', ar: 'التاريخ' }), render: (e) => <Text style={{ writingDirection: 'ltr' }}>{e.entry_date}</Text>, sort: (e) => e.entry_date },
          { key: 'm', label: L({ en: 'Memo', ar: 'البيان' }), render: (e) => <Text>{e.memo}</Text> }, { key: 's', label: L({ en: 'From', ar: 'المصدر' }), hideOnPhone: true, render: (e) => <Badge label={L(SRC[e.source] ?? SRC.manual!)} tone={e.source === 'manual' ? 'neutral' : 'info'} /> }]} />
      {open === 'new' ? <NewEntry onClose={() => setOpen(null)} onSaved={() => { setOpen(null); list.reload(); }} /> : open ? <EntryDialog entry={open} canPost={!!me.data?.canPost} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); list.reload(); }} locale={locale} /> : null}
    </Page>
  );
}
function EntryDialog({ entry, canPost, onClose, onChanged, locale }: { entry: JournalEntry; canPost: boolean; onClose: () => void; onChanged: () => void; locale: 'en' | 'ar' }) {
  const { L } = useI18n(); const errText = useErrorText(); const lines = useLoad(() => accounting.entryLines(entry.id), [entry.id]); const accts = useLoad(() => accounting.accounts(), []); const [err, setErr] = useState<string | null>(null);
  const nm = (id: string) => { const a = accts.data?.find((x) => x.id === id); return a ? `${a.code} · ${locale === 'ar' && a.name_ar ? a.name_ar : a.name_en}` : '–'; };
  const rev = async () => { setErr(null); try { await accounting.reverse(entry.id); onChanged(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={`${entry.number} · ${entry.entry_date}`} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{canPost && entry.source !== 'reversal' ? <Button variant="secondary" label={L({ en: 'Reverse this entry', ar: 'عكس هذا القيد' })} onPress={() => void rev()} testID="reverse-entry" /> : null}</>}>
      <Stack gap={2}>{err ? <Banner tone="danger" body={err} /> : null}<Text>{entry.memo}</Text>{entry.reverses ? <Badge tone="warning" label={L({ en: 'Reverses another entry', ar: 'يعكس قيدًا آخر' })} /> : null}
        {(lines.data ?? []).map((l) => <HRow key={l.id} justify="space-between" gap={3}><Text style={{ flexShrink: 1 }}>{nm(l.account_id)}</Text><HRow gap={4}><View style={{ minWidth: 90 }}>{l.debit_fils ? <Amount fils={l.debit_fils} /> : null}</View><View style={{ minWidth: 90 }}>{l.credit_fils ? <Amount fils={l.credit_fils} /> : null}</View></HRow></HRow>)}
        <Text variant="caption" tone="text-muted">{L({ en: 'Left amount: debit. Right amount: credit.', ar: 'المبلغ الأيسر: مدين. المبلغ الأيمن: دائن.' })}</Text></Stack>
    </Dialog>
  );
}
function NewEntry({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { L, money } = useI18n(); const errText = useErrorText(); const accts = useLoad(() => accounting.accounts(), []); const [date, setDate] = useState(today()); const [memo, setMemo] = useState(''); const [lines, setLines] = useState([{ account: '', debit: '', credit: '' }, { account: '', debit: '', credit: '' }]); const [err, setErr] = useState<string | null>(null);
  const d = lines.reduce((s, l) => s + (parseAmount(l.debit) ?? 0), 0), c = lines.reduce((s, l) => s + (parseAmount(l.credit) ?? 0), 0); const ok = d > 0 && d === c && lines.every((l) => l.account) && lines.every((l) => !(parseAmount(l.debit) && parseAmount(l.credit)));
  const save = async () => { setErr(null); try { await accounting.postJournal(date, memo, lines.map((l) => ({ account_id: l.account, debit_fils: parseAmount(l.debit) ?? 0, credit_fils: parseAmount(l.credit) ?? 0 }))); onSaved(); } catch (e) { setErr(errText(e)); } };
  const set = (i: number, p: Partial<(typeof lines)[number]>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  return (
    <Dialog title={L({ en: 'New journal entry', ar: 'قيد يومية جديد' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Post entry', ar: 'ترحيل القيد' })} onPress={() => void save()} disabled={!ok} testID="post-entry" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <HRow gap={3} wrap><View style={{ minWidth: 160 }}><TextField label={L({ en: 'Date', ar: 'التاريخ' })} value={date} onChangeText={setDate} ltr hint="YYYY-MM-DD" /></View><View style={{ flex: 1, minWidth: 220 }}><TextField label={L({ en: 'Memo', ar: 'البيان' })} value={memo} onChangeText={setMemo} /></View></HRow>
        {lines.map((l, i) => (<HRow key={i} gap={2} wrap align="flex-end"><View style={{ flexBasis: 240, flexGrow: 3 }}><Select label={`${L({ en: 'Account', ar: 'الحساب' })} ${i + 1}`} value={l.account} onChange={(v) => set(i, { account: v })} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={(accts.data ?? []).filter((a) => a.active).map((a) => ({ value: a.id, label: `${a.code} · ${a.name_en}` }))} /></View>
          <View style={{ flexBasis: 120 }}><TextField label={`${L({ en: 'Debit (AED)', ar: 'مدين (درهم)' })} ${i + 1}`} value={l.debit} onChangeText={(v) => set(i, { debit: v })} ltr inputMode="decimal" /></View><View style={{ flexBasis: 120 }}><TextField label={`${L({ en: 'Credit (AED)', ar: 'دائن (درهم)' })} ${i + 1}`} value={l.credit} onChangeText={(v) => set(i, { credit: v })} ltr inputMode="decimal" /></View>
          {lines.length > 2 ? <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove line', ar: 'حذف السطر' })} ${i + 1}`} onPress={() => setLines(lines.filter((_, k) => k !== i))} /> : null}</HRow>))}
        <HRow><Button size="sm" variant="secondary" label={L({ en: 'Add a line', ar: 'إضافة سطر' })} onPress={() => setLines([...lines, { account: '', debit: '', credit: '' }])} /></HRow>
        <Text tone={d === c && d > 0 ? 'success' : 'danger'}>{L({ en: 'Debits', ar: 'المدين' })} {money(d)} · {L({ en: 'Credits', ar: 'الدائن' })} {money(c)} {d === c && d > 0 ? '' : `· ${L({ en: 'difference', ar: 'الفرق' })} ${money(Math.abs(d - c))}`}</Text></Stack>
    </Dialog>
  );
}

export function Chart() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const title = L({ en: 'Chart of accounts', ar: 'دليل الحسابات' }); const me = useLoad(() => accounting.me(), []); const list = useLoad(() => accounting.accounts(), []); const lock = useLoad(() => accounting.lockedUntil().catch(() => null), []); const [edit, setEdit] = useState<LedgerAccount | 'new' | null>(null); const [lockTo, setLockTo] = useState(''); const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const doLock = async (d: string | null) => { setMsg(null); try { await accounting.lock(d); lock.reload(); setMsg({ tone: 'success', text: d ? L({ en: 'Period locked.', ar: 'تم إقفال الفترة.' }) : L({ en: 'Lock removed.', ar: 'تمت إزالة الإقفال.' }) }); } catch (e) { setMsg({ tone: 'danger', text: errText(e) }); } };
  return (
    <Page title={title} actions={me.data?.canAdmin ? <Button label={L({ en: 'Add an account', ar: 'إضافة حساب' })} onPress={() => setEdit('new')} testID="new-account" /> : undefined}>
      {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
      <Card style={{ gap: 8 }}><Text variant="h3">{L({ en: 'Closed period', ar: 'الفترة المقفلة' })}</Text><Text tone="text-muted">{lock.data ? `${L({ en: 'Nothing can be posted on or before', ar: 'لا يمكن الترحيل في أو قبل' })} ${lock.data}.` : L({ en: 'No period is locked.', ar: 'لا توجد فترة مقفلة.' })}</Text>
        {me.data?.canAdmin ? <HRow gap={2} wrap align="flex-end"><View style={{ minWidth: 180 }}><TextField label={L({ en: 'Lock up to (date)', ar: 'إقفال حتى (تاريخ)' })} value={lockTo} onChangeText={setLockTo} ltr hint="YYYY-MM-DD" testID="lock-date" /></View><Button variant="secondary" label={L({ en: 'Lock', ar: 'إقفال' })} onPress={() => void doLock(lockTo)} disabled={!/^\d{4}-\d{2}-\d{2}$/.test(lockTo)} testID="lock-go" />{lock.data ? <Button variant="ghost" label={L({ en: 'Remove lock', ar: 'إزالة الإقفال' })} onPress={() => void doLock(null)} /> : null}</HRow> : null}</Card>
      <DataTable caption={title} rows={list.data ?? []} rowKey={(a) => a.id} loading={list.loading} onRowPress={me.data?.canAdmin ? setEdit : undefined} rowLabel={(a) => `${L({ en: 'Edit account', ar: 'تعديل الحساب' })} ${a.code}`}
        columns={[{ key: 'c', label: L({ en: 'Code', ar: 'الرمز' }), primary: true, render: (a) => <Text weight="600" style={{ writingDirection: 'ltr' }}>{a.code}</Text>, sort: (a) => a.code }, { key: 'n', label: L({ en: 'Name', ar: 'الاسم' }), render: (a) => <Text>{locale === 'ar' && a.name_ar ? a.name_ar : a.name_en}</Text> }, { key: 't', label: L({ en: 'Type', ar: 'النوع' }), render: (a) => <Badge label={L(TYPE[a.type])} /> },
          { key: 's', label: '', hideOnPhone: true, render: (a) => (a.system_key ? <Badge tone="info" label={L({ en: 'Used by automatic entries', ar: 'تستخدمه القيود التلقائية' })} /> : a.active ? null : <Badge label={L({ en: 'Inactive', ar: 'غير نشط' })} />) }]} />
      {edit ? <AccountDialog account={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} /> : null}
    </Page>
  );
}
function AccountDialog({ account, onClose, onSaved }: { account: LedgerAccount | null; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const sys = !!account?.system_key; const [v, setV] = useState({ code: account?.code ?? '', en: account?.name_en ?? '', ar: account?.name_ar ?? '', type: (account?.type ?? 'expense') as AccountType, active: account?.active ?? true }); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await accounting.saveAccount(account?.id ?? null, { code: v.code, name_en: v.en, name_ar: v.ar, type: v.type, active: v.active }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={account ? `${account.code} · ${account.name_en}` : L({ en: 'New account', ar: 'حساب جديد' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void save()} disabled={!v.code || !v.en.trim()} testID="save-account" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}{sys ? <Banner tone="info" body={L({ en: 'Automatic entries post to this account, so only its name can change.', ar: 'تُرحَّل القيود التلقائية إلى هذا الحساب، لذا يمكن تغيير اسمه فقط.' })} /> : null}
        <TextField label={L({ en: 'Code (3 to 8 digits)', ar: 'الرمز (3 إلى 8 أرقام)' })} value={v.code} onChangeText={(x) => setV({ ...v, code: x })} ltr readOnly={sys} /><TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={v.en} onChangeText={(x) => setV({ ...v, en: x })} /><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={v.ar} onChangeText={(x) => setV({ ...v, ar: x })} />
        <Select label={L({ en: 'Type', ar: 'النوع' })} value={v.type} disabled={sys} onChange={(x) => setV({ ...v, type: x as AccountType })} options={(Object.keys(TYPE) as AccountType[]).map((t) => ({ value: t, label: L(TYPE[t]) }))} /><Checkbox label={L({ en: 'Active', ar: 'نشط' })} checked={v.active} onChange={(x) => setV({ ...v, active: x })} /></Stack>
    </Dialog>
  );
}

type RTab = 'trial' | 'pl' | 'bs' | 'vat' | 'gl';
export function Reports() {
  const { L, locale } = useI18n(); const title = L({ en: 'Accounting reports', ar: 'التقارير المحاسبية' }); const me = useLoad(() => accounting.me(), []); const [tab, setTab] = useState<RTab>('pl'); const [from, setFrom] = useState(monthStart()); const [to, setTo] = useState(today()); const [acct, setAcct] = useState('');
  const accts = useLoad(() => accounting.accounts(), []); const nm = (r: { code: string; name_en: string; name_ar: string }) => `${r.code} · ${locale === 'ar' && r.name_ar ? r.name_ar : r.name_en}`;
  const data = useLoad(async () => {
    if (!me.data?.canRead) return null;
    if (tab === 'trial') return { tab, v: await accounting.trialBalance(to) } as const; if (tab === 'pl') return { tab, v: await accounting.profitAndLoss(from, to) } as const; if (tab === 'bs') return { tab, v: await accounting.balanceSheet(to) } as const; if (tab === 'vat') return { tab, v: await accounting.vatSummary(from, to) } as const;
    return acct ? ({ tab, v: await accounting.ledger(acct, from, to) } as const) : null;
  }, [tab, from, to, acct, me.data?.canRead]);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const d = data.data; const rowsOf = (s: { code: string; name_en: string; name_ar: string; amount_fils: number }[]) => s.map((x) => <HRow key={x.code} justify="space-between" gap={3}><Text>{nm(x)}</Text><Amount fils={x.amount_fils} /></HRow>);
  const csv = () => { if (!d) return; const rows: unknown[][] = []; if (d.tab === 'trial') { rows.push(['code', 'name', 'type', 'debit', 'credit']); for (const r of d.v) rows.push([r.code, r.name_en, r.type, r.debit_fils / 100, r.credit_fils / 100]); } else if (d.tab === 'pl') { rows.push(['section', 'code', 'name', 'amount']); for (const r of d.v.income) rows.push(['income', r.code, r.name_en, r.amount_fils / 100]); for (const r of d.v.expenses) rows.push(['expense', r.code, r.name_en, r.amount_fils / 100]); rows.push(['profit', '', '', d.v.profit_fils / 100]); }
    else if (d.tab === 'bs') { rows.push(['section', 'code', 'name', 'amount']); for (const [s, a] of [['asset', d.v.assets], ['liability', d.v.liabilities], ['equity', d.v.equity]] as const) for (const r of a) rows.push([s, r.code, r.name_en, r.amount_fils / 100]); rows.push(['earnings', '', '', d.v.earnings_fils / 100]); } else if (d.tab === 'vat') { rows.push(['item', 'amount']); rows.push(['sales (net of returns)', d.v.sales_fils / 100], ['output VAT', d.v.output_vat_fils / 100], ['purchases', d.v.purchases_fils / 100], ['input VAT', d.v.input_vat_fils / 100], ['net VAT payable', d.v.net_vat_fils / 100]); }
    else { rows.push(['date', 'entry', 'memo', 'debit', 'credit']); for (const r of d.v.lines) rows.push([r.date, r.number, r.memo, r.debit_fils / 100, r.credit_fils / 100]); } download(`${tab}-${to}.csv`, toCsv(rows)); };
  let run = d?.tab === 'gl' ? d.v.opening_fils : 0;
  return (
    <Page title={title} actions={d ? <Button variant="secondary" label={L({ en: 'Export CSV', ar: 'تصدير CSV' })} onPress={csv} testID="report-csv" /> : undefined}>
      <Banner tone="warning" body={L(REVIEW)} />
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'pl', label: L({ en: 'Profit and loss', ar: 'الأرباح والخسائر' }) }, { value: 'bs', label: L({ en: 'Balance sheet', ar: 'الميزانية' }) }, { value: 'trial', label: L({ en: 'Trial balance', ar: 'ميزان المراجعة' }) }, { value: 'vat', label: L({ en: 'VAT', ar: 'ضريبة القيمة المضافة' }) }, { value: 'gl', label: L({ en: 'Ledger', ar: 'دفتر الأستاذ' }) }]} />
      <Card><HRow gap={3} wrap align="flex-end">{tab === 'pl' || tab === 'vat' || tab === 'gl' ? <View style={{ minWidth: 160 }}><TextField label={L({ en: 'From', ar: 'من' })} value={from} onChangeText={setFrom} ltr testID="rep-from" /></View> : null}<View style={{ minWidth: 160 }}><TextField label={tab === 'trial' || tab === 'bs' ? L({ en: 'As of', ar: 'حتى تاريخ' }) : L({ en: 'To', ar: 'إلى' })} value={to} onChangeText={setTo} ltr testID="rep-to" /></View>
        {tab === 'gl' ? <View style={{ minWidth: 260, flex: 1 }}><Select label={L({ en: 'Account', ar: 'الحساب' })} value={acct} onChange={setAcct} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={(accts.data ?? []).map((a) => ({ value: a.id, label: `${a.code} · ${a.name_en}` }))} /></View> : null}</HRow></Card>
      {data.error ? <Banner tone="danger" body={L({ en: 'Check the dates.', ar: 'تحقق من التواريخ.' })} /> : null}
      {d?.tab === 'pl' ? <Card style={{ gap: 4 }}><Text variant="h3">{L({ en: 'Income', ar: 'الإيرادات' })}</Text>{rowsOf(d.v.income)}<HRow justify="space-between"><Text weight="600">{L({ en: 'Total income', ar: 'إجمالي الإيرادات' })}</Text><Amount fils={d.v.income_fils} /></HRow><Text variant="h3">{L({ en: 'Expenses', ar: 'المصروفات' })}</Text>{rowsOf(d.v.expenses)}<HRow justify="space-between"><Text weight="600">{L({ en: 'Total expenses', ar: 'إجمالي المصروفات' })}</Text><Amount fils={d.v.expenses_fils} /></HRow><HRow justify="space-between"><Text variant="h3">{L({ en: 'Profit', ar: 'الربح' })}</Text><Amount fils={d.v.profit_fils} variant="h3" /></HRow></Card> : null}
      {d?.tab === 'bs' ? <Card style={{ gap: 4 }}><Text variant="h3">{L({ en: 'Assets', ar: 'الأصول' })}</Text>{rowsOf(d.v.assets)}<HRow justify="space-between"><Text weight="600">{L({ en: 'Total assets', ar: 'إجمالي الأصول' })}</Text><Amount fils={d.v.assets_fils} /></HRow><Text variant="h3">{L({ en: 'Liabilities', ar: 'الالتزامات' })}</Text>{rowsOf(d.v.liabilities)}<Text variant="h3">{L({ en: 'Equity', ar: 'حقوق الملكية' })}</Text>{rowsOf(d.v.equity)}<HRow justify="space-between"><Text>{L({ en: 'Earnings so far', ar: 'الأرباح حتى الآن' })}</Text><Amount fils={d.v.earnings_fils} /></HRow><HRow justify="space-between"><Text weight="600">{L({ en: 'Liabilities and equity', ar: 'الالتزامات وحقوق الملكية' })}</Text><Amount fils={d.v.liabilities_fils + d.v.equity_fils + d.v.earnings_fils} /></HRow>{d.v.balanced ? <Badge tone="success" label={L({ en: 'Balanced', ar: 'متوازنة' })} /> : <Badge tone="danger" label={L({ en: 'Does not balance', ar: 'غير متوازنة' })} />}</Card> : null}
      {d?.tab === 'trial' ? <DataTable caption={L({ en: 'Trial balance', ar: 'ميزان المراجعة' })} rows={d.v} rowKey={(r) => r.id} columns={[{ key: 'a', label: L({ en: 'Account', ar: 'الحساب' }), primary: true, render: (r) => <Text>{nm(r)}</Text> }, { key: 'd', label: L({ en: 'Debit', ar: 'مدين' }), align: 'end', render: (r) => (r.debit_fils ? <Amount fils={r.debit_fils} /> : null) }, { key: 'c', label: L({ en: 'Credit', ar: 'دائن' }), align: 'end', render: (r) => (r.credit_fils ? <Amount fils={r.credit_fils} /> : null) }]} /> : null}
      {d?.tab === 'vat' ? <Card style={{ gap: 6 }}><HRow justify="space-between"><Text>{L({ en: 'Sales, net of returns (before VAT)', ar: 'المبيعات بعد المرتجعات (قبل الضريبة)' })}</Text><Amount fils={d.v.sales_fils} /></HRow><HRow justify="space-between"><Text>{L({ en: 'Output VAT', ar: 'ضريبة المخرجات' })}</Text><Amount fils={d.v.output_vat_fils} /></HRow><HRow justify="space-between"><Text>{L({ en: 'Purchases received (before VAT)', ar: 'المشتريات المستلمة (قبل الضريبة)' })}</Text><Amount fils={d.v.purchases_fils} /></HRow><HRow justify="space-between"><Text>{L({ en: 'Input VAT', ar: 'ضريبة المدخلات' })}</Text><Amount fils={d.v.input_vat_fils} /></HRow>
        <HRow justify="space-between"><Text variant="h3">{d.v.net_vat_fils >= 0 ? L({ en: 'VAT payable', ar: 'الضريبة المستحقة' }) : L({ en: 'VAT refundable', ar: 'الضريبة المستردة' })}</Text><Amount fils={Math.abs(d.v.net_vat_fils)} variant="h3" /></HRow></Card> : null}
      {d?.tab === 'gl' ? <Card style={{ gap: 4 }}><Text variant="h3">{nm(d.v.account)}</Text><HRow justify="space-between"><Text tone="text-muted">{L({ en: 'Opening balance', ar: 'الرصيد الافتتاحي' })}</Text><Amount fils={d.v.opening_fils} /></HRow>{d.v.lines.map((l, i) => { run += l.debit_fils - l.credit_fils; return <HRow key={`${l.entry_id}${i}`} justify="space-between" gap={3} wrap><Text style={{ flexShrink: 1 }}>{l.date} · {l.number} · {l.memo}</Text><HRow gap={3}>{l.debit_fils ? <Amount fils={l.debit_fils} /> : <Text tone="text-muted">–</Text>}{l.credit_fils ? <Amount fils={-l.credit_fils} /> : <Text tone="text-muted">–</Text>}<Amount fils={run} /></HRow></HRow>; })}<Text variant="caption" tone="text-muted">{L({ en: 'Columns: debit, credit (negative), running balance.', ar: 'الأعمدة: مدين، دائن (بالسالب)، الرصيد الجاري.' })}</Text></Card> : null}
      {tab === 'gl' && !acct ? <Text tone="text-muted">{L({ en: 'Choose an account to see its entries.', ar: 'اختر حسابًا لعرض قيوده.' })}</Text> : null}
    </Page>
  );
}
