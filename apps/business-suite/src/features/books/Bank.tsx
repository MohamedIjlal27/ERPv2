import { createElement, useState } from 'react';
import { Platform, View } from 'react-native';
import { parseBankCsv } from '@/core/bank';
import { accounting, bank, type BankLine } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const today = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
const ST: Record<BankLine['status'], { l: Pair; tone: 'warning' | 'success' | 'neutral' }> = { unmatched: { l: { en: 'To match', ar: 'للمطابقة' }, tone: 'warning' }, matched: { l: { en: 'Matched', ar: 'مطابق' }, tone: 'success' }, ignored: { l: { en: 'Ignored', ar: 'متجاهَل' }, tone: 'neutral' } };

export function Bank() {
  const { L } = useI18n(); const errText = useErrorText(); const title = L({ en: 'Bank reconciliation', ar: 'مطابقة البنك' }); const me = useLoad(() => bank.me(), []); const lines = useLoad(() => bank.lines(), []); const sum = useLoad(() => bank.summary(today()), []);
  const [csv, setCsv] = useState(''); const [open, setOpen] = useState<BankLine | null>(null); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const reload = () => { lines.reload(); sum.reload(); }; const canPost = !!me.data?.canPost;
  const run = async (f: () => Promise<string>) => { setBusy(true); setErr(null); setMsg(null); try { setMsg(await f()); reload(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const importCsv = () => run(async () => { const p = parseBankCsv(csv); if (!p.rows.length) throw new Error('INVALID_INPUT'); const r = await bank.import(p.rows); setCsv(''); return L({ en: `Added ${r.added} lines, skipped ${r.skipped} already there${p.errors.length ? `, ${p.errors.length} rows could not be read (line ${p.errors.map((e) => e.line).join(', ')})` : ''}.`, ar: `أُضيف ${r.added} سطرًا وتم تخطي ${r.skipped} موجود مسبقًا${p.errors.length ? `، وتعذرت قراءة ${p.errors.length} صفوف (السطر ${p.errors.map((e) => e.line).join('، ')})` : ''}.` }); });
  const onFile = (e: { target: { files?: FileList | null } }) => { const f = e.target.files?.[0]; if (f) void f.text().then(setCsv); };
  const s = sum.data;
  return (
    <Page title={title} actions={canPost ? <Button variant="secondary" label={L({ en: 'Match automatically', ar: 'مطابقة تلقائية' })} loading={busy} onPress={() => void run(async () => { const n = await bank.autoMatch(); return L({ en: `${n} lines matched.`, ar: `تمت مطابقة ${n} سطرًا.` }); })} testID="auto-match" /> : undefined}>
      <Banner tone="info" body={L({ en: 'Add the lines of your bank statement (a CSV with date, description and amount) and match each one to the entry in the ledger. A line with no entry, such as a bank charge, can be booked from here.', ar: 'أضف سطور كشف حسابك البنكي (ملف CSV فيه التاريخ والبيان والمبلغ) وطابق كل سطر مع قيده في دفتر الأستاذ. السطر الذي لا قيد له، مثل رسوم البنك، يمكن قيده من هنا.' })} />
      {msg ? <Banner tone="success" body={msg} /> : null}{err ? <Banner tone="danger" body={err} /> : null}
      {s ? <Card style={{ gap: 6 }}><HRow justify="space-between"><Text>{L({ en: 'Bank balance in the ledger', ar: 'رصيد البنك في الدفتر' })}</Text><Amount fils={s.ledger_balance_fils} /></HRow><HRow justify="space-between"><Text>{L({ en: 'Statement lines added (not ignored)', ar: 'سطور الكشف المضافة (غير المتجاهَلة)' })}</Text><Amount fils={s.statement_total_fils} /></HRow>
        <HRow justify="space-between"><Text>{L({ en: 'Statement lines still to match', ar: 'سطور الكشف المتبقية للمطابقة' })}</Text><Text weight="600">{s.unmatched_statement_count}</Text></HRow><HRow justify="space-between"><Text>{L({ en: 'Ledger lines with no statement line', ar: 'سطور الدفتر دون سطر في الكشف' })}</Text><Text weight="600">{s.unmatched_ledger_count}</Text></HRow>
        <Badge tone={s.reconciled ? 'success' : 'warning'} label={s.reconciled ? L({ en: 'Reconciled', ar: 'مطابق بالكامل' }) : L({ en: 'Not reconciled', ar: 'غير مطابق' })} /></Card> : null}
      {canPost ? <Card style={{ gap: 8 }}><Text variant="h3">{L({ en: 'Add statement lines', ar: 'إضافة سطور الكشف' })}</Text>
        {Platform.OS === 'web' ? <View style={{ gap: 4 }}><Text variant="label">{L({ en: 'CSV file', ar: 'ملف CSV' })}</Text>{createElement('input', { type: 'file', accept: '.csv,text/csv', onChange: onFile, 'aria-label': L({ en: 'CSV file', ar: 'ملف CSV' }), 'data-testid': 'bank-file' })}</View> : null}
        <TextField label={L({ en: 'Or paste the file contents', ar: 'أو الصق محتوى الملف' })} value={csv} onChangeText={setCsv} multiline testID="bank-csv" hint="Date, Description, Amount" /><HRow><Button label={L({ en: 'Add the lines', ar: 'إضافة السطور' })} disabled={!csv.trim()} loading={busy} onPress={() => void importCsv()} testID="bank-import" /></HRow></Card> : null}
      <DataTable caption={title} rows={lines.data ?? []} rowKey={(l) => l.id} loading={lines.loading} onRowPress={setOpen} rowLabel={(l) => `${L({ en: 'Open statement line', ar: 'فتح سطر الكشف' })} ${l.line_date} ${l.description}`} empty={<EmptyState title={L({ en: 'No statement lines yet', ar: 'لا توجد سطور كشف بعد' })} />}
        columns={[{ key: 'd', label: L({ en: 'Date', ar: 'التاريخ' }), primary: true, render: (l) => <Text style={{ writingDirection: 'ltr' }}>{l.line_date}</Text>, sort: (l) => l.line_date }, { key: 't', label: L({ en: 'Description', ar: 'البيان' }), render: (l) => <Text>{l.description || '–'}</Text> }, { key: 'a', label: L({ en: 'Amount', ar: 'المبلغ' }), align: 'end', render: (l) => <Amount fils={l.amount_fils} tone={l.amount_fils < 0 ? 'danger' : 'text'} /> }, { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (l) => <Badge tone={ST[l.status].tone} label={L(ST[l.status].l)} /> }]} />
      {open ? <LineDialog line={open} canPost={canPost} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} /> : null}
    </Page>
  );
}

function LineDialog({ line, canPost, onClose, onChanged }: { line: BankLine; canPost: boolean; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const cands = useLoad(() => (line.status === 'unmatched' ? bank.candidates(line.id) : Promise.resolve([])), [line.id]); const accts = useLoad(() => accounting.accounts().catch(() => []), []);
  const [acct, setAcct] = useState(''); const [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); onChanged(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={`${line.line_date} · ${line.description || L({ en: 'Statement line', ar: 'سطر كشف' })}`} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{canPost && line.status === 'unmatched' ? <Button variant="secondary" label={L({ en: 'Ignore', ar: 'تجاهل' })} onPress={() => void run(() => bank.ignore(line.id))} testID="ignore-line" /> : null}{canPost && line.status !== 'unmatched' ? <Button variant="secondary" label={L({ en: 'Undo', ar: 'تراجع' })} onPress={() => void run(() => bank.unmatch(line.id))} testID="unmatch-line" /> : null}</>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <HRow justify="space-between"><Text>{L({ en: 'Amount', ar: 'المبلغ' })}</Text><Amount fils={line.amount_fils} tone={line.amount_fils < 0 ? 'danger' : 'text'} /></HRow>
        {line.status === 'unmatched' ? <>
          <Text variant="h3">{L({ en: 'Ledger lines with this amount', ar: 'سطور الدفتر بهذا المبلغ' })}</Text>
          {(cands.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'None found.', ar: 'لا يوجد.' })}</Text> : (cands.data ?? []).map((c) => <HRow key={c.journal_line_id} justify="space-between" gap={2} wrap><Text style={{ flexShrink: 1 }}>{c.entry_date} · {c.number} · {c.memo}</Text>{canPost ? <Button size="sm" label={L({ en: 'Match', ar: 'مطابقة' })} accessibilityLabel={`${L({ en: 'Match with', ar: 'مطابقة مع' })} ${c.number}`} onPress={() => void run(() => bank.match(line.id, c.journal_line_id))} /> : null}</HRow>)}
          {canPost ? <Stack gap={2}><Text variant="h3">{L({ en: 'No entry yet? Book it', ar: 'لا قيد بعد؟ سجّله' })}</Text><Select label={L({ en: 'Other account', ar: 'الحساب المقابل' })} value={acct} onChange={setAcct} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={(accts.data ?? []).filter((a) => a.active && a.system_key !== 'bank').map((a) => ({ value: a.id, label: `${a.code} · ${a.name_en}` }))} />
            <HRow><Button label={L({ en: 'Book and match', ar: 'قيد ومطابقة' })} disabled={!acct} onPress={() => void run(() => bank.book(line.id, acct, line.description))} testID="book-line" /></HRow></Stack> : null}</> : <Badge tone={ST[line.status].tone} label={L(ST[line.status].l)} />}</Stack>
    </Dialog>
  );
}
