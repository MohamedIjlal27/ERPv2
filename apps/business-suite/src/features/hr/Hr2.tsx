import { useMemo, useState } from 'react';
import { LeaveGrid } from './LeaveGrid';
import { View } from 'react-native';
import { leaveDays, UAE_WEEKEND, type LeaveRequest } from '@/core/hr';
import { filsToInput, parseAmount } from '@/core/money';
import { hr, type AttendanceRow, type ExpenseClaim, type ExpenseLine } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, DataTable, DeniedState, Dialog, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Attachments } from '../Attachments';
import { Page, useErrorText, useLoad } from '../common';
import { Ltr, useStaff } from './Hr1';

const RSTATUS: Record<LeaveRequest['status'], { l: Pair; tone: 'warning' | 'success' | 'danger' | 'neutral' }> = { pending: { l: { en: 'Waiting', ar: 'بالانتظار' }, tone: 'warning' }, approved: { l: { en: 'Approved', ar: 'موافق عليها' }, tone: 'success' }, rejected: { l: { en: 'Declined', ar: 'مرفوضة' }, tone: 'danger' }, cancelled: { l: { en: 'Cancelled', ar: 'ملغاة' }, tone: 'neutral' } };

// ---------------------------------------------------------------- time off
export function Leave() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const staff = useStaff(); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  const types = useLoad(() => hr.leaveTypes(), []); const reqs = useLoad(() => hr.leaveRequests(), []); const hol = useLoad(() => hr.holidays(), []);
  const bal = useLoad(async () => { const m = await hr.me(); return m.employeeId ? hr.balances(m.employeeId) : []; }, []);
  const mine = staff.me?.employeeId ?? null;
  const [type, setType] = useState(''); const [start, setStart] = useState(''); const [end, setEnd] = useState(''); const [half, setHalf] = useState(''); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  const [reject, setReject] = useState<LeaveRequest | null>(null); const [why, setWhy] = useState(''); const [adjust, setAdjust] = useState(false);
  const ty = (types.data ?? []).find((t) => t.id === (type || types.data?.[0]?.id));
  const preview = useMemo(() => { try { if (!start) return null; return leaveDays(start, end || start, (half || null) as 'am' | 'pm' | null, { weekend: UAE_WEEKEND, holidays: new Set((hol.data ?? []).map((h) => h.day)) }); } catch { return null; } }, [start, end, half, hol.data]);
  const act = async (f: () => Promise<unknown>, msg?: string) => { setErr(null); setOk(null); try { await f(); if (msg) setOk(msg); reqs.reload(); bal.reload(); } catch (e) { setErr(errText(e)); } };
  const submit = async () => { if (!ty) return; setBusy(true); await act(async () => { await hr.requestLeave({ leave_type_id: ty.id, start_date: start, end_date: end || start, half: (half || null) as 'am' | 'pm' | null, reason }); setStart(''); setEnd(''); setReason(''); setHalf(''); }, L({ en: 'Sent to your manager.', ar: 'تم الإرسال إلى مديرك.' })); setBusy(false); };
  const list = reqs.data ?? []; const tname = (id: string) => { const t = (types.data ?? []).find((x) => x.id === id); return t ? L({ en: t.name_en, ar: t.name_ar }) : ''; };
  const queue = list.filter((r) => r.status === 'pending' && r.employee_id !== mine);
  const upcoming = list.filter((r) => r.status === 'approved' && r.end_date >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const cols = (withPerson: boolean, actions: boolean) => [
    ...(withPerson ? [{ key: 'p', label: L({ en: 'Person', ar: 'الشخص' }), primary: true, render: (r: LeaveRequest) => <Text weight="600">{staff.name(r.employee_id, locale === 'ar')}</Text> }] : []),
    { key: 't', label: L({ en: 'Type', ar: 'النوع' }), primary: !withPerson, render: (r: LeaveRequest) => <Text>{tname(r.leave_type_id)}</Text> },
    { key: 'd', label: L({ en: 'Dates', ar: 'التواريخ' }), render: (r: LeaveRequest) => <Ltr>{r.start_date}{r.end_date !== r.start_date ? ` → ${r.end_date}` : ''}{r.half ? ` (${r.half.toUpperCase()})` : ''}</Ltr> },
    { key: 'n', label: L({ en: 'Days', ar: 'الأيام' }), align: 'end' as const, render: (r: LeaveRequest) => <Ltr>{r.days}</Ltr> },
    { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (r: LeaveRequest) => <Badge tone={RSTATUS[r.status].tone} label={L(RSTATUS[r.status].l)} /> },
    ...(actions ? [{ key: 'a', label: '', render: (r: LeaveRequest) => r.status === 'pending' && r.employee_id !== mine ? <HRow gap={1}><Button size="sm" label={L({ en: 'Approve', ar: 'موافقة' })} accessibilityLabel={`${L({ en: 'Approve leave for', ar: 'الموافقة على إجازة' })} ${staff.name(r.employee_id)}`} onPress={() => void act(() => hr.decideLeave(r.id, 'approve', '', r.version))} /><Button size="sm" variant="secondary" label={L({ en: 'Decline', ar: 'رفض' })} accessibilityLabel={`${L({ en: 'Decline leave for', ar: 'رفض إجازة' })} ${staff.name(r.employee_id)}`} onPress={() => { setReject(r); setWhy(''); }} /></HRow>
      : (r.status === 'pending' || r.status === 'approved') && (r.employee_id === mine || staff.me?.isHr) ? <Button size="sm" variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} accessibilityLabel={`${L({ en: 'Cancel leave', ar: 'إلغاء الإجازة' })} ${r.start_date}`} onPress={() => void act(() => hr.decideLeave(r.id, 'cancel'))} /> : null }] : []),
  ];
  if (staff.loaded && !mine && !staff.me?.isHr) return <Page title={L({ en: 'Time off', ar: 'الإجازات' })}><DeniedState /></Page>;
  return (
    <Page title={L({ en: 'Time off', ar: 'الإجازات' })} actions={staff.me?.canEditEmployees ? <><Button variant="secondary" label={L({ en: 'Add this month\'s leave', ar: 'إضافة رصيد هذا الشهر' })} onPress={() => void act(async () => { const n = await hr.accrue(new Date().toISOString().slice(0, 10)); setOk(`${n} ${L({ en: 'balances updated.', ar: 'رصيدًا تم تحديثه.' })}`); })} testID="accrue" /><Button variant="secondary" label={L({ en: 'Adjust a balance', ar: 'تعديل رصيد' })} onPress={() => setAdjust(true)} /></> : undefined}>
      {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={ok} /> : null}
      {mine ? <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{(bal.data ?? []).map((b) => <Card key={b.type.id} style={{ flexBasis: 200, flexGrow: 1 }}><Text variant="caption" tone="text-muted">{L({ en: b.type.name_en, ar: b.type.name_ar })}</Text><Text variant="h2" level={2}><Ltr>{b.balance}</Ltr> {L({ en: 'days', ar: 'يوم' })}</Text></Card>)}</View>
        <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Request time off', ar: 'طلب إجازة' })}</Text>
          <HRow gap={3} wrap align="flex-end"><View style={{ flexBasis: 220, flexGrow: 1 }}><Select label={L({ en: 'Type', ar: 'النوع' })} value={ty?.id ?? ''} onChange={setType} options={(types.data ?? []).map((t) => ({ value: t.id, label: L({ en: t.name_en, ar: t.name_ar }) }))} /></View>
            <View style={{ flexBasis: 160 }}><TextField label={L({ en: 'From', ar: 'من' })} value={start} onChangeText={setStart} ltr hint="YYYY-MM-DD" testID="leave-start" /></View><View style={{ flexBasis: 160 }}><TextField label={L({ en: 'To (optional)', ar: 'إلى (اختياري)' })} value={end} onChangeText={setEnd} ltr hint="YYYY-MM-DD" testID="leave-end" /></View>
            {ty?.allow_half ? <View style={{ flexBasis: 160 }}><Select label={L({ en: 'Half day', ar: 'نصف يوم' })} value={half} onChange={setHalf} placeholder={L({ en: 'Whole days', ar: 'أيام كاملة' })} options={[{ value: 'am', label: L({ en: 'Morning', ar: 'صباحًا' }) }, { value: 'pm', label: L({ en: 'Afternoon', ar: 'بعد الظهر' }) }]} /></View> : null}</HRow>
          <TextField label={L({ en: 'Reason (optional)', ar: 'السبب (اختياري)' })} value={reason} onChangeText={setReason} />
          {ty?.requires_doc ? <Text variant="caption" tone="text-muted">{L({ en: 'This type usually needs a supporting document: give it to HR.', ar: 'يحتاج هذا النوع عادة إلى مستند داعم: سلّمه للموارد البشرية.' })}</Text> : null}
          <Text tone="text-muted">{preview === null ? L({ en: 'Enter the dates as YYYY-MM-DD.', ar: 'أدخل التواريخ بالصيغة YYYY-MM-DD.' }) : preview === 0 ? L({ en: 'Those dates are all weekend or public holidays.', ar: 'هذه التواريخ كلها عطلة نهاية أسبوع أو رسمية.' }) : `${preview} ${L({ en: 'working day(s), weekends and public holidays not counted', ar: 'يوم عمل، دون احتساب عطلة نهاية الأسبوع والعطل الرسمية' })}`}</Text>
          <HRow><Button label={L({ en: 'Send request', ar: 'إرسال الطلب' })} onPress={submit} loading={busy} disabled={!start || !ty} testID="leave-send" /></HRow></Card>
      </> : null}
      {queue.length ? <Stack gap={2}><Text variant="h3" level={2}>{L({ en: 'Waiting for your decision', ar: 'بانتظار قرارك' })}</Text><DataTable caption={L({ en: 'Waiting for your decision', ar: 'بانتظار قرارك' })} rows={queue} rowKey={(r) => r.id} columns={cols(true, true)} /></Stack> : null}
      <Stack gap={2}><Text variant="h3" level={2}>{L({ en: 'Requests', ar: 'الطلبات' })}</Text><DataTable caption={L({ en: 'Leave requests', ar: 'طلبات الإجازة' })} rows={list.filter((r) => r.status !== 'pending' || r.employee_id === mine)} rowKey={(r) => r.id} loading={reqs.loading} columns={cols(true, true)} empty={<Text tone="text-muted">{L({ en: 'No requests yet.', ar: 'لا طلبات بعد.' })}</Text>} /></Stack>
      <LeaveGrid requests={list} name={(id) => staff.name(id, locale === 'ar')} typeName={tname} />
      <Stack gap={2}><Text variant="h3" level={2}>{L({ en: 'Who is away', ar: 'من في إجازة' })}</Text>{upcoming.length ? <Card style={{ gap: 4 }}>{upcoming.slice(0, 10).map((r) => <HRow key={r.id} gap={3} wrap><Text weight="600">{staff.name(r.employee_id, locale === 'ar')}</Text><Ltr>{r.start_date} → {r.end_date}</Ltr><Text tone="text-muted">{tname(r.leave_type_id)}</Text></HRow>)}</Card> : <Text tone="text-muted">{L({ en: 'Nobody in your view has approved leave coming up.', ar: 'لا إجازات معتمدة قادمة ضمن ما تراه.' })}</Text>}</Stack>
      {reject ? <Dialog title={L({ en: 'Decline this request', ar: 'رفض هذا الطلب' })} size="sm" onClose={() => setReject(null)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setReject(null)} /><Button label={L({ en: 'Decline', ar: 'رفض' })} disabled={!why.trim()} onPress={() => { const r = reject; setReject(null); void act(() => hr.decideLeave(r.id, 'reject', why, r.version)); }} testID="reject-confirm" /></>}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={why} onChangeText={setWhy} required /></Dialog> : null}
      {adjust ? <AdjustDialog onClose={() => setAdjust(false)} onDone={() => { setAdjust(false); bal.reload(); setOk(L({ en: 'Balance adjusted.', ar: 'تم تعديل الرصيد.' })); }} /> : null}
    </Page>
  );
}
function AdjustDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const staff = useStaff(); const types = useLoad(() => hr.leaveTypes(), []); const [emp, setEmp] = useState(''); const [type, setType] = useState('lt-annual'); const [days, setDays] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null);
  const go = async () => { try { await hr.adjustLeave(emp, type, Number(days), note); onDone(); } catch (e) { setErr(errText(e)); } };
  return <Dialog title={L({ en: 'Adjust a leave balance', ar: 'تعديل رصيد إجازة' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save adjustment', ar: 'حفظ التعديل' })} onPress={go} disabled={!emp || !Number(days) || !note.trim()} /></>}>
    {err ? <Banner tone="danger" body={err} /> : null}<Select label={L({ en: 'Person', ar: 'الشخص' })} value={emp} onChange={setEmp} options={staff.list.map((e) => ({ value: e.id, label: e.name_en }))} />
    <Select label={L({ en: 'Type', ar: 'النوع' })} value={type} onChange={setType} options={(types.data ?? []).filter((t) => t.paid && t.annual_days > 0).map((t) => ({ value: t.id, label: L({ en: t.name_en, ar: t.name_ar }) }))} />
    <TextField label={L({ en: 'Days (negative to remove)', ar: 'الأيام (سالب للإزالة)' })} value={days} onChangeText={setDays} ltr inputMode="decimal" /><TextField label={L({ en: 'Reason (kept in the audit log)', ar: 'السبب (يُحفظ في سجل التدقيق)' })} value={note} onChangeText={setNote} required /></Dialog>;
}

// ---------------------------------------------------------------- attendance
export function Attendance() {
  const { L, dateTime, locale } = useI18n(); const errText = useErrorText(); const staff = useStaff(); const att = useLoad(() => hr.attendance(), []); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  const mine = staff.me?.employeeId ?? null; const open = (att.data ?? []).find((a) => a.employee_id === mine && !a.check_out);
  const act = async (f: () => Promise<unknown>, msg?: string) => { setErr(null); setOk(null); try { await f(); if (msg) setOk(msg); att.reload(); } catch (e) { setErr(errText(e)); } };
  const hours = (a: AttendanceRow) => (a.check_out ? ((Date.parse(a.check_out) - Date.parse(a.check_in)) / 3_600_000).toFixed(1) : '–');
  if (staff.loaded && !mine && !staff.me?.isHr) return <Page title={L({ en: 'Attendance', ar: 'الحضور' })}><DeniedState /></Page>;
  return (
    <Page title={L({ en: 'Attendance', ar: 'الحضور' })} actions={staff.me?.canEditEmployees ? <Button variant="secondary" label={L({ en: 'Close forgotten check-ins', ar: 'إغلاق تسجيلات الحضور المنسية' })} onPress={() => void act(async () => { const n = await hr.autoclose(16); setOk(`${n} ${L({ en: 'closed.', ar: 'تم إغلاقها.' })}`); })} /> : undefined}>
      {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={ok} /> : null}
      {mine ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{open ? L({ en: 'You are checked in', ar: 'أنت مسجّل الحضور' }) : L({ en: 'You are not checked in', ar: 'أنت غير مسجّل الحضور' })}</Text>{open ? <Text tone="text-muted">{L({ en: 'Since', ar: 'منذ' })} {dateTime(open.check_in)}</Text> : null}
        <HRow>{open ? <Button label={L({ en: 'Check out', ar: 'تسجيل الانصراف' })} variant="secondary" onPress={() => void act(() => hr.checkOut())} testID="att-out" /> : <Button label={L({ en: 'Check in', ar: 'تسجيل الحضور' })} onPress={() => void act(() => hr.checkIn('web'))} testID="att-in" />}</HRow>
        <Text variant="caption" tone="text-muted">{L({ en: 'The time and where you checked in from are recorded. Your location is recorded only if your company switches that on, and only if you allow it on your device.', ar: 'يُسجَّل الوقت ومصدر التسجيل. لا يُسجَّل موقعك إلا إذا فعّلت شركتك ذلك وسمحت به على جهازك.' })}</Text></Card> : null}
      <DataTable caption={L({ en: 'Attendance log', ar: 'سجل الحضور' })} rows={(att.data ?? []).slice(0, 60)} rowKey={(a) => a.id} loading={att.loading} columns={[
        { key: 'p', label: L({ en: 'Person', ar: 'الشخص' }), primary: true, render: (a) => <Text weight="600">{staff.name(a.employee_id, locale === 'ar')}</Text> }, { key: 'i', label: L({ en: 'In', ar: 'دخول' }), render: (a) => <Text>{dateTime(a.check_in)}</Text> },
        { key: 'o', label: L({ en: 'Out', ar: 'خروج' }), render: (a) => <Text>{a.check_out ? dateTime(a.check_out) : '–'}</Text> }, { key: 'h', label: L({ en: 'Hours', ar: 'الساعات' }), align: 'end', render: (a) => <Ltr>{hours(a)}</Ltr> },
        { key: 's', label: L({ en: 'From', ar: 'المصدر' }), hideOnPhone: true, render: (a) => <Text>{a.source}</Text> }, { key: 'n', label: L({ en: 'Note', ar: 'ملاحظة' }), hideOnPhone: true, render: (a) => <Text tone="text-muted">{a.note}</Text> }]} />
    </Page>
  );
}

// ---------------------------------------------------------------- expenses
const XSTATUS: Record<ExpenseClaim['status'], { l: Pair; tone: 'neutral' | 'warning' | 'success' | 'danger' | 'info' }> = { draft: { l: { en: 'Draft', ar: 'مسودة' }, tone: 'neutral' }, submitted: { l: { en: 'Waiting', ar: 'بالانتظار' }, tone: 'warning' }, approved: { l: { en: 'Approved', ar: 'موافق عليها' }, tone: 'success' }, rejected: { l: { en: 'Declined', ar: 'مرفوضة' }, tone: 'danger' }, paid: { l: { en: 'Reimbursed', ar: 'تم السداد' }, tone: 'info' } };
export function Expenses() {
  const { L, locale } = useI18n(); const staff = useStaff(); const claims = useLoad(() => hr.claims(), []); const [open, setOpen] = useState<ExpenseClaim | 'new' | null>(null);
  const mine = staff.me?.employeeId ?? null;
  if (staff.loaded && !mine && !staff.me?.isHr) return <Page title={L({ en: 'Expenses', ar: 'المصروفات' })}><DeniedState /></Page>;
  return (
    <Page title={L({ en: 'Expenses', ar: 'المصروفات' })} actions={mine ? <Button label={L({ en: 'New claim', ar: 'مطالبة جديدة' })} onPress={() => setOpen('new')} testID="new-claim" /> : undefined}>
      <Banner tone="info" body={L({ en: 'Claims are approved by your manager and marked reimbursed by HR. This app does not pay anyone: reimbursement happens in your bank or payroll.', ar: 'يوافق المدير على المطالبات وتضعها الموارد البشرية كمسدَّدة. لا يدفع هذا التطبيق لأحد: يتم السداد عبر البنك أو الرواتب.' })} />
      <DataTable caption={L({ en: 'Expense claims', ar: 'مطالبات المصروفات' })} rows={claims.data ?? []} rowKey={(c) => c.id} loading={claims.loading} onRowPress={(c) => setOpen(c)} rowLabel={(c) => `${L({ en: 'Open', ar: 'فتح' })} ${c.title}`} columns={[
        { key: 't', label: L({ en: 'Claim', ar: 'المطالبة' }), primary: true, render: (c) => <Text weight="600" tone="accent">{c.title}</Text> }, { key: 'p', label: L({ en: 'Person', ar: 'الشخص' }), render: (c) => <Text>{staff.name(c.employee_id, locale === 'ar')}</Text> },
        { key: 'a', label: L({ en: 'Total', ar: 'الإجمالي' }), align: 'end', render: (c) => <Amount fils={c.total_fils} /> }, { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (c) => <Badge tone={XSTATUS[c.status].tone} label={L(XSTATUS[c.status].l)} /> }]} />
      {open ? <ClaimDialog claim={open === 'new' ? null : open} mine={mine} isHr={!!staff.me?.isHr} onClose={() => setOpen(null)} onChanged={() => { claims.reload(); }} /> : null}
    </Page>
  );
}
interface LineForm { description: string; amount: string; vat: string; category: string; date: string; receipt: string }
const blank = (): LineForm => ({ description: '', amount: '', vat: '', category: '', date: new Date().toISOString().slice(0, 10), receipt: '' });
function ClaimDialog({ claim, mine, isHr, onClose, onChanged }: { claim: ExpenseClaim | null; mine: string | null; isHr: boolean; onClose: () => void; onChanged: () => void }) {
  const { L, locale } = useI18n(); const errText = useErrorText(); const staff = useStaff(); const cats = useLoad(() => hr.expenseCategories(), []); const existing = useLoad(() => (claim ? hr.claimLines(claim.id) : Promise.resolve([] as ExpenseLine[])), [claim?.id]);
  const editable = !claim || (claim.status === 'draft' && claim.employee_id === mine);
  const [title, setTitle] = useState(claim?.title ?? ''); const [lines, setLines] = useState<LineForm[] | null>(null); const [err, setErr] = useState<string | null>(null); const [why, setWhy] = useState(''); const [rejecting, setRejecting] = useState(false); const [cur, setCur] = useState(claim);
  const rows: LineForm[] = lines ?? (claim ? (existing.data ?? []).map((l) => ({ description: l.description, amount: filsToInput(l.amount_fils), vat: l.vat_fils ? filsToInput(l.vat_fils) : '', category: l.category_id ?? '', date: l.spent_on, receipt: l.receipt_path })) : [blank()]);
  const setRow = (i: number, p: Partial<LineForm>) => setLines(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const parsed = rows.map((r) => ({ amount: parseAmount(r.amount), vat: r.vat ? parseAmount(r.vat) : 0 }));
  const bad = parsed.some((p) => !p.amount || p.vat === null) || !title.trim();
  const total = parsed.reduce((s, p) => s + (p.amount ?? 0), 0);
  const save = async (thenSubmit: boolean) => { setErr(null); try { const id = await hr.saveClaim(claim?.id ?? null, title, rows.map((r, i) => ({ category_id: r.category || null, spent_on: r.date, description: r.description, amount_fils: parsed[i]!.amount!, vat_fils: parsed[i]!.vat ?? 0, receipt_path: r.receipt }))); if (thenSubmit) await hr.submitClaim(id); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  const decide = async (d: 'approve' | 'reject') => { if (!cur) return; setErr(null); try { await hr.decideClaim(cur.id, d, why, cur.version); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  const canDecide = !!claim && claim.status === 'submitted' && claim.employee_id !== mine; const canPay = !!claim && claim.status === 'approved' && isHr;
  void setCur;
  return (
    <Dialog title={claim ? claim.title : L({ en: 'New expense claim', ar: 'مطالبة مصروفات جديدة' })} size="lg" onClose={onClose} footer={<>
      <Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
      {editable ? <><Button variant="secondary" label={L({ en: 'Save draft', ar: 'حفظ كمسودة' })} onPress={() => void save(false)} disabled={bad} /><Button label={L({ en: 'Submit for approval', ar: 'إرسال للموافقة' })} onPress={() => void save(true)} disabled={bad} testID="claim-submit" /></> : null}
      {canDecide ? <><Button variant="secondary" label={L({ en: 'Decline', ar: 'رفض' })} onPress={() => setRejecting(true)} /><Button label={L({ en: 'Approve', ar: 'موافقة' })} onPress={() => void decide('approve')} testID="claim-approve" /></> : null}
      {canPay ? <Button label={L({ en: 'Mark as reimbursed', ar: 'تحديد كمسدَّدة' })} onPress={async () => { try { await hr.markPaid(claim!.id); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } }} testID="claim-paid" /> : null}</>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      {claim ? <HRow gap={2} wrap><Badge tone={XSTATUS[claim.status].tone} label={L(XSTATUS[claim.status].l)} /><Text tone="text-muted">{staff.name(claim.employee_id, locale === 'ar')}</Text>{claim.decision_note ? <Text>· {claim.decision_note}</Text> : null}</HRow> : null}
      <TextField label={L({ en: 'Title', ar: 'العنوان' })} value={title} onChangeText={setTitle} readOnly={!editable} required />
      {rows.map((r, i) => <View key={i} role="group" aria-label={`${L({ en: 'Line', ar: 'بند' })} ${i + 1}`} style={{ gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(120,130,150,0.25)' }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <View style={{ flexBasis: 220, flexGrow: 2 }}><TextField label={`${L({ en: 'What', ar: 'ماذا' })} ${i + 1}`} value={r.description} onChangeText={(v) => setRow(i, { description: v })} readOnly={!editable} /></View>
          <View style={{ flexBasis: 130 }}><TextField label={`${L({ en: 'Amount (AED)', ar: 'المبلغ (درهم)' })} ${i + 1}`} value={r.amount} onChangeText={(v) => setRow(i, { amount: v })} ltr inputMode="decimal" readOnly={!editable} /></View>
          <View style={{ flexBasis: 130 }}><TextField label={`${L({ en: 'incl. VAT (AED)', ar: 'منها ضريبة (درهم)' })} ${i + 1}`} value={r.vat} onChangeText={(v) => setRow(i, { vat: v })} ltr inputMode="decimal" readOnly={!editable} /></View>
          <View style={{ flexBasis: 150 }}><TextField label={`${L({ en: 'Date', ar: 'التاريخ' })} ${i + 1}`} value={r.date} onChangeText={(v) => setRow(i, { date: v })} ltr readOnly={!editable} /></View>
          <View style={{ flexBasis: 170 }}><Select label={`${L({ en: 'Category', ar: 'الفئة' })} ${i + 1}`} value={r.category} onChange={(v) => setRow(i, { category: v })} disabled={!editable} placeholder="" options={(cats.data ?? []).map((c) => ({ value: c.id, label: L({ en: c.name_en, ar: c.name_ar }) }))} /></View></View>
        {editable && rows.length > 1 ? <HRow><Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove line', ar: 'حذف البند' })} ${i + 1}`} onPress={() => setLines(rows.filter((_, k) => k !== i))} /></HRow> : null}</View>)}
      {editable ? <Button size="sm" variant="secondary" label={L({ en: 'Add a line', ar: 'إضافة بند' })} onPress={() => setLines([...rows, blank()])} /> : null}
      <HRow justify="space-between"><Text variant="h3" level={2}>{L({ en: 'Total', ar: 'الإجمالي' })}</Text><Amount fils={bad && editable ? 0 : claim && !editable ? claim.total_fils : total} variant="h3" /></HRow>
      <Text variant="caption" tone="text-muted">{L({ en: 'Receipts: this demo records a receipt name only. Keep the paper or photo; file upload needs the Node server.', ar: 'الإيصالات: يسجل هذا العرض اسم الإيصال فقط. احتفظ بالورقة أو الصورة؛ رفع الملفات يصل مع تخزين Node server الخاص بك.' })}</Text>
      {rejecting ? <Dialog title={L({ en: 'Decline this claim', ar: 'رفض هذه المطالبة' })} size="sm" onClose={() => setRejecting(false)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setRejecting(false)} /><Button label={L({ en: 'Decline', ar: 'رفض' })} disabled={!why.trim()} onPress={() => void decide('reject')} /></>}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={why} onChangeText={setWhy} required />{claim ? <Attachments parent="hr_expense" id={claim.id} canAdd={claim.employee_id === mine || isHr} /> : <Text variant="caption" tone="text-muted">{L({ en: 'Save the claim as a draft to attach receipts.', ar: 'احفظ المطالبة كمسودة لإرفاق الإيصالات.' })}</Text>}
    </Dialog> : null}
    </Dialog>
  );
}
