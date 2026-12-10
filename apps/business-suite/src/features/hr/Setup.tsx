import { useState } from 'react';
import { View } from 'react-native';
import { hijriLabel, type LeaveType } from '@/core/hr';
import { hr, type Department, type Holiday, type Opening, type Position } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { Ltr, useStaff } from './Hr1';

type Tab = 'departments' | 'positions' | 'holidays' | 'leave' | 'openings' | 'settings';
const DAYS = [{ v: 0, en: 'Sunday', ar: 'الأحد' }, { v: 1, en: 'Monday', ar: 'الاثنين' }, { v: 2, en: 'Tuesday', ar: 'الثلاثاء' }, { v: 3, en: 'Wednesday', ar: 'الأربعاء' }, { v: 4, en: 'Thursday', ar: 'الخميس' }, { v: 5, en: 'Friday', ar: 'الجمعة' }, { v: 6, en: 'Saturday', ar: 'السبت' }];

export function HrSetup() {
  const { L } = useI18n(); const staff = useStaff(); const [tab, setTab] = useState<Tab>('departments');
  const title = L({ en: 'HR setup', ar: 'إعداد الموارد البشرية' });
  if (staff.me && !staff.me.canEditEmployees) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'departments', label: L({ en: 'Departments', ar: 'الأقسام' }) }, { value: 'positions', label: L({ en: 'Positions', ar: 'المناصب' }) }, { value: 'holidays', label: L({ en: 'Public holidays', ar: 'العطل الرسمية' }) }, { value: 'leave', label: L({ en: 'Leave types', ar: 'أنواع الإجازات' }) }, { value: 'openings', label: L({ en: 'Job openings', ar: 'الوظائف' }) }, { value: 'settings', label: L({ en: 'Settings', ar: 'الإعدادات' }) }]} />
      {tab === 'departments' ? <Departments /> : tab === 'positions' ? <Positions /> : tab === 'holidays' ? <Holidays /> : tab === 'leave' ? <LeaveTypes /> : tab === 'openings' ? <Openings /> : <Settings />}
    </Page>
  );
}

function Editor({ title, onClose, onSave, onDelete, children, err, valid = true }: { title: string; onClose: () => void; onSave: () => void; onDelete?: () => void; children: React.ReactNode; err: string | null; valid?: boolean }) {
  const { L } = useI18n();
  return <Dialog title={title} size="sm" onClose={onClose} footer={<>{onDelete ? <Button variant="danger" label={L({ en: 'Delete', ar: 'حذف' })} onPress={onDelete} /> : null}<Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={onSave} disabled={!valid} testID="save-setup" /></>}>{err ? <Banner tone="danger" body={err} /> : null}{children}</Dialog>;
}
const num = (s: string): number | null => (s.trim() === '' ? null : Number(s));

function Departments() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const d = useLoad(() => hr.departments(), []); const [edit, setEdit] = useState<Department | 'new' | null>(null); const [v, setV] = useState({ en: '', ar: '', parent: '', target: '' }); const [err, setErr] = useState<string | null>(null);
  const open = (x: Department | 'new') => { setEdit(x); setErr(null); setV(x === 'new' ? { en: '', ar: '', parent: '', target: '' } : { en: x.name_en, ar: x.name_ar, parent: x.parent_id ?? '', target: x.headcount_target == null ? '' : String(x.headcount_target) }); };
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setEdit(null); d.reload(); } catch (e) { setErr(errText(e)); } };
  const rows = d.data ?? [];
  return <Stack gap={3}>
    <HRow justify="flex-end"><Button label={L({ en: 'Add a department', ar: 'إضافة قسم' })} onPress={() => open('new')} testID="add-department" /></HRow>
    <DataTable caption={L({ en: 'Departments', ar: 'الأقسام' })} rows={rows} rowKey={(x) => x.id} loading={d.loading} columns={[{ key: 'n', label: L({ en: 'Department', ar: 'القسم' }), primary: true, render: (x) => <Text weight="600">{locale === 'ar' ? x.name_ar : x.name_en}</Text> }, { key: 'p', label: L({ en: 'Part of', ar: 'يتبع' }), hideOnPhone: true, render: (x) => <Text>{rows.find((r) => r.id === x.parent_id)?.[locale === 'ar' ? 'name_ar' : 'name_en'] ?? '—'}</Text> }, { key: 't', label: L({ en: 'Headcount target', ar: 'العدد المستهدف' }), align: 'end', render: (x) => <Ltr>{x.headcount_target ?? '—'}</Ltr> }, { key: 'a', label: '', render: (x) => <Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit department', ar: 'تعديل القسم' })} ${x.name_en}`} onPress={() => open(x)} /> }]} />
    {edit ? <Editor title={edit === 'new' ? L({ en: 'New department', ar: 'قسم جديد' }) : edit.name_en} onClose={() => setEdit(null)} err={err} valid={!!v.en.trim() && !!v.ar.trim()} onSave={() => void act(() => hr.saveDepartment(edit === 'new' ? null : edit.id, { name_en: v.en, name_ar: v.ar, parent_id: v.parent || null, headcount_target: num(v.target) }))} onDelete={edit === 'new' ? undefined : () => void act(() => hr.deleteDepartment(edit.id))}>
      <TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={v.en} onChangeText={(x) => setV({ ...v, en: x })} required /><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={v.ar} onChangeText={(x) => setV({ ...v, ar: x })} required />
      <Select label={L({ en: 'Part of', ar: 'يتبع' })} value={v.parent} onChange={(x) => setV({ ...v, parent: x })} placeholder={L({ en: '(top level)', ar: '(المستوى الأعلى)' })} options={rows.filter((r) => edit === 'new' || r.id !== edit.id).map((r) => ({ value: r.id, label: r.name_en }))} />
      <TextField label={L({ en: 'Headcount target', ar: 'العدد المستهدف' })} value={v.target} onChangeText={(x) => setV({ ...v, target: x })} ltr inputMode="numeric" /></Editor> : null}
  </Stack>;
}

function Positions() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const p = useLoad(() => hr.positions(), []); const d = useLoad(() => hr.departments(), []); const [edit, setEdit] = useState<Position | 'new' | null>(null); const [v, setV] = useState({ en: '', ar: '', dep: '', target: '' }); const [err, setErr] = useState<string | null>(null);
  const open = (x: Position | 'new') => { setEdit(x); setErr(null); setV(x === 'new' ? { en: '', ar: '', dep: '', target: '' } : { en: x.title_en, ar: x.title_ar, dep: x.department_id ?? '', target: x.headcount_target == null ? '' : String(x.headcount_target) }); };
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setEdit(null); p.reload(); } catch (e) { setErr(errText(e)); } };
  return <Stack gap={3}>
    <HRow justify="flex-end"><Button label={L({ en: 'Add a position', ar: 'إضافة منصب' })} onPress={() => open('new')} testID="add-position" /></HRow>
    <DataTable caption={L({ en: 'Positions', ar: 'المناصب' })} rows={p.data ?? []} rowKey={(x) => x.id} loading={p.loading} columns={[{ key: 'n', label: L({ en: 'Position', ar: 'المنصب' }), primary: true, render: (x) => <Text weight="600">{locale === 'ar' ? x.title_ar : x.title_en}</Text> }, { key: 'd', label: L({ en: 'Department', ar: 'القسم' }), hideOnPhone: true, render: (x) => <Text>{(d.data ?? []).find((r) => r.id === x.department_id)?.[locale === 'ar' ? 'name_ar' : 'name_en'] ?? '—'}</Text> }, { key: 't', label: L({ en: 'Headcount target', ar: 'العدد المستهدف' }), align: 'end', render: (x) => <Ltr>{x.headcount_target ?? '—'}</Ltr> }, { key: 'a', label: '', render: (x) => <Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit position', ar: 'تعديل المنصب' })} ${x.title_en}`} onPress={() => open(x)} /> }]} />
    {edit ? <Editor title={edit === 'new' ? L({ en: 'New position', ar: 'منصب جديد' }) : edit.title_en} onClose={() => setEdit(null)} err={err} valid={!!v.en.trim() && !!v.ar.trim()} onSave={() => void act(() => hr.savePosition(edit === 'new' ? null : edit.id, { title_en: v.en, title_ar: v.ar, department_id: v.dep || null, headcount_target: num(v.target) }))} onDelete={edit === 'new' ? undefined : () => void act(() => hr.deletePosition(edit.id))}>
      <TextField label={L({ en: 'Title (English)', ar: 'المسمى (إنجليزي)' })} value={v.en} onChangeText={(x) => setV({ ...v, en: x })} required /><TextField label={L({ en: 'Title (Arabic)', ar: 'المسمى (عربي)' })} value={v.ar} onChangeText={(x) => setV({ ...v, ar: x })} required />
      <Select label={L({ en: 'Department', ar: 'القسم' })} value={v.dep} onChange={(x) => setV({ ...v, dep: x })} placeholder={L({ en: '(none)', ar: '(بدون)' })} options={(d.data ?? []).map((r) => ({ value: r.id, label: r.name_en }))} />
      <TextField label={L({ en: 'Headcount target', ar: 'العدد المستهدف' })} value={v.target} onChangeText={(x) => setV({ ...v, target: x })} ltr inputMode="numeric" /></Editor> : null}
  </Stack>;
}

function Holidays() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const h = useLoad(() => hr.holidays(), []); const [edit, setEdit] = useState<Holiday | 'new' | null>(null); const [v, setV] = useState({ day: '', en: '', ar: '' }); const [err, setErr] = useState<string | null>(null);
  const open = (x: Holiday | 'new') => { setEdit(x); setErr(null); setV(x === 'new' ? { day: '', en: '', ar: '' } : { day: x.day, en: x.name_en, ar: x.name_ar }); };
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setEdit(null); h.reload(); } catch (e) { setErr(errText(e)); } };
  const okDay = /^\d{4}-\d{2}-\d{2}$/.test(v.day);
  return <Stack gap={3}>
    <Banner tone="info" body={L({ en: 'Leave is counted in working days, so weekends and these days are skipped. Islamic holidays move every year and follow the moon sighting: enter each year\'s dates when they are announced. The Islamic date is shown for reference only.', ar: 'تُحسب الإجازة بأيام العمل، فتُستثنى نهاية الأسبوع وهذه الأيام. الأعياد الإسلامية تتغير كل سنة وفق رؤية الهلال: أدخل تواريخ كل سنة عند إعلانها. التاريخ الهجري للعلم فقط.' })} />
    <HRow justify="flex-end"><Button label={L({ en: 'Add a holiday', ar: 'إضافة عطلة' })} onPress={() => open('new')} testID="add-holiday" /></HRow>
    <DataTable caption={L({ en: 'Public holidays', ar: 'العطل الرسمية' })} rows={h.data ?? []} rowKey={(x) => x.day} loading={h.loading} columns={[{ key: 'd', label: L({ en: 'Date', ar: 'التاريخ' }), primary: true, render: (x) => <Ltr>{x.day}</Ltr> }, { key: 'i', label: L({ en: 'Islamic date', ar: 'التاريخ الهجري' }), hideOnPhone: true, render: (x) => <Text tone="text-muted">{hijriLabel(x.day, locale)}</Text> }, { key: 'n', label: L({ en: 'Holiday', ar: 'العطلة' }), render: (x) => <Text>{locale === 'ar' ? x.name_ar : x.name_en}</Text> }, { key: 'a', label: '', render: (x) => <Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit holiday', ar: 'تعديل العطلة' })} ${x.name_en}`} onPress={() => open(x)} /> }]} />
    {edit ? <Editor title={edit === 'new' ? L({ en: 'New holiday', ar: 'عطلة جديدة' }) : edit.name_en} onClose={() => setEdit(null)} err={err} valid={okDay && !!v.en.trim() && !!v.ar.trim()} onSave={() => void act(() => hr.setHoliday(v.day, v.en, v.ar))} onDelete={edit === 'new' ? undefined : () => void act(() => hr.deleteHoliday(edit.day))}>
      <TextField label={L({ en: 'Date', ar: 'التاريخ' })} value={v.day} onChangeText={(x) => setV({ ...v, day: x })} ltr hint="YYYY-MM-DD" />{okDay ? <Text variant="caption" tone="text-muted">{hijriLabel(v.day, locale)}</Text> : null}
      <TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={v.en} onChangeText={(x) => setV({ ...v, en: x })} required /><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={v.ar} onChangeText={(x) => setV({ ...v, ar: x })} required /></Editor> : null}
  </Stack>;
}

function LeaveTypes() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const t = useLoad(() => hr.leaveTypes(true), []); const [edit, setEdit] = useState<LeaveType | 'new' | null>(null); const [v, setV] = useState({ code: '', en: '', ar: '', days: '0', cap: '0', paid: true, half: true, doc: false, active: true }); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const [year, setYear] = useState(String(new Date().getFullYear() - 1)); const [confirm, setConfirm] = useState(false);
  const open = (x: LeaveType | 'new') => { setEdit(x); setErr(null); setV(x === 'new' ? { code: '', en: '', ar: '', days: '0', cap: '0', paid: true, half: true, doc: false, active: true } : { code: x.code, en: x.name_en, ar: x.name_ar, days: String(x.annual_days), cap: String(x.carry_cap), paid: x.paid, half: x.allow_half, doc: x.requires_doc, active: x.active }); };
  const save = async () => { setErr(null); try { await hr.saveLeaveType(edit === 'new' || !edit ? null : edit.id, { code: v.code, name_en: v.en, name_ar: v.ar, annual_days: Number(v.days), carry_cap: Number(v.cap), paid: v.paid, allow_half: v.half, requires_doc: v.doc, active: v.active }); setEdit(null); t.reload(); } catch (e) { setErr(errText(e)); } };
  const carry = async () => { setErr(null); try { const n = await hr.carryForward(Number(year)); setMsg(`${n} ${L({ en: 'balance(s) reduced to the carry-over cap.', ar: 'رصيد تم تخفيضه إلى حد الترحيل.' })}`); setConfirm(false); } catch (e) { setErr(errText(e)); setConfirm(false); } };
  return <Stack gap={3}>
    {msg ? <Banner tone="success" body={msg} /> : null}{err && !edit ? <Banner tone="danger" body={err} /> : null}
    <HRow justify="flex-end"><Button label={L({ en: 'Add a leave type', ar: 'إضافة نوع إجازة' })} onPress={() => open('new')} testID="add-leave-type" /></HRow>
    <DataTable caption={L({ en: 'Leave types', ar: 'أنواع الإجازات' })} rows={t.data ?? []} rowKey={(x) => x.id} loading={t.loading} columns={[{ key: 'n', label: L({ en: 'Type', ar: 'النوع' }), primary: true, render: (x) => <Text weight="600">{locale === 'ar' ? x.name_ar : x.name_en}</Text> }, { key: 'd', label: L({ en: 'Days a year', ar: 'أيام السنة' }), align: 'end', render: (x) => <Ltr>{x.annual_days}</Ltr> }, { key: 'c', label: L({ en: 'Carry-over cap', ar: 'حد الترحيل' }), align: 'end', hideOnPhone: true, render: (x) => <Ltr>{x.carry_cap}</Ltr> }, { key: 's', label: '', render: (x) => <HRow gap={1}>{x.paid ? null : <Badge label={L({ en: 'Unpaid', ar: 'بدون راتب' })} />}{x.active ? null : <Badge tone="warning" label={L({ en: 'Off', ar: 'موقوف' })} />}</HRow> }, { key: 'a', label: '', render: (x) => <Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit leave type', ar: 'تعديل نوع الإجازة' })} ${x.name_en}`} onPress={() => open(x)} /> }]} />
    <Card style={{ gap: 8 }}>
      <Text variant="h3" level={2}>{L({ en: 'Year-end carry-over', ar: 'ترحيل نهاية السنة' })}</Text>
      <Banner tone="warning" body={L({ en: 'Needs legal review. Balances above each type\'s carry-over cap lapse. Check your contracts and the labour law before you run it. Running it twice for the same year changes nothing.', ar: 'يحتاج مراجعة قانونية. الأرصدة التي تزيد عن حد الترحيل لكل نوع تسقط. راجع عقودك وقانون العمل قبل التنفيذ. تنفيذه مرتين لنفس السنة لا يغيّر شيئًا.' })} />
      <HRow gap={3} wrap><View style={{ width: 140 }}><TextField label={L({ en: 'Year ending', ar: 'السنة المنتهية' })} value={year} onChangeText={setYear} ltr inputMode="numeric" /></View><Button variant="secondary" label={L({ en: 'Carry forward…', ar: 'ترحيل…' })} onPress={() => setConfirm(true)} disabled={!/^\d{4}$/.test(year)} testID="carry-forward" /></HRow>
    </Card>
    {confirm ? <Dialog title={L({ en: 'Carry balances forward?', ar: 'ترحيل الأرصدة؟' })} size="sm" onClose={() => setConfirm(false)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setConfirm(false)} /><Button label={L({ en: 'Run for', ar: 'تنفيذ لسنة' }) + ` ${year}`} onPress={carry} testID="confirm-carry" /></>}><Text>{L({ en: 'Days above each carry-over cap are removed from every employee\'s balance. This is recorded in the leave ledger.', ar: 'تُزال الأيام التي تزيد عن حد الترحيل من رصيد كل موظف. يُسجل ذلك في سجل الإجازات.' })}</Text></Dialog> : null}
    {edit ? <Editor title={edit === 'new' ? L({ en: 'New leave type', ar: 'نوع إجازة جديد' }) : edit.name_en} onClose={() => setEdit(null)} err={err} valid={!!v.en.trim() && !!v.ar.trim() && /^[a-z][a-z0-9_]{1,29}$/.test(v.code)} onSave={() => void save()}>
      <TextField label={L({ en: 'Code (lowercase, no spaces)', ar: 'الرمز (أحرف صغيرة بلا مسافات)' })} value={v.code} onChangeText={(x) => setV({ ...v, code: x })} ltr />
      <TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={v.en} onChangeText={(x) => setV({ ...v, en: x })} required /><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={v.ar} onChangeText={(x) => setV({ ...v, ar: x })} required />
      <TextField label={L({ en: 'Days earned a year', ar: 'أيام الاستحقاق السنوية' })} value={v.days} onChangeText={(x) => setV({ ...v, days: x })} ltr inputMode="decimal" /><TextField label={L({ en: 'Carry-over cap (days)', ar: 'حد الترحيل (أيام)' })} value={v.cap} onChangeText={(x) => setV({ ...v, cap: x })} ltr inputMode="decimal" />
      <Checkbox label={L({ en: 'Paid leave', ar: 'إجازة مدفوعة' })} checked={v.paid} onChange={(x) => setV({ ...v, paid: x })} /><Checkbox label={L({ en: 'Half days allowed', ar: 'يُسمح بنصف يوم' })} checked={v.half} onChange={(x) => setV({ ...v, half: x })} /><Checkbox label={L({ en: 'Needs a supporting document', ar: 'يتطلب مستندًا داعمًا' })} checked={v.doc} onChange={(x) => setV({ ...v, doc: x })} /><Checkbox label={L({ en: 'Active', ar: 'نشط' })} checked={v.active} onChange={(x) => setV({ ...v, active: x })} /></Editor> : null}
  </Stack>;
}

function Openings() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const o = useLoad(() => hr.openings(), []); const d = useLoad(() => hr.departments(), []); const [edit, setEdit] = useState<Opening | 'new' | null>(null); const [v, setV] = useState({ en: '', ar: '', dep: '', n: '1', status: 'draft', desc: '' }); const [err, setErr] = useState<string | null>(null);
  const open = (x: Opening | 'new') => { setEdit(x); setErr(null); setV(x === 'new' ? { en: '', ar: '', dep: '', n: '1', status: 'draft', desc: '' } : { en: x.title_en, ar: x.title_ar, dep: x.department_id ?? '', n: String(x.headcount), status: x.status, desc: x.description }); };
  const save = async () => { setErr(null); try { await hr.saveOpening(edit === 'new' || !edit ? null : edit.id, { title_en: v.en, title_ar: v.ar, department_id: v.dep || null, headcount: Number(v.n), status: v.status as Opening['status'], description: v.desc }); setEdit(null); o.reload(); } catch (e) { setErr(errText(e)); } };
  return <Stack gap={3}>
    <HRow justify="flex-end"><Button label={L({ en: 'Add a job opening', ar: 'إضافة وظيفة' })} onPress={() => open('new')} testID="add-opening" /></HRow>
    <DataTable caption={L({ en: 'Job openings', ar: 'الوظائف' })} rows={o.data ?? []} rowKey={(x) => x.id} loading={o.loading} columns={[{ key: 'n', label: L({ en: 'Job', ar: 'الوظيفة' }), primary: true, render: (x) => <Text weight="600">{locale === 'ar' ? x.title_ar : x.title_en}</Text> }, { key: 'h', label: L({ en: 'Places', ar: 'الأماكن' }), align: 'end', render: (x) => <Ltr>{x.headcount}</Ltr> }, { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (x) => <Badge tone={x.status === 'open' ? 'success' : undefined} label={x.status === 'open' ? L({ en: 'Open', ar: 'مفتوحة' }) : x.status === 'draft' ? L({ en: 'Draft', ar: 'مسودة' }) : L({ en: 'Closed', ar: 'مغلقة' })} /> }, { key: 'a', label: '', render: (x) => <Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit job', ar: 'تعديل الوظيفة' })} ${x.title_en}`} onPress={() => open(x)} /> }]} />
    {edit ? <Editor title={edit === 'new' ? L({ en: 'New job opening', ar: 'وظيفة جديدة' }) : edit.title_en} onClose={() => setEdit(null)} err={err} valid={!!v.en.trim() && !!v.ar.trim() && Number(v.n) >= 1} onSave={() => void save()}>
      <TextField label={L({ en: 'Title (English)', ar: 'المسمى (إنجليزي)' })} value={v.en} onChangeText={(x) => setV({ ...v, en: x })} required /><TextField label={L({ en: 'Title (Arabic)', ar: 'المسمى (عربي)' })} value={v.ar} onChangeText={(x) => setV({ ...v, ar: x })} required />
      <Select label={L({ en: 'Department', ar: 'القسم' })} value={v.dep} onChange={(x) => setV({ ...v, dep: x })} placeholder={L({ en: '(none)', ar: '(بدون)' })} options={(d.data ?? []).map((r) => ({ value: r.id, label: r.name_en }))} />
      <TextField label={L({ en: 'Places to fill', ar: 'عدد الأماكن' })} value={v.n} onChangeText={(x) => setV({ ...v, n: x })} ltr inputMode="numeric" /><Select label={L({ en: 'Status', ar: 'الحالة' })} value={v.status} onChange={(x) => setV({ ...v, status: x })} options={[{ value: 'draft', label: L({ en: 'Draft', ar: 'مسودة' }) }, { value: 'open', label: L({ en: 'Open', ar: 'مفتوحة' }) }, { value: 'closed', label: L({ en: 'Closed', ar: 'مغلقة' }) }]} />
      <TextField label={L({ en: 'Description', ar: 'الوصف' })} value={v.desc} onChangeText={(x) => setV({ ...v, desc: x })} multiline /></Editor> : null}
  </Stack>;
}

function Settings() {
  const { L } = useI18n(); const errText = useErrorText(); const s = useLoad(() => hr.hrSettings(), []); const [v, setV] = useState<{ est: string; bank: string; ret: string; wk: number[]; geo: boolean } | null>(null); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState(false);
  if (s.data && !v) setV({ est: s.data.establishment_id, bank: s.data.bank_routing, ret: String(s.data.retention_months), wk: s.data.weekend_days, geo: s.data.geo_logging });
  if (!v) return <Text tone="text-muted">…</Text>;
  const save = async () => { setErr(null); setOk(false); try { await hr.saveHrSettings({ establishment_id: v.est, bank_routing: v.bank, retention_months: Number(v.ret), weekend_days: v.wk, geo_logging: v.geo }); setOk(true); } catch (e) { setErr(errText(e)); } };
  return <Card style={{ gap: 10 }}>
    {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={L({ en: 'Saved.', ar: 'تم الحفظ.' })} /> : null}
    <TextField label={L({ en: 'Establishment ID (for the salary file)', ar: 'رقم المنشأة (لملف الرواتب)' })} value={v.est} onChangeText={(x) => setV({ ...v, est: x })} ltr />
    <TextField label={L({ en: 'Your bank routing code', ar: 'رمز توجيه البنك' })} value={v.bank} onChangeText={(x) => setV({ ...v, bank: x })} ltr />
    <TextField label={L({ en: 'Keep unhired candidate details for (months)', ar: 'مدة الاحتفاظ ببيانات المرشحين غير المعينين (أشهر)' })} value={v.ret} onChangeText={(x) => setV({ ...v, ret: x })} ltr inputMode="numeric" />
    <View role="group" aria-label={L({ en: 'Weekend days', ar: 'أيام نهاية الأسبوع' })}><Text weight="600">{L({ en: 'Weekend days', ar: 'أيام نهاية الأسبوع' })}</Text>{DAYS.map((d) => <Checkbox key={d.v} label={L(d)} checked={v.wk.includes(d.v)} onChange={(on) => setV({ ...v, wk: on ? [...v.wk, d.v].sort() : v.wk.filter((x) => x !== d.v) })} />)}</View>
    <Checkbox label={L({ en: 'Record the location when people check in', ar: 'تسجيل الموقع عند تسجيل الحضور' })} checked={v.geo} onChange={(on) => setV({ ...v, geo: on })} hint={L({ en: 'Off by default. When on, the phone or browser asks each person for permission; if they refuse, the check-in still works without a location. Tell your staff before switching it on.', ar: 'متوقف افتراضيًا. عند التفعيل يطلب الهاتف أو المتصفح إذن كل شخص؛ وإن رفض يعمل تسجيل الحضور بدون موقع. أبلغ موظفيك قبل التفعيل.' })} />
    <Button label={L({ en: 'Save settings', ar: 'حفظ الإعدادات' })} onPress={save} testID="save-hr-settings" />
  </Card>;
}
