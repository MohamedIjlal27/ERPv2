import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { maskTail } from '@kit/crypto';
import { daysBetween, EXPIRY_DOCS, type Employee, type ExpiryDoc } from '@/core/hr';
import { hr, type EmployeeInput, type PrivateDates, type PrivateValues } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Skeleton, Stack, Tabs, Text, TextField, type Column } from '@/ui';
import { Attachments } from '../Attachments';
import { download, Page, useErrorText, useLoad } from '../common';

export const DOC_LABEL: Record<ExpiryDoc, Pair> = { emirates_id: { en: 'Emirates ID', ar: 'الهوية الإماراتية' }, passport: { en: 'Passport', ar: 'جواز السفر' }, visa: { en: 'Residence visa', ar: 'إقامة' }, labour_card: { en: 'Labour card', ar: 'بطاقة العمل' } };
export const STATUS: Record<Employee['status'], { l: Pair; tone: 'success' | 'info' | 'warning' | 'neutral' }> = {
  active: { l: { en: 'Active', ar: 'نشط' }, tone: 'success' }, probation: { l: { en: 'On probation', ar: 'تحت التجربة' }, tone: 'info' }, on_leave: { l: { en: 'On leave', ar: 'في إجازة' }, tone: 'warning' }, left: { l: { en: 'Left', ar: 'غادر' }, tone: 'neutral' },
};
/** a date or number that must stay left-to-right inside Arabic text */
export const Ltr = ({ children, tone, weight }: { children: ReactNode; tone?: 'text-muted'; weight?: '600' }) => <Text tone={tone} weight={weight} style={{ writingDirection: 'ltr' }}>{children}</Text>;

export function useStaff() {
  const dir = useLoad(() => hr.directory(), []); const me = useLoad(() => hr.me(), []);
  const deps = useLoad(() => hr.departments(), []); const pos = useLoad(() => hr.positions(), []);
  return useMemo(() => {
    const list = dir.data ?? [];
    return { loaded: !!dir.data && !!me.data, me: me.data, list, dept: deps.data ?? [], pos: pos.data ?? [], name: (id: string | null | undefined, ar = false) => { const e = list.find((x) => x.id === id); return e ? (ar && e.name_ar ? e.name_ar : e.name_en) : ''; },
      reload: () => { dir.reload(); me.reload(); } };
  }, [dir.data, me.data, deps.data, pos.data]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------------------------------------------------------------- my day
export function HrHome() {
  const { L, dateTime } = useI18n(); const errText = useErrorText(); const staff = useStaff(); const [err, setErr] = useState<string | null>(null);
  const att = useLoad(() => hr.attendance(), []); const bal = useLoad(async () => { const m = await hr.me(); return m.employeeId ? hr.balances(m.employeeId) : []; }, []);
  const reqs = useLoad(() => hr.leaveRequests(), []); const claims = useLoad(() => hr.claims(), []); const notes = useLoad(() => hr.notifications(), []); const exp = useLoad(() => hr.expiryOverview(), []);
  const mine = staff.me?.employeeId; const open = (att.data ?? []).find((a) => a.employee_id === mine && !a.check_out);
  const waiting = (reqs.data ?? []).filter((r) => r.status === 'pending' && r.employee_id !== mine).length; const waitingX = (claims.data ?? []).filter((c) => c.status === 'submitted' && c.employee_id !== mine).length;
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); } catch (e) { setErr(errText(e)); } };
  if (staff.loaded && !mine && !staff.me?.isHr) return <Page title={L({ en: 'My day', ar: 'يومي' })}><EmptyState title={L({ en: 'No employee record is linked to your sign-in', ar: 'لا يوجد سجل موظف مرتبط بحسابك' })} body={L({ en: 'Ask HR to link your account to your employee record.', ar: 'اطلب من الموارد البشرية ربط حسابك بسجل الموظف.' })} /></Page>;
  return (
    <Page title={L({ en: 'My day', ar: 'يومي' })}>
      {err ? <Banner tone="danger" body={err} /> : null}
      {mine ? <Card style={{ gap: 8 }}>
        <Text variant="h3" level={2}>{L({ en: 'Attendance', ar: 'الحضور' })}</Text>
        <Text tone="text-muted">{open ? `${L({ en: 'You checked in at', ar: 'سجلت حضورك في' })} ${dateTime(open.check_in)}` : L({ en: 'You are not checked in.', ar: 'لم تسجّل حضورك.' })}</Text>
        <HRow gap={2}>{open ? <Button label={L({ en: 'Check out', ar: 'تسجيل الانصراف' })} variant="secondary" onPress={() => void act(async () => { await hr.checkOut(); att.reload(); })} testID="check-out" /> : <Button label={L({ en: 'Check in', ar: 'تسجيل الحضور' })} onPress={() => void act(async () => { await hr.checkIn('web'); att.reload(); })} testID="check-in" />}</HRow>
      </Card> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        {(bal.data ?? []).map((b) => <Card key={b.type.id} style={{ flexBasis: 220, flexGrow: 1, gap: 2 }}><Text variant="caption" tone="text-muted">{L({ en: b.type.name_en, ar: b.type.name_ar })}</Text><Text variant="h2" level={2}><Ltr>{b.balance}</Ltr> {L({ en: 'days', ar: 'يوم' })}</Text></Card>)}
        {waiting + waitingX > 0 ? <Card style={{ flexBasis: 220, flexGrow: 1, gap: 2 }}><Text variant="caption" tone="text-muted">{L({ en: 'Waiting for your decision', ar: 'بانتظار قرارك' })}</Text>
          <Link href={'/hr/leave' as never}><Text tone="accent" weight="600">{waiting} {L({ en: 'leave', ar: 'إجازة' })}</Text></Link><Link href={'/hr/expenses' as never}><Text tone="accent" weight="600">{waitingX} {L({ en: 'expense claims', ar: 'مطالبات مصروفات' })}</Text></Link></Card> : null}
      </View>
      {(exp.data ?? []).length ? <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Documents expiring soon', ar: 'مستندات تنتهي قريبًا' })}</Text>
        {(exp.data ?? []).slice(0, 5).map((r) => <HRow key={r.employee_id + r.doc} gap={2} wrap><Text weight="600">{r.name}</Text><Text>{L(DOC_LABEL[r.doc])}</Text><Badge tone={r.days_left < 0 ? 'danger' : r.days_left <= 30 ? 'warning' : 'info'} label={r.days_left < 0 ? L({ en: 'Expired', ar: 'منتهي' }) : `${r.days_left} ${L({ en: 'days', ar: 'يوم' })}`} /></HRow>)}
        <Link href={'/hr/expiry' as never}><Text tone="accent" weight="600">{L({ en: 'See all', ar: 'عرض الكل' })}</Text></Link></Card> : null}
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Notifications', ar: 'الإشعارات' })}</Text>
        {(notes.data ?? []).length ? (notes.data ?? []).slice(0, 6).map((n) => <Text key={n.id}>{n.kind === 'hr_expiry' ? `${String(n.payload.name)}: ${L(DOC_LABEL[n.payload.document as ExpiryDoc])} ${(n.payload.days_left as number) < 0 ? L({ en: 'has expired', ar: 'منتهية' }) : `${L({ en: 'expires in', ar: 'تنتهي خلال' })} ${n.payload.days_left} ${L({ en: 'days', ar: 'يوم' })}`}` : n.kind === 'hr_leave_request' ? L({ en: 'A leave request is waiting for you.', ar: 'طلب إجازة بانتظارك.' }) : n.kind === 'shop_low_stock' ? `${L({ en: 'Items are running low in the shop', ar: 'بعض منتجات المتجر على وشك النفاد' })}: ${String(n.payload.count)}` : n.kind === 'ticket_assigned' ? `${L({ en: 'A support ticket was assigned to you', ar: 'تم إسناد تذكرة دعم إليك' })}: #${String(n.payload.number)}` : n.kind === 'hr_payslip' ? `${L({ en: 'Your payslip is ready', ar: 'كشف راتبك جاهز' })}: ${String(n.payload.month)}` : L({ en: 'Your leave request was answered.', ar: 'تم الرد على طلب إجازتك.' })}</Text>) : <Text tone="text-muted">{L({ en: 'Nothing new.', ar: 'لا جديد.' })}</Text>}</Card>
    </Page>
  );
}

// ---------------------------------------------------------------- people
export function Employees() {
  const { L } = useI18n(); const router = useRouter(); const staff = useStaff(); const emps = useLoad(() => hr.employees(), []); const [q, setQ] = useState(''); const [dep, setDep] = useState(''); const [creating, setCreating] = useState(false);
  const rows = (emps.data ?? []).filter((e) => (!dep || e.department_id === dep) && `${e.name_en} ${e.name_ar} ${e.number} ${e.work_email}`.toLowerCase().includes(q.toLowerCase()));
  const cols: Column<Employee>[] = [
    { key: 'n', label: L({ en: 'Name', ar: 'الاسم' }), primary: true, render: (e) => <View><Text weight="600" tone="accent">{L({ en: e.name_en, ar: e.name_ar || e.name_en })}</Text><Text variant="caption" tone="text-muted">{staff.pos.find((p) => p.id === e.position_id)?.[L({ en: 'title_en', ar: 'title_ar' }) as 'title_en'] ?? ''}</Text></View>, sort: (e) => e.name_en },
    { key: 'no', label: L({ en: 'Number', ar: 'الرقم' }), hideOnPhone: true, render: (e) => <Ltr>{e.number || '–'}</Ltr> },
    { key: 'd', label: L({ en: 'Department', ar: 'القسم' }), render: (e) => <Text>{(() => { const d = staff.dept.find((x) => x.id === e.department_id); return d ? L({ en: d.name_en, ar: d.name_ar || d.name_en }) : '–'; })()}</Text> },
    { key: 'm', label: L({ en: 'Manager', ar: 'المدير' }), hideOnPhone: true, render: (e) => <Text>{staff.name(e.manager_id) || '–'}</Text> },
    { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (e) => <Badge tone={STATUS[e.status].tone} label={L(STATUS[e.status].l)} /> },
  ];
  return (
    <Page title={L({ en: 'People', ar: 'الموظفون' })} actions={staff.me?.canEditEmployees ? <Button label={L({ en: 'New employee', ar: 'موظف جديد' })} onPress={() => setCreating(true)} testID="new-employee" /> : undefined}>
      <Card><HRow gap={3} wrap><View style={{ flexGrow: 1, flexBasis: 220 }}><TextField label={L({ en: 'Search', ar: 'بحث' })} value={q} onChangeText={setQ} /></View><View style={{ flexBasis: 200 }}><Select label={L({ en: 'Department', ar: 'القسم' })} value={dep} onChange={setDep} placeholder={L({ en: 'All', ar: 'الكل' })} options={staff.dept.map((d) => ({ value: d.id, label: L({ en: d.name_en, ar: d.name_ar || d.name_en }) }))} /></View></HRow></Card>
      {!staff.me?.isHr ? <Text tone="text-muted">{L({ en: 'You see your own record and your team. The directory shows everyone.', ar: 'ترى سجلك وفريقك. يعرض الدليل الجميع.' })}</Text> : null}
      <DataTable caption={L({ en: 'People', ar: 'الموظفون' })} columns={cols} rows={rows} rowKey={(e) => e.id} loading={emps.loading} onRowPress={(e) => router.push(`/hr/employees/${e.id}` as never)} />
      {creating ? <EmployeeForm onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); router.push(`/hr/employees/${id}` as never); }} /> : null}
    </Page>
  );
}

function EmployeeForm({ employee, onClose, onSaved }: { employee?: Employee; onClose: () => void; onSaved: (id: string) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const staff = useStaff(); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(['name_en', 'name_ar', 'number', 'work_email', 'work_phone', 'mobile', 'nationality', 'status', 'hire_date', 'end_date', 'contract_type', 'probation_end', 'manager_id', 'department_id', 'position_id', 'emergency_name', 'emergency_phone'].map((k) => [k, String((employee as unknown as Record<string, unknown> | undefined)?.[k] ?? (k === 'status' ? 'active' : k === 'contract_type' ? 'unlimited' : ''))])));
  const set = (k: string) => (x: string) => setV((o) => ({ ...o, [k]: x }));
  const save = async () => {
    setBusy(true); setErr(null);
    const patch: Record<string, unknown> = {}; for (const [k, x] of Object.entries(v)) patch[k] = ['manager_id', 'department_id', 'position_id', 'hire_date', 'end_date', 'probation_end'].includes(k) ? (x || null) : x;
    try { onSaved(await hr.saveEmployee(employee?.id ?? null, patch as EmployeeInput, employee?.version)); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const t = (k: string, label: Pair, extra: { ltr?: boolean; hint?: string; required?: boolean } = {}) => <View key={k} style={{ flexBasis: 240, flexGrow: 1 }}><TextField label={L(label)} value={v[k] ?? ''} onChangeText={set(k)} {...extra} /></View>;
  return (
    <Dialog title={employee ? L({ en: 'Edit employee', ar: 'تعديل موظف' }) : L({ en: 'New employee', ar: 'موظف جديد' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save employee', ar: 'حفظ الموظف' })} onPress={save} loading={busy} testID="save-employee" /></>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {t('name_en', { en: 'Name (English)', ar: 'الاسم (إنجليزي)' }, { required: true })}{t('name_ar', { en: 'Name (Arabic)', ar: 'الاسم (عربي)' })}{t('number', { en: 'Employee number', ar: 'رقم الموظف' }, { ltr: true })}
        {t('work_email', { en: 'Work email', ar: 'البريد الوظيفي' }, { ltr: true })}{t('work_phone', { en: 'Work phone', ar: 'هاتف العمل' }, { ltr: true })}{t('mobile', { en: 'Mobile', ar: 'الجوال' }, { ltr: true })}{t('nationality', { en: 'Nationality (code)', ar: 'الجنسية (رمز)' })}
        <View style={{ flexBasis: 240, flexGrow: 1 }}><Select label={L({ en: 'Status', ar: 'الحالة' })} value={v.status ?? 'active'} onChange={set('status')} options={(Object.keys(STATUS) as Employee['status'][]).map((s) => ({ value: s, label: L(STATUS[s].l) }))} /></View>
        <View style={{ flexBasis: 240, flexGrow: 1 }}><Select label={L({ en: 'Contract', ar: 'العقد' })} value={v.contract_type ?? 'unlimited'} onChange={set('contract_type')} options={[{ value: 'unlimited', label: L({ en: 'Unlimited', ar: 'غير محدد المدة' }) }, { value: 'limited', label: L({ en: 'Limited', ar: 'محدد المدة' }) }, { value: 'part_time', label: L({ en: 'Part time', ar: 'دوام جزئي' }) }]} /></View>
        {t('hire_date', { en: 'Hire date', ar: 'تاريخ التعيين' }, { ltr: true, hint: 'YYYY-MM-DD' })}{t('probation_end', { en: 'Probation ends', ar: 'نهاية التجربة' }, { ltr: true, hint: 'YYYY-MM-DD' })}{t('end_date', { en: 'Last day', ar: 'آخر يوم' }, { ltr: true, hint: 'YYYY-MM-DD' })}
        <View style={{ flexBasis: 240, flexGrow: 1 }}><Select label={L({ en: 'Manager', ar: 'المدير' })} value={v.manager_id ?? ''} onChange={set('manager_id')} placeholder={L({ en: '(none)', ar: '(لا يوجد)' })} options={staff.list.filter((e) => e.id !== employee?.id).map((e) => ({ value: e.id, label: e.name_en }))} /></View>
        <View style={{ flexBasis: 240, flexGrow: 1 }}><Select label={L({ en: 'Department', ar: 'القسم' })} value={v.department_id ?? ''} onChange={set('department_id')} placeholder={L({ en: '(none)', ar: '(لا يوجد)' })} options={staff.dept.map((d) => ({ value: d.id, label: L({ en: d.name_en, ar: d.name_ar || d.name_en }) }))} /></View>
        <View style={{ flexBasis: 240, flexGrow: 1 }}><Select label={L({ en: 'Position', ar: 'المنصب' })} value={v.position_id ?? ''} onChange={set('position_id')} placeholder={L({ en: '(none)', ar: '(لا يوجد)' })} options={staff.pos.map((p) => ({ value: p.id, label: L({ en: p.title_en, ar: p.title_ar || p.title_en }) }))} /></View>
        {t('emergency_name', { en: 'Emergency contact', ar: 'جهة الطوارئ' })}{t('emergency_phone', { en: 'Emergency phone', ar: 'هاتف الطوارئ' }, { ltr: true })}
      </View>
    </Dialog>
  );
}

type Tab = 'details' | 'leave' | 'documents' | 'sensitive' | 'privacy';
export function EmployeeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>(); const { L, locale } = useI18n(); const staff = useStaff(); const emps = useLoad(() => hr.employees(), []); const [tab, setTab] = useState<Tab>('details'); const [edit, setEdit] = useState(false);
  const e = (emps.data ?? []).find((x) => x.id === id);
  if (emps.loading) return <Page title="…"><Skeleton height={200} /></Page>;
  if (!e) return <Page title={L({ en: 'Employee', ar: 'موظف' })}><EmptyState title={L({ en: 'Not found', ar: 'غير موجود' })} body={L({ en: 'This person does not exist, or you are not allowed to see their record.', ar: 'هذا الشخص غير موجود أو لا يحق لك رؤية سجله.' })} /></Page>;
  const mineOrHr = staff.me?.isHr || staff.me?.employeeId === e.id;
  const tabs = [{ value: 'details' as const, label: L({ en: 'Details', ar: 'التفاصيل' }) }, { value: 'leave' as const, label: L({ en: 'Time off', ar: 'الإجازات' }) }, { value: 'documents' as const, label: L({ en: 'Documents', ar: 'المستندات' }) }, ...(mineOrHr || staff.me?.canPrivate ? [{ value: 'sensitive' as const, label: L({ en: 'Sensitive', ar: 'بيانات حساسة' }) }] : []), ...(mineOrHr ? [{ value: 'privacy' as const, label: L({ en: 'Privacy', ar: 'الخصوصية' }) }] : [])];
  const d = staff.dept.find((x) => x.id === e.department_id); const p = staff.pos.find((x) => x.id === e.position_id);
  return (
    <Page title={e.name_en} actions={staff.me?.canEditEmployees ? <Button variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} onPress={() => setEdit(true)} testID="edit-employee" /> : undefined}>
      <Card style={{ gap: 4 }}><Text variant="h2" level={2}>{locale === 'ar' && e.name_ar ? e.name_ar : e.name_en}</Text>
        <HRow gap={2} wrap><Badge tone={STATUS[e.status].tone} label={L(STATUS[e.status].l)} />{p ? <Text>{L({ en: p.title_en, ar: p.title_ar || p.title_en })}</Text> : null}{d ? <Text tone="text-muted">· {L({ en: d.name_en, ar: d.name_ar || d.name_en })}</Text> : null}</HRow></Card>
      <Tabs label={L({ en: 'Employee sections', ar: 'أقسام الموظف' })} options={tabs} value={tab} onChange={setTab} />
      {tab === 'details' ? <Details e={e} manager={staff.name(e.manager_id)} /> : null}
      {tab === 'leave' ? <LeaveTab id={e.id} /> : null}
      {tab === 'documents' ? <DocsTab e={e} canEdit={!!staff.me?.canEditEmployees} /> : null}
      {tab === 'sensitive' ? <Sensitive e={e} canEdit={!!staff.me?.canPrivate} /> : null}
      {tab === 'privacy' ? <PrivacyTab e={e} /> : null}
      {edit ? <EmployeeForm employee={e} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); emps.reload(); }} /> : null}
    </Page>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) { return <View style={{ flexBasis: 220, flexGrow: 1, gap: 2 }}><Text variant="caption" tone="text-muted">{label}</Text>{children}</View>; }
function Details({ e, manager }: { e: Employee; manager: string }) {
  const { L } = useI18n();
  return <Card><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
    <Field label={L({ en: 'Employee number', ar: 'رقم الموظف' })}><Ltr>{e.number || '–'}</Ltr></Field><Field label={L({ en: 'Manager', ar: 'المدير' })}><Text>{manager || '–'}</Text></Field><Field label={L({ en: 'Work email', ar: 'البريد الوظيفي' })}><Ltr>{e.work_email || '–'}</Ltr></Field>
    <Field label={L({ en: 'Mobile', ar: 'الجوال' })}><Ltr>{e.mobile || '–'}</Ltr></Field><Field label={L({ en: 'Hire date', ar: 'تاريخ التعيين' })}><Ltr>{e.hire_date ?? '–'}</Ltr></Field><Field label={L({ en: 'Probation ends', ar: 'نهاية التجربة' })}><Ltr>{e.probation_end ?? '–'}</Ltr></Field>
    <Field label={L({ en: 'Contract', ar: 'العقد' })}><Text>{e.contract_type}</Text></Field><Field label={L({ en: 'Nationality', ar: 'الجنسية' })}><Text>{e.nationality || '–'}</Text></Field><Field label={L({ en: 'Emergency contact', ar: 'جهة الطوارئ' })}><Text>{e.emergency_name || '–'} <Ltr>{e.emergency_phone}</Ltr></Text></Field>
  </View></Card>;
}
function LeaveTab({ id }: { id: string }) {
  const { L } = useI18n(); const b = useLoad(() => hr.balances(id), [id]); const led = useLoad(() => hr.ledger(id), [id]);
  return <Stack gap={3}><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{(b.data ?? []).map((x) => <Card key={x.type.id} style={{ flexBasis: 200, flexGrow: 1 }}><Text variant="caption" tone="text-muted">{L({ en: x.type.name_en, ar: x.type.name_ar })}</Text><Text variant="h3" level={2}><Ltr>{x.balance}</Ltr> {L({ en: 'days', ar: 'يوم' })}</Text></Card>)}</View>
    <DataTable caption={L({ en: 'Leave ledger', ar: 'سجل الإجازات' })} rows={(led.data ?? []).slice(0, 30)} rowKey={(l) => l.id} loading={led.loading} columns={[{ key: 'at', label: L({ en: 'Date', ar: 'التاريخ' }), render: (l) => <Ltr>{l.at}</Ltr> }, { key: 'k', label: L({ en: 'Type', ar: 'النوع' }), render: (l) => <Text>{l.kind}</Text> }, { key: 'd', label: L({ en: 'Days', ar: 'الأيام' }), align: 'end', render: (l) => <Ltr weight="600">{l.days > 0 ? `+${l.days}` : String(l.days)}</Ltr> }, { key: 'n', label: L({ en: 'Note', ar: 'ملاحظة' }), hideOnPhone: true, render: (l) => <Text tone="text-muted">{l.note}</Text> }]} /></Stack>;
}
function DocsTab({ e, canEdit }: { e: Employee; canEdit: boolean }) {
  const { L } = useI18n(); const errText = useErrorText(); const docs = useLoad(() => hr.documents(e.id), [e.id]); const dates = useLoad(() => hr.expiryDates(e.id), [e.id]); const [adding, setAdding] = useState(false); const [name, setName] = useState(''); const [type, setType] = useState('certificate'); const [exp, setExp] = useState(''); const [err, setErr] = useState<string | null>(null);
  const add = async () => { setErr(null); try { await hr.addDocument(e.id, { type: type as never, name, storage_path: '', expires_on: exp || null, restricted: type !== 'certificate' }); setAdding(false); setName(''); setExp(''); docs.reload(); } catch (x) { setErr(errText(x)); } };
  const today = new Date().toISOString().slice(0, 10);
  return <Stack gap={3}>
    <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Expiry dates', ar: 'تواريخ الانتهاء' })}</Text><Text variant="caption" tone="text-muted">{L({ en: 'Dates only. The numbers are on the Sensitive tab.', ar: 'التواريخ فقط. الأرقام في تبويب البيانات الحساسة.' })}</Text>
      {dates.data ? EXPIRY_DOCS.map((k) => { const x = dates.data![`${k}_expiry` as keyof PrivateDates]; const left = x ? daysBetween(today, x) : null; return <HRow key={k} gap={3} wrap><Text style={{ minWidth: 150 }}>{L(DOC_LABEL[k])}</Text><Ltr>{x ?? '–'}</Ltr>{left !== null ? <Badge tone={left < 0 ? 'danger' : left <= 30 ? 'warning' : left <= 90 ? 'info' : 'success'} label={left < 0 ? L({ en: 'Expired', ar: 'منتهي' }) : `${left} ${L({ en: 'days', ar: 'يوم' })}`} /> : null}</HRow>; }) : <Text tone="text-muted">{L({ en: 'No dates recorded.', ar: 'لا توجد تواريخ.' })}</Text>}</Card>
    <Card style={{ gap: 6 }}><HRow justify="space-between"><Text variant="h3" level={2}>{L({ en: 'Files', ar: 'الملفات' })}</Text>{canEdit ? <Button size="sm" variant="secondary" label={L({ en: 'Add a document', ar: 'إضافة مستند' })} onPress={() => setAdding(true)} /> : null}</HRow>
      {(docs.data ?? []).length ? (docs.data ?? []).map((d) => <Stack key={d.id} gap={1}><HRow gap={2} wrap><Text weight="600">{d.name}</Text><Badge label={d.type} />{d.restricted ? <Badge tone="warning" label={L({ en: 'HR only', ar: 'للموارد البشرية فقط' })} /> : null}{d.expires_on ? <Ltr tone="text-muted">{d.expires_on}</Ltr> : null}</HRow><Attachments parent="hr_document" id={d.id} canAdd={canEdit} /></Stack>) : <Text tone="text-muted">{L({ en: 'No documents.', ar: 'لا مستندات.' })}</Text>}
      <Text variant="caption" tone="text-muted">{L({ en: 'Add a document here, then add the file to it. Files up to 10 MB; restricted documents are visible to HR and the person only.', ar: 'أضف المستند هنا ثم أرفق الملف به. الحد الأقصى 10 ميغابايت؛ المستندات المقيّدة يراها الموارد البشرية والموظف فقط.' })}</Text></Card>
    {adding ? <Dialog title={L({ en: 'Add a document', ar: 'إضافة مستند' })} onClose={() => setAdding(false)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setAdding(false)} /><Button label={L({ en: 'Add', ar: 'إضافة' })} onPress={add} disabled={!name.trim()} /></>}>
      {err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'File name', ar: 'اسم الملف' })} value={name} onChangeText={setName} required />
      <Select label={L({ en: 'Type', ar: 'النوع' })} value={type} onChange={setType} options={['contract', 'id', 'visa', 'passport', 'certificate', 'other'].map((x) => ({ value: x, label: x }))} /><TextField label={L({ en: 'Expires on', ar: 'تاريخ الانتهاء' })} value={exp} onChangeText={setExp} ltr hint="YYYY-MM-DD" /></Dialog> : null}
  </Stack>;
}

const VALUE_LABEL: Record<keyof PrivateValues, Pair> = { salary: { en: 'Monthly basic salary (AED)', ar: 'الراتب الأساسي الشهري (درهم)' }, allowances: { en: 'Monthly allowances, housing and transport (AED)', ar: 'البدلات الشهرية، السكن والمواصلات (درهم)' }, emirates_id: { en: 'Emirates ID number', ar: 'رقم الهوية الإماراتية' }, passport: { en: 'Passport number', ar: 'رقم جواز السفر' }, visa: { en: 'Visa number', ar: 'رقم الإقامة' }, iban: { en: 'IBAN', ar: 'رقم الآيبان' }, labour_card: { en: 'Labour card number (14 digits)', ar: 'رقم بطاقة العمل (14 رقمًا)' } };
const VALUE_KEYS = Object.keys(VALUE_LABEL) as (keyof PrivateValues)[];
function Sensitive({ e, canEdit }: { e: Employee; canEdit: boolean }) {
  const { L } = useI18n(); const errText = useErrorText(); const [shown, setShown] = useState<(PrivateValues & Partial<PrivateDates>) | null>(null); const [err, setErr] = useState<string | null>(null); const [form, setForm] = useState<Record<string, string> | null>(null); const [ok, setOk] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null); const dates = useLoad(() => hr.expiryDates(e.id), [e.id]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const reveal = async () => { setErr(null); try { setShown(await hr.readPrivate(e.id, VALUE_KEYS)); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setShown(null), 30_000); } catch (x) { setErr(errText(x)); } };
  const startEdit = async () => { const cur = await hr.readPrivate(e.id, VALUE_KEYS).catch(() => ({} as PrivateValues)); const d = dates.data; setForm({ ...Object.fromEntries(VALUE_KEYS.map((k) => [k, cur[k] ?? ''])), emirates_id_expiry: d?.emirates_id_expiry ?? '', passport_expiry: d?.passport_expiry ?? '', visa_expiry: d?.visa_expiry ?? '', labour_card_expiry: d?.labour_card_expiry ?? '' }); };
  const save = async () => { if (!form) return; setErr(null); try { const values: PrivateValues = {}; for (const k of VALUE_KEYS) values[k] = form[k] ?? ''; const ds: Partial<PrivateDates> = {}; for (const k of ['emirates_id_expiry', 'passport_expiry', 'visa_expiry', 'labour_card_expiry'] as const) ds[k] = form[k] || null; await hr.savePrivate(e.id, values, ds); setForm(null); setOk(true); dates.reload(); } catch (x) { setErr(errText(x)); } };
  return <Stack gap={3}>
    <Banner tone="warning" title={L({ en: 'Sensitive details', ar: 'بيانات حساسة' })} body={L({ en: 'Salary, ID, passport, visa and bank numbers are stored encrypted. Each time they are shown, the view is recorded in the audit log with your name. They hide again after 30 seconds.', ar: 'تُخزَّن بيانات الراتب والهوية والجواز والإقامة والحساب البنكي مشفرة. عند عرضها يُسجَّل ذلك في سجل التدقيق باسمك. وتختفي بعد 30 ثانية.' })} />
    {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={L({ en: 'Saved (encrypted).', ar: 'تم الحفظ (مشفرًا).' })} /> : null}
    <Card style={{ gap: 8 }}>
      {shown ? <>{VALUE_KEYS.map((k) => <HRow key={k} gap={3} wrap><Text style={{ minWidth: 220 }} tone="text-muted">{L(VALUE_LABEL[k])}</Text><Ltr weight="600">{shown[k] ? (k === 'salary' ? shown[k] : shown[k]) : '–'}</Ltr></HRow>)}<Button size="sm" variant="secondary" label={L({ en: 'Hide now', ar: 'إخفاء الآن' })} onPress={() => setShown(null)} /></>
        : <><Text tone="text-muted">{L({ en: 'Hidden. Example of how a number looks when masked:', ar: 'مخفية. مثال على شكل الرقم عند إخفائه:' })} <Ltr>{maskTail('784200000000011')}</Ltr></Text><Button label={L({ en: 'Show sensitive details (recorded)', ar: 'عرض البيانات الحساسة (يُسجَّل)' })} onPress={reveal} testID="reveal" /></>}
      {canEdit ? <Button size="sm" variant="secondary" label={L({ en: 'Edit sensitive details', ar: 'تعديل البيانات الحساسة' })} onPress={() => void startEdit()} testID="edit-sensitive" /> : null}
    </Card>
    {form ? <Dialog title={L({ en: 'Edit sensitive details', ar: 'تعديل البيانات الحساسة' })} size="lg" onClose={() => setForm(null)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setForm(null)} /><Button label={L({ en: 'Save encrypted', ar: 'حفظ مشفرًا' })} onPress={save} testID="save-sensitive" /></>}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{VALUE_KEYS.map((k) => <View key={k} style={{ flexBasis: 240, flexGrow: 1 }}><TextField label={L(VALUE_LABEL[k])} value={form[k] ?? ''} onChangeText={(x) => setForm({ ...form, [k]: x })} ltr secure={false} /></View>)}
        {(['emirates_id_expiry', 'passport_expiry', 'visa_expiry', 'labour_card_expiry'] as const).map((k) => <View key={k} style={{ flexBasis: 240, flexGrow: 1 }}><TextField label={`${L(DOC_LABEL[k.replace('_expiry', '') as ExpiryDoc])} ${L({ en: 'expires', ar: 'تنتهي' })}`} value={form[k] ?? ''} onChangeText={(x) => setForm({ ...form, [k]: x })} ltr hint="YYYY-MM-DD" /></View>)}</View></Dialog> : null}
    <Gratuity id={e.id} />
  </Stack>;
}
function Gratuity({ id }: { id: string }) {
  const { L, money } = useI18n(); const errText = useErrorText(); const [g, setG] = useState<Awaited<ReturnType<typeof hr.gratuity>> | undefined>(undefined); const [err, setErr] = useState<string | null>(null);
  const calc = async () => { setErr(null); try { setG(await hr.gratuity(id)); } catch (e) { setErr(errText(e)); } };
  return <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'End-of-service estimate', ar: 'تقدير مكافأة نهاية الخدمة' })}</Text>
    <Banner tone="warning" title={L({ en: 'Needs legal review', ar: 'يحتاج مراجعة قانونية' })} body={L({ en: 'A rough stub only: 21 days of basic pay per year for the first 5 years and 30 after, nothing under one year, capped at 24 months. It ignores contract type, resignation, unpaid leave and any rule change. Do not use it for payment.', ar: 'تقدير تقريبي فقط: 21 يومًا من الراتب الأساسي عن كل سنة لأول 5 سنوات و30 بعدها، ولا شيء قبل سنة، بحد أقصى 24 شهرًا. يتجاهل نوع العقد والاستقالة والإجازة بدون راتب وأي تغيير في القانون. لا تستخدمه للدفع.' })} />
    {err ? <Banner tone="danger" body={err} /> : null}
    {g === undefined ? <><Text variant="caption" tone="text-muted">{L({ en: 'Calculating reads the salary, so it is recorded in the audit log.', ar: 'يقرأ الحساب الراتب، لذا يُسجَّل في سجل التدقيق.' })}</Text><Button size="sm" variant="secondary" label={L({ en: 'Calculate the estimate', ar: 'احسب التقدير' })} onPress={() => void calc()} testID="gratuity" /></>
      : g ? <Text><Ltr weight="600">{money(g.amount_fils)}</Ltr> · {g.years} {L({ en: 'years of service', ar: 'سنة خدمة' })}{g.capped ? ` · ${L({ en: 'capped', ar: 'بالحد الأقصى' })}` : ''}</Text> : <Text tone="text-muted">{L({ en: 'No estimate: salary or hire date is not recorded.', ar: 'لا يوجد تقدير: الراتب أو تاريخ التعيين غير مسجل.' })}</Text>}</Card>;
}
function PrivacyTab({ e }: { e: Employee }) {
  const { L } = useI18n(); const errText = useErrorText(); const staff = useStaff(); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState(false); const router = useRouter();
  return <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Your data (PDPL)', ar: 'بياناتك (قانون حماية البيانات)' })}</Text>
    <Text tone="text-muted">{L({ en: 'Export everything we hold about this person (private numbers are listed by name, not shown).', ar: 'صدّر كل ما نحتفظ به عن هذا الشخص (تُذكر الأرقام الخاصة بالاسم دون عرضها).' })}</Text>
    {err ? <Banner tone="danger" body={err} /> : null}{done ? <Banner tone="success" body={L({ en: 'Done.', ar: 'تم.' })} /> : null}
    <HRow gap={2} wrap><Button variant="secondary" label={L({ en: 'Download my data (JSON)', ar: 'تنزيل البيانات (JSON)' })} onPress={async () => { try { download(`employee-${e.number || e.id}.json`, JSON.stringify(await hr.exportEmployee(e.id), null, 2), 'application/json'); } catch (x) { setErr(errText(x)); } }} />
      {e.status === 'left' && staff.me?.isHr ? <Button variant="danger" label={L({ en: 'Anonymise this leaver', ar: 'إخفاء هوية هذا المغادر' })} onPress={async () => { try { await hr.anonymise(e.id); setDone(true); router.replace('/hr/employees' as never); } catch (x) { setErr(errText(x)); } }} /> : null}</HRow>
    {e.status === 'left' ? <Text variant="caption" tone="text-muted">{L({ en: 'Anonymising is allowed only after the retention period and keeps leave, attendance and pay records the company may have to keep.', ar: 'يسمح بإخفاء الهوية بعد فترة الاحتفاظ فقط ويُبقي سجلات الإجازات والحضور والرواتب التي قد تلزم الشركة بحفظها.' })}</Text> : null}
  </Card>;
}

// ---------------------------------------------------------------- org chart
export function OrgChart() {
  const { L, locale } = useI18n(); const staff = useStaff(); const emps = useLoad(() => hr.directory(), []); const [open, setOpen] = useState<Record<string, boolean>>({});
  const by = useMemo(() => { const m = new Map<string | null, Employee[]>(); for (const e of emps.data ?? []) { const k = e.manager_id && (emps.data ?? []).some((x) => x.id === e.manager_id) ? e.manager_id : null; m.set(k, [...(m.get(k) ?? []), e]); } return m; }, [emps.data]);
  const node = (e: Employee, depth: number): ReactNode => {
    const kids = by.get(e.id) ?? []; const isOpen = open[e.id] !== false; const p = staff.pos.find((x) => x.id === e.position_id);
    return <View key={e.id} role="treeitem" aria-expanded={kids.length ? isOpen : undefined} style={{ paddingStart: depth * 20, gap: 2 }}>
      <HRow gap={2} wrap>{kids.length ? <Button size="sm" variant="ghost" label={isOpen ? '−' : '+'} accessibilityLabel={`${isOpen ? L({ en: 'Collapse', ar: 'طي' }) : L({ en: 'Expand', ar: 'توسيع' })} ${e.name_en}`} onPress={() => setOpen({ ...open, [e.id]: !isOpen })} /> : <View style={{ width: 44 }} />}
        <Link href={`/hr/employees/${e.id}` as never}><View style={{ minHeight: 44, justifyContent: 'center' }}><Text weight="600" tone="accent">{locale === 'ar' && e.name_ar ? e.name_ar : e.name_en}</Text><Text variant="caption" tone="text-muted">{p ? L({ en: p.title_en, ar: p.title_ar || p.title_en }) : ''}</Text></View></Link></HRow>
      {isOpen && kids.length ? <View role="group">{kids.map((k) => node(k, depth + 1))}</View> : null}</View>;
  };
  const heads = (e: string) => (emps.data ?? []).filter((x) => x.department_id === e).length;
  if (staff.loaded && !staff.me?.employeeId && !staff.me?.isHr) return <Page title={L({ en: 'Org chart', ar: 'الهيكل التنظيمي' })}><DeniedState /></Page>;
  return <Page title={L({ en: 'Org chart', ar: 'الهيكل التنظيمي' })}>
    <Card><View role="tree" aria-label={L({ en: 'Who reports to whom', ar: 'من يتبع لمن' })}>{(by.get(null) ?? []).map((e) => node(e, 0))}</View></Card>
    <DataTable caption={L({ en: 'Departments and headcount', ar: 'الأقسام وعدد الموظفين' })} rows={staff.dept} rowKey={(d) => d.id} columns={[{ key: 'n', label: L({ en: 'Department', ar: 'القسم' }), render: (d) => <Text weight="600">{L({ en: d.name_en, ar: d.name_ar || d.name_en })}</Text> }, { key: 'h', label: L({ en: 'People', ar: 'الأشخاص' }), align: 'end', render: (d) => <Ltr>{heads(d.id)}</Ltr> }, { key: 't', label: L({ en: 'Target', ar: 'المستهدف' }), align: 'end', render: (d) => <Ltr>{d.headcount_target ?? '–'}</Ltr> }, { key: 's', label: '', render: (d) => d.headcount_target !== null && heads(d.id) < d.headcount_target ? <Badge tone="info" label={L({ en: 'Hiring', ar: 'يوظف' })} /> : null }]} />
  </Page>;
}
void Checkbox;
