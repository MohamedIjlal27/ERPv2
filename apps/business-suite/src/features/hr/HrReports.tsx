import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { dubaiDate } from '@kit/dates';
import { toCsv } from '@/core/csv';
import { attendanceReport, expiryBands, headcountReport, leaveUsageReport, movementsReport, recruitmentReport } from '@/core/hrReports';
import { hr } from '@/data';
import { useI18n } from '@/i18n';
import { BarChart, Banner, Button, Card, DataTable, DeniedState, Row as HRow, Stack, Tabs, Text, TextField } from '@/ui';
import { download, Page, useLoad } from '../common';
import { DOC_LABEL, Ltr, useStaff } from './Hr1';

type Tab = 'headcount' | 'movements' | 'leave' | 'attendance' | 'recruitment' | 'expiry';
const safe = <T,>(f: () => Promise<T>, fallback: T) => f().catch(() => fallback);

/** Reports about people. They are built from the records the signed-in person may already see, so a manager's numbers cover their team and HR's cover everyone. Attendance is shown by department, never by person. */
export function HrReports() {
  const { L, locale } = useI18n(); const staff = useStaff(); const title = L({ en: 'People reports', ar: 'تقارير الموظفين' }); const today = dubaiDate(new Date());
  const [tab, setTab] = useState<Tab>('headcount'); const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`); const [to, setTo] = useState(today);
  const data = useLoad(async () => {
    const [emps, depts, reqs, types, att, apps, stages, exp] = await Promise.all([safe(() => hr.employees(), []), safe(() => hr.departments(), []), safe(() => hr.leaveRequests(), []), safe(() => hr.leaveTypes(true), []), safe(() => hr.attendance(), []), safe(() => hr.applications(), []), safe(() => hr.stages(), []), safe(() => hr.expiryOverview(), [])]);
    return { emps, depts, reqs, types, att, apps, stages, exp };
  }, []);
  const d = data.data; const okRange = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  const rep = useMemo(() => {
    if (!d || !okRange) return null; const hire = Object.fromEntries(d.emps.map((e) => [e.id, e.hire_date]));
    return { head: headcountReport(d.emps, d.depts), mov: movementsReport(d.emps, from, to), leave: leaveUsageReport(d.reqs, d.types, d.emps, d.depts, from, to), att: attendanceReport(d.att, d.emps, d.depts, from, to, (iso) => dubaiDate(new Date(iso))), rec: recruitmentReport(d.apps, hire, d.stages, from, to), exp: expiryBands(d.exp) };
  }, [d, from, to, okRange]);
  if (staff.me && !staff.me.employeeId && !staff.me.isHr) return <Page title={title}><DeniedState /></Page>;
  const name = (en: string, ar?: string) => (locale === 'ar' && ar ? ar : en);
  const csv = (file: string, rows: unknown[][]) => <Button size="sm" variant="secondary" label={L({ en: 'Download CSV', ar: 'تنزيل CSV' })} onPress={() => download(`${file}-${from}-${to}.csv`, toCsv(rows))} testID={`csv-${file}`} />;
  const tabs: { value: Tab; label: string }[] = [{ value: 'headcount', label: L({ en: 'Headcount', ar: 'العدد' }) }, { value: 'movements', label: L({ en: 'Hires and leavers', ar: 'التعيين والمغادرة' }) }, { value: 'leave', label: L({ en: 'Leave', ar: 'الإجازات' }) }, { value: 'attendance', label: L({ en: 'Attendance', ar: 'الحضور' }) },
    ...(staff.me?.canRecruit ? [{ value: 'recruitment' as const, label: L({ en: 'Recruitment', ar: 'التوظيف' }) }] : []), ...(staff.me?.isHr ? [{ value: 'expiry' as const, label: L({ en: 'Documents expiring', ar: 'المستندات المنتهية' }) }] : [])];
  return (
    <Page title={title}>
      <Banner tone="info" body={staff.me?.isHr ? L({ en: 'These reports cover everyone in the company.', ar: 'تغطي هذه التقارير كل من في الشركة.' }) : L({ en: 'These reports cover you and the people who report to you.', ar: 'تغطيك هذه التقارير ومن يتبعون لك.' })} />
      <Card><HRow gap={3} wrap align="flex-end"><View style={{ flexBasis: 170 }}><TextField label={L({ en: 'From', ar: 'من' })} value={from} onChangeText={setFrom} ltr hint="YYYY-MM-DD" /></View><View style={{ flexBasis: 170 }}><TextField label={L({ en: 'To', ar: 'إلى' })} value={to} onChangeText={setTo} ltr hint="YYYY-MM-DD" /></View>
        {!okRange ? <Text tone="danger">{L({ en: 'Check the dates.', ar: 'تحقق من التواريخ.' })}</Text> : null}</HRow><Text variant="caption" tone="text-muted">{L({ en: 'The range applies to every tab except Headcount and Documents expiring, which show today.', ar: 'ينطبق النطاق على كل التبويبات عدا العدد والمستندات المنتهية فهي تعرض اليوم.' })}</Text></Card>
      <Tabs label={title} value={tab} onChange={setTab} options={tabs} />
      {rep ? (
        tab === 'headcount' ? <Stack gap={3}><BarChart title={L({ en: 'People by department', ar: 'الموظفون حسب القسم' })} data={rep.head.rows.map((r) => ({ label: name(r.department, r.department_ar), value: r.total_now }))} />
          <DataTable caption={L({ en: 'Headcount', ar: 'العدد' })} rows={rep.head.rows} rowKey={(r) => r.department} columns={[{ key: 'd', label: L({ en: 'Department', ar: 'القسم' }), primary: true, render: (r) => <Text weight="600">{name(r.department, r.department_ar)}</Text> }, { key: 'a', label: L({ en: 'Active', ar: 'نشط' }), align: 'end', render: (r) => <Ltr>{r.active}</Ltr> }, { key: 'p', label: L({ en: 'Probation', ar: 'تجربة' }), align: 'end', hideOnPhone: true, render: (r) => <Ltr>{r.probation}</Ltr> }, { key: 'o', label: L({ en: 'On leave', ar: 'في إجازة' }), align: 'end', hideOnPhone: true, render: (r) => <Ltr>{r.on_leave}</Ltr> }, { key: 't', label: L({ en: 'Total now', ar: 'الإجمالي الآن' }), align: 'end', render: (r) => <Ltr weight="600">{r.total_now}</Ltr> }]} />
          <HRow justify="space-between" wrap><Text weight="600">{L({ en: 'Total', ar: 'الإجمالي' })}: <Ltr>{rep.head.total_now}</Ltr></Text>{csv('headcount', [['department', 'active', 'probation', 'on_leave', 'left', 'total_now'], ...rep.head.rows.map((r) => [r.department, r.active, r.probation, r.on_leave, r.left, r.total_now])])}</HRow></Stack>
        : tab === 'movements' ? <Stack gap={3}><HRow gap={4} wrap><Text>{L({ en: 'Hires', ar: 'التعيينات' })}: <Ltr weight="600">{rep.mov.hires}</Ltr></Text><Text>{L({ en: 'Leavers', ar: 'المغادرون' })}: <Ltr weight="600">{rep.mov.leavers}</Ltr></Text><Text>{L({ en: 'Headcount', ar: 'العدد' })}: <Ltr>{rep.mov.start_headcount} → {rep.mov.end_headcount}</Ltr></Text><Text>{L({ en: 'Turnover', ar: 'معدل الدوران' })}: <Ltr weight="600">{rep.mov.turnover_pct === null ? '–' : `${rep.mov.turnover_pct}%`}</Ltr></Text></HRow>
          <BarChart title={L({ en: 'Hires by month', ar: 'التعيينات حسب الشهر' })} data={rep.mov.months.map((m) => ({ label: m.month, value: m.hires }))} /><BarChart title={L({ en: 'Leavers by month', ar: 'المغادرون حسب الشهر' })} data={rep.mov.months.map((m) => ({ label: m.month, value: m.leavers }))} />
          <HRow justify="flex-end">{csv('movements', [['month', 'hires', 'leavers'], ...rep.mov.months.map((m) => [m.month, m.hires, m.leavers])])}</HRow></Stack>
        : tab === 'leave' ? <Stack gap={3}><Text>{L({ en: 'Approved leave that starts in the range', ar: 'الإجازات المعتمدة التي تبدأ ضمن النطاق' })}: <Ltr weight="600">{rep.leave.days}</Ltr> {L({ en: 'days in', ar: 'يوم في' })} <Ltr>{rep.leave.requests}</Ltr> {L({ en: 'requests', ar: 'طلب' })}</Text>
          <DataTable caption={L({ en: 'Leave taken', ar: 'الإجازات المأخوذة' })} rows={rep.leave.rows} rowKey={(r) => `${r.type}|${r.department}`} empty={L({ en: 'No approved leave in this range.', ar: 'لا إجازات معتمدة في هذا النطاق.' })} columns={[{ key: 't', label: L({ en: 'Type', ar: 'النوع' }), primary: true, render: (r) => <Text weight="600">{name(r.type, r.type_ar)}</Text> }, { key: 'd', label: L({ en: 'Department', ar: 'القسم' }), render: (r) => <Text>{r.department}</Text> }, { key: 'r', label: L({ en: 'Requests', ar: 'الطلبات' }), align: 'end', hideOnPhone: true, render: (r) => <Ltr>{r.requests}</Ltr> }, { key: 'n', label: L({ en: 'Days', ar: 'الأيام' }), align: 'end', render: (r) => <Ltr weight="600">{r.days}</Ltr> }]} />
          <HRow justify="flex-end">{csv('leave', [['type', 'department', 'requests', 'days'], ...rep.leave.rows.map((r) => [r.type, r.department, r.requests, r.days])])}</HRow></Stack>
        : tab === 'attendance' ? <Stack gap={3}><Text>{L({ en: 'Hours worked (closed check-ins)', ar: 'ساعات العمل (تسجيلات مغلقة)' })}: <Ltr weight="600">{rep.att.hours}</Ltr></Text>
          <DataTable caption={L({ en: 'Attendance by department', ar: 'الحضور حسب القسم' })} rows={rep.att.rows} rowKey={(r) => r.department} empty={L({ en: 'No attendance in this range.', ar: 'لا حضور في هذا النطاق.' })} columns={[{ key: 'd', label: L({ en: 'Department', ar: 'القسم' }), primary: true, render: (r) => <Text weight="600">{r.department}</Text> }, { key: 'p', label: L({ en: 'People', ar: 'الأشخاص' }), align: 'end', hideOnPhone: true, render: (r) => <Ltr>{r.people}</Ltr> }, { key: 'h', label: L({ en: 'Hours', ar: 'الساعات' }), align: 'end', render: (r) => <Ltr weight="600">{r.hours}</Ltr> }, { key: 'a', label: L({ en: 'Average a day', ar: 'المتوسط يوميًا' }), align: 'end', render: (r) => <Ltr>{r.avg_hours_per_day}</Ltr> }]} />
          <HRow justify="flex-end">{csv('attendance', [['department', 'people', 'days', 'hours', 'avg_hours_per_day'], ...rep.att.rows.map((r) => [r.department, r.people, r.days, r.hours, r.avg_hours_per_day])])}</HRow></Stack>
        : tab === 'recruitment' ? <Stack gap={3}><Text>{L({ en: 'Applications', ar: 'الطلبات' })}: <Ltr weight="600">{rep.rec.applications}</Ltr> · {L({ en: 'Hired', ar: 'تم تعيينهم' })}: <Ltr weight="600">{rep.rec.hired}</Ltr> · {L({ en: 'Average days to hire', ar: 'متوسط أيام التعيين' })}: <Ltr weight="600">{rep.rec.avg_days_to_hire ?? '–'}</Ltr></Text>
          <BarChart title={L({ en: 'Applications by stage now', ar: 'الطلبات حسب المرحلة الآن' })} data={rep.rec.rows.map((r) => ({ label: name(r.stage, r.stage_ar), value: r.applications }))} /><HRow justify="flex-end">{csv('recruitment', [['stage', 'applications'], ...rep.rec.rows.map((r) => [r.stage, r.applications])])}</HRow></Stack>
        : <Stack gap={3}><DataTable caption={L({ en: 'Documents by time left', ar: 'المستندات حسب المدة المتبقية' })} rows={rep.exp} rowKey={(r) => r.doc} empty={L({ en: 'No document dates recorded.', ar: 'لا تواريخ مستندات مسجلة.' })} columns={[{ key: 'd', label: L({ en: 'Document', ar: 'المستند' }), primary: true, render: (r) => <Text weight="600">{DOC_LABEL[r.doc as keyof typeof DOC_LABEL] ? L(DOC_LABEL[r.doc as keyof typeof DOC_LABEL]) : r.doc}</Text> }, { key: 'e', label: L({ en: 'Expired', ar: 'منتهية' }), align: 'end', render: (r) => <Ltr weight="600">{r.expired}</Ltr> }, { key: '30', label: '≤ 30', align: 'end', render: (r) => <Ltr>{r.within30}</Ltr> }, { key: '60', label: '31–60', align: 'end', hideOnPhone: true, render: (r) => <Ltr>{r.within60}</Ltr> }, { key: '90', label: '61–90', align: 'end', hideOnPhone: true, render: (r) => <Ltr>{r.within90}</Ltr> }]} />
          <Text variant="caption" tone="text-muted">{L({ en: 'Counts only. Names and dates are on the Documents and expiry page.', ar: 'أعداد فقط. الأسماء والتواريخ في صفحة المستندات والانتهاء.' })}</Text><HRow justify="flex-end">{csv('expiring-documents', [['document', 'expired', 'within_30', 'within_60', 'within_90'], ...rep.exp.map((r) => [r.doc, r.expired, r.within30, r.within60, r.within90])])}</HRow></Stack>
      ) : <Text tone="text-muted">…</Text>}
    </Page>
  );
}
