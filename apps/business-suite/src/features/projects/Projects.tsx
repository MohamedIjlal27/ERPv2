import { useState } from 'react';
import { View } from 'react-native';
import { filsToInput, parseAmount } from '@/core/money';
import { api, projects, type Project, type ProjectStatus, type TaskStatus } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const PSTATUS: Record<ProjectStatus, { l: Pair; tone: 'neutral' | 'info' | 'success' | 'warning' }> = { planned: { l: { en: 'Planned', ar: 'مخطط' }, tone: 'neutral' }, active: { l: { en: 'Active', ar: 'نشط' }, tone: 'info' }, on_hold: { l: { en: 'On hold', ar: 'متوقف مؤقتًا' }, tone: 'warning' }, done: { l: { en: 'Done', ar: 'منتهٍ' }, tone: 'success' }, cancelled: { l: { en: 'Cancelled', ar: 'ملغي' }, tone: 'neutral' } };
const TSTATUS: Record<TaskStatus, Pair> = { todo: { en: 'To do', ar: 'للتنفيذ' }, doing: { en: 'In progress', ar: 'قيد التنفيذ' }, done: { en: 'Done', ar: 'تم' } };
const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const today = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);

export function Projects() {
  const { L } = useI18n(); const title = L({ en: 'Projects', ar: 'المشاريع' }); const me = useLoad(() => projects.me(), []); const list = useLoad(() => projects.projects(), []); const accounts = useLoad(() => api.list('account').catch(() => []), []); const people = useLoad(() => api.users().catch(() => []), []); const [open, setOpen] = useState<Project | 'new' | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const acct = (id: string | null) => (id ? String(accounts.data?.find((a) => a.id === id)?.name ?? '–') : '–'); const who = (id: string | null) => (id ? people.data?.find((u) => u.id === id)?.name ?? '–' : '–');
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'New project', ar: 'مشروع جديد' })} onPress={() => setOpen('new')} testID="new-project" /> : undefined}>
      <DataTable caption={title} rows={list.data ?? []} rowKey={(p) => p.id} loading={list.loading} onRowPress={setOpen} rowLabel={(p) => `${L({ en: 'Open project', ar: 'فتح المشروع' })} ${p.code}`} empty={<EmptyState title={L({ en: 'No projects yet', ar: 'لا توجد مشاريع بعد' })} />}
        columns={[{ key: 'c', label: '#', render: (p) => <Text style={{ writingDirection: 'ltr' }}>{p.code}</Text>, sort: (p) => p.code }, { key: 'n', label: L({ en: 'Project', ar: 'المشروع' }), primary: true, render: (p) => <Text weight="600">{p.name}</Text> }, { key: 'a', label: L({ en: 'For', ar: 'لـ' }), hideOnPhone: true, render: (p) => <Text>{acct(p.account_id)}</Text> },
          { key: 'o', label: L({ en: 'Owner', ar: 'المسؤول' }), hideOnPhone: true, render: (p) => <Text>{who(p.owner_id)}</Text> }, { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (p) => <Badge tone={PSTATUS[p.status].tone} label={L(PSTATUS[p.status].l)} /> }, { key: 'd', label: L({ en: 'Due', ar: 'الاستحقاق' }), hideOnPhone: true, render: (p) => <Text style={{ writingDirection: 'ltr' }}>{p.due_on ?? '–'}</Text>, sort: (p) => p.due_on ?? '' }]} />
      {open ? <ProjectDialog project={open === 'new' ? null : open} me={me.data} accounts={(accounts.data ?? []).map((a) => ({ value: a.id, label: String(a.name) }))} people={(people.data ?? []).map((u) => ({ value: u.id, label: u.name }))} onClose={() => setOpen(null)} onChanged={() => list.reload()} /> : null}
    </Page>
  );
}

function ProjectDialog({ project, me, accounts, people, onClose, onChanged }: { project: Project | null; me: Awaited<ReturnType<typeof projects.me>> | null; accounts: { value: string; label: string }[]; people: { value: string; label: string }[]; onClose: () => void; onChanged: () => void }) {
  const { L, money } = useI18n(); const errText = useErrorText(); const [tab, setTab] = useState<'details' | 'tasks' | 'time' | 'summary'>(project ? 'tasks' : 'details'); const [err, setErr] = useState<string | null>(null);
  const canEdit = project ? !!me?.canEdit : !!me?.canCreate; const [v, setV] = useState({ name: project?.name ?? '', account: project?.account_id ?? '', owner: project?.owner_id ?? '', status: (project?.status ?? 'planned') as ProjectStatus, start: project?.start_on ?? '', due: project?.due_on ?? '', budget: project?.budget_minutes ? String(project.budget_minutes / 60) : '', rate: project?.hourly_rate_fils != null ? filsToInput(project.hourly_rate_fils) : '', note: project?.note ?? '' });
  const save = async () => { setErr(null); try { await projects.saveProject(project?.id ?? null, { name: v.name, account_id: v.account || null, owner_id: v.owner || null, status: v.status, start_on: v.start || null, due_on: v.due || null, budget_minutes: v.budget ? Math.round(Number(v.budget) * 60) : null, ...(me?.canEdit ? { hourly_rate_fils: v.rate ? parseAmount(v.rate) : null } : {}), note: v.note }, project?.version); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={project ? `${project.code} · ${project.name}` : L({ en: 'New project', ar: 'مشروع جديد' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{canEdit && tab === 'details' ? <Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void save()} disabled={!v.name.trim()} testID="save-project" /> : null}</>}>
      <Stack gap={3}>
        {project ? <Tabs label={L({ en: 'Project', ar: 'المشروع' })} value={tab} onChange={setTab} options={[{ value: 'tasks', label: L({ en: 'Tasks', ar: 'المهام' }) }, { value: 'time', label: L({ en: 'Time', ar: 'الوقت' }) }, { value: 'summary', label: L({ en: 'Summary', ar: 'الملخص' }) }, { value: 'details', label: L({ en: 'Details', ar: 'التفاصيل' }) }]} /> : null}
        {err ? <Banner tone="danger" body={err} /> : null}
        {tab === 'details' ? <Stack gap={3}>
          <TextField label={L({ en: 'Name', ar: 'الاسم' })} value={v.name} onChangeText={(x) => setV({ ...v, name: x })} readOnly={!canEdit} />
          <HRow gap={3} wrap><View style={{ flex: 1, minWidth: 200 }}><Select label={L({ en: 'For account', ar: 'للحساب' })} value={v.account} onChange={(x) => setV({ ...v, account: x })} disabled={!canEdit} placeholder={L({ en: '(none)', ar: '(بدون)' })} options={accounts} /></View><View style={{ flex: 1, minWidth: 200 }}><Select label={L({ en: 'Owner', ar: 'المسؤول' })} value={v.owner} onChange={(x) => setV({ ...v, owner: x })} disabled={!canEdit} placeholder={L({ en: '(me)', ar: '(أنا)' })} options={people} /></View></HRow>
          <Select label={L({ en: 'Status', ar: 'الحالة' })} value={v.status} onChange={(x) => setV({ ...v, status: x as ProjectStatus })} disabled={!canEdit} options={(Object.keys(PSTATUS) as ProjectStatus[]).map((s) => ({ value: s, label: L(PSTATUS[s].l) }))} />
          <HRow gap={3} wrap><View style={{ flex: 1, minWidth: 150 }}><TextField label={L({ en: 'Starts', ar: 'يبدأ' })} value={v.start} onChangeText={(x) => setV({ ...v, start: x })} ltr hint="YYYY-MM-DD" readOnly={!canEdit} /></View><View style={{ flex: 1, minWidth: 150 }}><TextField label={L({ en: 'Due', ar: 'الاستحقاق' })} value={v.due} onChangeText={(x) => setV({ ...v, due: x })} ltr hint="YYYY-MM-DD" readOnly={!canEdit} /></View></HRow>
          <HRow gap={3} wrap><View style={{ flex: 1, minWidth: 150 }}><TextField label={L({ en: 'Budget (hours)', ar: 'الميزانية (ساعات)' })} value={v.budget} onChangeText={(x) => setV({ ...v, budget: x })} ltr inputMode="decimal" readOnly={!canEdit} /></View>{me?.canEdit ? <View style={{ flex: 1, minWidth: 150 }}><TextField label={L({ en: 'Hourly rate (AED)', ar: 'سعر الساعة (درهم)' })} value={v.rate} onChangeText={(x) => setV({ ...v, rate: x })} ltr inputMode="decimal" /></View> : null}</HRow>
          <TextField label={L({ en: 'Note', ar: 'ملاحظة' })} value={v.note} onChangeText={(x) => setV({ ...v, note: x })} multiline readOnly={!canEdit} /></Stack> : null}
        {project && tab === 'tasks' ? <Tasks project={project} me={me} people={people} /> : null}
        {project && tab === 'time' ? <Time project={project} me={me} /> : null}
        {project && tab === 'summary' ? <Summary project={project} people={people} money={money} /> : null}
      </Stack>
    </Dialog>
  );
}

function Tasks({ project, me, people }: { project: Project; me: Awaited<ReturnType<typeof projects.me>> | null; people: { value: string; label: string }[] }) {
  const { L } = useI18n(); const errText = useErrorText(); const tasks = useLoad(() => projects.tasks(project.id), [project.id]); const [title, setTitle] = useState(''); const [who, setWho] = useState(''); const [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); tasks.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Stack gap={2}>{err ? <Banner tone="danger" body={err} /> : null}
      {(tasks.data ?? []).length ? (tasks.data ?? []).map((t) => (
        <HRow key={t.id} gap={2} wrap align="flex-end"><View style={{ flex: 1, minWidth: 200 }}><Text weight="600">{t.title}</Text><Text variant="caption" tone="text-muted">{people.find((p) => p.value === t.assignee_id)?.label ?? L({ en: 'Unassigned', ar: 'غير مسندة' })}</Text></View>
          <View style={{ minWidth: 170 }}><Select label={`${L({ en: 'Status', ar: 'الحالة' })} · ${t.title}`} hideLabel value={t.status} onChange={(s) => void run(() => projects.setTaskStatus(t.id, s as TaskStatus))} options={(Object.keys(TSTATUS) as TaskStatus[]).map((s) => ({ value: s, label: L(TSTATUS[s]) }))} /></View>
          {me?.canEdit ? <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove task', ar: 'حذف المهمة' })} ${t.title}`} onPress={() => void run(() => projects.deleteTask(t.id))} /> : null}</HRow>)) : <Text tone="text-muted">{L({ en: 'No tasks yet.', ar: 'لا توجد مهام بعد.' })}</Text>}
      {me?.canEdit ? <Card style={{ gap: 6 }}><TextField label={L({ en: 'New task', ar: 'مهمة جديدة' })} value={title} onChangeText={setTitle} testID="task-title" /><Select label={L({ en: 'Assign to', ar: 'إسناد إلى' })} value={who} onChange={setWho} placeholder={L({ en: '(nobody yet)', ar: '(لا أحد بعد)' })} options={people} /><HRow><Button size="sm" label={L({ en: 'Add task', ar: 'إضافة مهمة' })} disabled={!title.trim()} onPress={() => void run(async () => { await projects.saveTask(null, { project_id: project.id, title, assignee_id: who || null }); setTitle(''); })} testID="add-task" /></HRow></Card> : null}</Stack>
  );
}

function Time({ project, me }: { project: Project; me: Awaited<ReturnType<typeof projects.me>> | null }) {
  const { L } = useI18n(); const errText = useErrorText(); const time = useLoad(() => projects.time(project.id), [project.id]); const tasks = useLoad(() => projects.tasks(project.id), [project.id]); const people = useLoad(() => api.users().catch(() => []), []);
  const [f, setF] = useState({ date: today(), hours: '1', task: '', note: '', billable: true }); const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); time.reload(); } catch (e) { setErr(errText(e)); } }; const minutes = Math.round(Number(f.hours.replace(',', '.')) * 60); const closed = project.status === 'done' || project.status === 'cancelled';
  return (
    <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
      {me?.canLog && !closed ? <Card style={{ gap: 6 }}><Text variant="h3">{L({ en: 'Record your time', ar: 'سجّل وقتك' })}</Text>
        <HRow gap={3} wrap><View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'Date', ar: 'التاريخ' })} value={f.date} onChangeText={(x) => setF({ ...f, date: x })} ltr hint="YYYY-MM-DD" /></View><View style={{ flex: 1, minWidth: 110 }}><TextField label={L({ en: 'Hours', ar: 'الساعات' })} value={f.hours} onChangeText={(x) => setF({ ...f, hours: x })} ltr inputMode="decimal" testID="time-hours" /></View></HRow>
        <Select label={L({ en: 'Task (optional)', ar: 'المهمة (اختياري)' })} value={f.task} onChange={(x) => setF({ ...f, task: x })} placeholder={L({ en: '(none)', ar: '(بدون)' })} options={(tasks.data ?? []).map((t) => ({ value: t.id, label: t.title }))} /><TextField label={L({ en: 'What you did', ar: 'ما قمت به' })} value={f.note} onChangeText={(x) => setF({ ...f, note: x })} /><Checkbox label={L({ en: 'Billable', ar: 'قابل للفوترة' })} checked={f.billable} onChange={(x) => setF({ ...f, billable: x })} />
        <HRow><Button size="sm" label={L({ en: 'Add time', ar: 'إضافة الوقت' })} disabled={!(minutes >= 1)} onPress={() => void run(() => projects.logTime(project.id, f.task || null, f.date, minutes, f.note, f.billable))} testID="log-time" /></HRow></Card> : closed ? <Banner tone="info" body={L({ en: 'This project is closed: no more time can be recorded.', ar: 'هذا المشروع مغلق: لا يمكن تسجيل وقت إضافي.' })} /> : null}
      <DataTable caption={L({ en: 'Time', ar: 'الوقت' })} rows={time.data ?? []} rowKey={(e) => e.id} loading={time.loading} empty={<Text tone="text-muted">{L({ en: 'No time recorded.', ar: 'لا يوجد وقت مسجل.' })}</Text>}
        columns={[{ key: 'd', label: L({ en: 'Date', ar: 'التاريخ' }), render: (e) => <Text style={{ writingDirection: 'ltr' }}>{e.work_date}</Text> }, { key: 'u', label: L({ en: 'Person', ar: 'الشخص' }), render: (e) => <Text>{people.data?.find((u) => u.id === e.user_id)?.name ?? '–'}</Text> }, { key: 'h', label: L({ en: 'Hours', ar: 'الساعات' }), align: 'end', render: (e) => <Text style={{ writingDirection: 'ltr' }}>{hm(e.minutes)}</Text> },
          { key: 'n', label: L({ en: 'Note', ar: 'ملاحظة' }), hideOnPhone: true, render: (e) => <Text>{e.note}{e.billable ? '' : ` (${L({ en: 'not billable', ar: 'غير قابل للفوترة' })})`}</Text> }, { key: 'x', label: '', render: (e) => <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove time entry', ar: 'حذف تسجيل الوقت' })} ${e.work_date}`} onPress={() => void run(() => projects.deleteTime(e.id))} /> }]} /></Stack>
  );
}

function Summary({ project, people, money }: { project: Project; people: { value: string; label: string }[]; money: (n: number) => string }) {
  const { L } = useI18n(); const s = useLoad(() => projects.summary(project.id), [project.id]); const d = s.data; const pct = d?.budget_minutes ? Math.round((d.minutes / d.budget_minutes) * 100) : null;
  return d ? (
    <Stack gap={2}><Card style={{ gap: 4 }}>
      <HRow justify="space-between"><Text>{L({ en: 'Time recorded', ar: 'الوقت المسجل' })}</Text><Text weight="600">{hm(d.minutes)}</Text></HRow>
      <HRow justify="space-between"><Text>{L({ en: 'Billable time', ar: 'الوقت القابل للفوترة' })}</Text><Text weight="600">{hm(d.billable_minutes)}</Text></HRow>
      {d.budget_minutes ? <HRow justify="space-between"><Text>{L({ en: 'Budget used', ar: 'المستهلك من الميزانية' })}</Text><Text weight="600" tone={pct! > 100 ? 'danger' : 'text'}>{pct}% ({hm(d.minutes)} / {hm(d.budget_minutes)})</Text></HRow> : null}
      <HRow justify="space-between"><Text>{L({ en: 'Tasks done', ar: 'المهام المنجزة' })}</Text><Text weight="600">{d.tasks_done} / {d.tasks}</Text></HRow>
      {d.billable_fils != null ? <HRow justify="space-between"><Text variant="h3">{L({ en: 'Can be billed', ar: 'يمكن فوترته' })}</Text><Amount fils={d.billable_fils} variant="h3" /></HRow> : null}</Card>
      {d.by_person.length ? <Card style={{ gap: 4 }}><Text variant="h3">{L({ en: 'By person', ar: 'حسب الشخص' })}</Text>{d.by_person.map((b) => <HRow key={b.user_id} justify="space-between"><Text>{people.find((p) => p.value === b.user_id)?.label ?? '–'}</Text><Text>{hm(b.minutes)}</Text></HRow>)}</Card> : null}
      <Text variant="caption" tone="text-muted">{L({ en: 'The billable value is time marked billable multiplied by the hourly rate. It is a figure to build an invoice from, not an invoice.', ar: 'القيمة القابلة للفوترة هي الوقت المحدد كقابل للفوترة مضروبًا في سعر الساعة. هي رقم لبناء الفاتورة وليست فاتورة.' })}</Text>{void money}</Stack>
  ) : <Text tone="text-muted">…</Text>;
}
