import { createElement, useState } from 'react';
import { Platform, View } from 'react-native';
import { errorFile, IMPORT_FIELDS, type ImportReport } from '@/core/csv';
import { api, OBJECTS, type ObjectName } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Card, DataTable, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { download, Page, useErrorText } from '../common';
import { useSession } from '../session';
import { OBJ } from './config';

const PROB: Record<string, { en: string; ar: string }> = {
  REQUIRED: { en: 'Required value missing', ar: 'قيمة مطلوبة مفقودة' }, BAD_EMAIL: { en: 'Not a valid email', ar: 'بريد غير صحيح' }, BAD_NUMBER: { en: 'Not a valid number', ar: 'رقم غير صحيح' }, BAD_DATE: { en: 'Not a valid date', ar: 'تاريخ غير صحيح' },
  BAD_PHONE: { en: 'Not a valid phone number', ar: 'رقم هاتف غير صحيح' }, TOO_LONG: { en: 'Too long', ar: 'طويل جدًا' }, DUPLICATE_IN_FILE: { en: 'Same email appears earlier in the file', ar: 'البريد نفسه ظهر سابقًا في الملف' }, DUPLICATE_EXISTING: { en: 'Already in the system', ar: 'موجود في النظام' },
};
type Imp = 'lead' | 'contact' | 'account';

export function ImportScreen() {
  const { L, locale } = useI18n(); const { session } = useSession(); const errText = useErrorText();
  const [object, setObject] = useState<Imp>('lead'); const [csv, setCsv] = useState(''); const [step, setStep] = useState<{ header: string[]; mapping: (string | null)[]; report: ImportReport } | null>(null);
  const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const fields = IMPORT_FIELDS[object] ?? [];
  const check = async (mapping?: (string | null)[]) => { setBusy(true); setErr(null); setDone(null); try { setStep(await api.importValidate(object, csv, mapping)); } catch (e) { setStep(null); setErr(errText(e)); } finally { setBusy(false); } };
  const commit = async () => { if (!step) return; setBusy(true); try { const r = await api.importCommit(object, csv, step.mapping); setDone(L({ en: `Imported ${r.created} records. ${r.skipped} skipped.`, ar: `تم استيراد ${r.created} سجلًا. تم تخطي ${r.skipped}.` })); setStep(null); setCsv(''); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const onFile = (e: { target: { files?: FileList | null } }) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => { setCsv(t); setStep(null); setDone(null); }); };
  const can = !!session?.can[object]?.create;
  return (
    <Page title={L({ en: 'Import and export', ar: 'الاستيراد والتصدير' })}>
      <Card style={{ gap: 12 }}>
        <Text variant="h3" level={2}>{L({ en: 'Import from a CSV file', ar: 'الاستيراد من ملف CSV' })}</Text>
        <Text tone="text-muted">{L({ en: 'Step 1: choose what you are importing and add the file. Step 2: check the column mapping and the dry run. Step 3: import the valid rows. Nothing is written until step 3.', ar: 'الخطوة 1: اختر ما تستورده وأضف الملف. الخطوة 2: راجع ربط الأعمدة والتجربة. الخطوة 3: استورد الصفوف الصحيحة. لا يُكتب شيء قبل الخطوة 3.' })}</Text>
        {!can ? <Banner tone="warning" body={L({ en: 'Your role cannot create these records, so it cannot import them.', ar: 'دورك لا يستطيع إنشاء هذه السجلات فلا يمكنه استيرادها.' })} /> : null}
        <HRow gap={3} wrap align="flex-end"><View style={{ flexBasis: 220 }}><Select label={L({ en: 'Import', ar: 'استيراد' })} value={object} onChange={(v) => { setObject(v as Imp); setStep(null); setDone(null); }} options={(['lead', 'contact', 'account'] as Imp[]).map((o) => ({ value: o, label: L(OBJ[o].plural) }))} /></View>
          {Platform.OS === 'web' ? <View style={{ gap: 4 }}><Text variant="label">{L({ en: 'CSV file', ar: 'ملف CSV' })}</Text>{createElement('input', { type: 'file', accept: '.csv,text/csv', onChange: onFile, 'aria-label': L({ en: 'CSV file', ar: 'ملف CSV' }), 'data-testid': 'csv-file' })}</View> : null}</HRow>
        <TextField label={L({ en: 'Or paste the file contents', ar: 'أو الصق محتوى الملف' })} value={csv} onChangeText={(v) => { setCsv(v); setStep(null); }} multiline testID="csv-text" hint={L({ en: `Columns we understand: ${fields.map((f) => f.label.en).join(', ')}`, ar: `الأعمدة المفهومة: ${fields.map((f) => f.label.ar).join('، ')}` })} />
        <Button label={L({ en: 'Check the file', ar: 'فحص الملف' })} onPress={() => void check()} disabled={!csv.trim() || !can} loading={busy} testID="check-file" />
      </Card>
      {err ? <Banner tone="danger" body={err} /> : null}{done ? <Banner tone="success" body={done} /> : null}
      {step ? (
        <Card style={{ gap: 12 }}>
          <Text variant="h3" level={2}>{L({ en: 'Column mapping', ar: 'ربط الأعمدة' })}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{step.header.map((h, i) => <View key={i} style={{ flexBasis: 220, flexGrow: 1 }}><Select label={`${L({ en: 'Column', ar: 'العمود' })}: ${h}`} value={step.mapping[i] ?? ''} placeholder={L({ en: '(do not import)', ar: '(لا تستورد)' })} onChange={(v) => void check(step.mapping.map((m, k) => (k === i ? v || null : m)))} options={fields.map((f) => ({ value: f.key, label: L(f.label) }))} /></View>)}</View>
          <Banner tone={step.report.errors.length ? 'warning' : 'success'} title={L({ en: 'Dry run', ar: 'تجربة' })} body={L({ en: `${step.report.valid.length} of ${step.report.total} rows are valid. ${step.report.errors.length} problem(s) found.`, ar: `${step.report.valid.length} من ${step.report.total} صفًا صحيح. تم العثور على ${step.report.errors.length} مشكلة.` })} />
          {step.report.errors.length ? <>
            <DataTable caption={L({ en: 'Problems found', ar: 'المشاكل' })} rows={step.report.errors.slice(0, 50).map((e, i) => ({ ...e, i }))} rowKey={(r) => String(r.i)} columns={[{ key: 'line', label: L({ en: 'Line', ar: 'السطر' }), render: (r) => <Text>{String(r.line)}</Text> }, { key: 'field', label: L({ en: 'Field', ar: 'الحقل' }), render: (r) => <Text>{r.field}</Text> }, { key: 'code', label: L({ en: 'Problem', ar: 'المشكلة' }), render: (r) => <Text>{L(PROB[r.code] ?? { en: r.code, ar: r.code })}</Text> }]} />
            <Button size="sm" variant="secondary" label={L({ en: 'Download the error file', ar: 'تنزيل ملف الأخطاء' })} onPress={() => download('import-errors.csv', errorFile(step.report))} />
          </> : null}
          <Button label={L({ en: `Import ${step.report.valid.length} valid rows`, ar: `استيراد ${step.report.valid.length} صفوف صحيحة` })} onPress={commit} disabled={!step.report.valid.length} loading={busy} testID="import-go" />
        </Card>
      ) : null}
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Export', ar: 'التصدير' })}</Text>
        <Text tone="text-muted">{L({ en: 'Exports contain only what you are allowed to see. Cells that start with = + - @ are made safe for spreadsheets. Every export is recorded in the audit log.', ar: 'يحتوي التصدير فقط على ما يُسمح لك برؤيته. الخلايا التي تبدأ بـ = + - @ تُجعل آمنة للجداول. يُسجَّل كل تصدير في سجل التدقيق.' })}</Text>
        <HRow gap={2} wrap>{OBJECTS.filter((o) => session?.can[o]?.read).map((o: ObjectName) => <Button key={o} size="sm" variant="secondary" label={`${L(OBJ[o].plural)}`} accessibilityLabel={`${L({ en: 'Export', ar: 'تصدير' })} ${L(OBJ[o].plural)}`} onPress={async () => { try { download(`${o}s.csv`, await api.exportCsv(o)); } catch (e) { setErr(errText(e)); } }} />)}</HRow></Card>
      <Text variant="caption" tone="text-muted">{locale === 'ar' ? 'الملفات التي تحتوي على أعمدة عربية مدعومة (UTF-8).' : 'Arabic columns and values are supported (UTF-8).'}</Text>
    </Page>
  );
}
