import { useMemo, useState } from 'react';
import { Linking, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { addDays, dubaiDate, quarterOf } from '@kit/dates';
import type { ForecastRow } from '@/core/forecast';
import { toCsv } from '@/core/csv';
import { REPORT_FIELDS, type Filter, type Op, type ReportDef, type ReportResult } from '@/core/reports';
import { api, ApiError, extras, type Row } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, Badge, Banner, BarChart, Button, Card, Checkbox, DataTable, Row as HRow, Select, Skeleton, Stack, Text, TextField, type Column } from '@/ui';
import { download, Page, useErrorText, useLoad, useLookups } from '../common';
import { useSession } from '../session';
import { bandTone } from './RecordList';

const Stat = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => <Card style={{ flexGrow: 1, flexBasis: 200, gap: 4 }}><Text variant="caption" tone="text-muted">{label}</Text>{children}{hint ? <Text variant="caption" tone="text-muted">{hint}</Text> : null}</Card>;

export function Home() {
  const { L, money } = useI18n(); const { session } = useSession(); const lk = useLookups();
  const opps = useLoad(() => api.list('opportunity').catch(() => []), []); const leads = useLoad(() => api.list('lead').catch(() => []), []); const acts = useLoad(() => api.list('activity').catch(() => []), []);
  const today = dubaiDate(); const quarter = quarterOf(today);
  const open = (opps.data ?? []).filter((o) => !o.is_closed); const moneyOk = open.every((o) => 'amount' in o);
  const won = (opps.data ?? []).filter((o) => o.is_won && quarterOf(String(o.close_date)) === quarter);
  const tasks = (acts.data ?? []).filter((a) => !a.done_at && a.owner_id === session?.user.id && (!a.due_date || String(a.due_date) <= addDays(today, 2))).sort((a, b) => String(a.due_date ?? '9').localeCompare(String(b.due_date ?? '9')));
  const hot = [...(leads.data ?? [])].filter((l) => l.status !== 'converted').sort((a, b) => (typeof b.score === 'number' ? b.score : -1) - (typeof a.score === 'number' ? a.score : -1)).slice(0, 5);
  const closing = open.filter((o) => String(o.close_date) <= addDays(today, 21)).sort((a, b) => String(a.close_date).localeCompare(String(b.close_date))).slice(0, 5);
  return (
    <Page title={L({ en: `Hello, ${session?.user.name ?? ''}`, ar: `مرحبًا، ${session?.user.name ?? ''}` })}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Stat label={L({ en: 'Open pipeline', ar: 'المسار المفتوح' })} hint={L({ en: `${open.length} open deals`, ar: `${open.length} صفقات مفتوحة` })}>{moneyOk ? <Text variant="h1">{money(open.reduce((s, o) => s + (o.amount as number), 0))}</Text> : <Text variant="h3" tone="text-muted">{L({ en: 'Amounts are hidden for your role', ar: 'المبالغ مخفية لدورك' })}</Text>}</Stat>
        <Stat label={L({ en: `Won in ${quarter}`, ar: `المحقق في ${quarter}` })} hint={L({ en: `${won.length} deals`, ar: `${won.length} صفقات` })}>{won.every((o) => 'amount' in o) ? <Text variant="h1">{money(won.reduce((s, o) => s + (o.amount as number), 0))}</Text> : <Text variant="h3" tone="text-muted">–</Text>}</Stat>
        <Stat label={L({ en: 'Tasks due soon', ar: 'مهام قريبة الاستحقاق' })} hint={L({ en: 'yours, open', ar: 'خاصة بك، مفتوحة' })}><Text variant="h1">{tasks.length}</Text></Stat>
        <Stat label={L({ en: 'New leads', ar: 'عملاء محتملون جدد' })}><Text variant="h1">{(leads.data ?? []).filter((l) => l.status === 'new').length}</Text></Stat>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        <Card style={{ flexGrow: 1, flexBasis: 320, gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'My tasks', ar: 'مهامي' })}</Text>
          {tasks.length ? tasks.slice(0, 6).map((a) => <HRow key={a.id} justify="space-between" gap={2}><Text style={{ flex: 1 }}>{String(a.subject)}</Text><Badge tone={a.due_date && String(a.due_date) < today ? 'danger' : 'warning'} label={a.due_date ? String(a.due_date) : L({ en: 'Open', ar: 'مفتوح' })} /></HRow>) : <Text tone="text-muted">{L({ en: 'Nothing due. Nice.', ar: 'لا شيء مستحق.' })}</Text>}
          <Link href="/crm/today"><Text tone="accent">{L({ en: 'Open Today', ar: 'فتح اليوم' })}</Text></Link></Card>
        <Card style={{ flexGrow: 1, flexBasis: 320, gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Leads to work', ar: 'عملاء محتملون للمتابعة' })}</Text>
          {hot.length ? hot.map((l) => <Link key={l.id} href={`/crm/leads/${l.id}` as never}><HRow justify="space-between" gap={2}><Text tone="accent" weight="600">{[l.first_name, l.last_name].filter(Boolean).join(' ')} · {String(l.company_name)}</Text>{typeof l.score === 'number' ? <Badge label={String(l.score)} tone={bandTone(l.score)} /> : null}</HRow></Link>) : <Text tone="text-muted">{L({ en: 'No leads yet.', ar: 'لا عملاء محتملون بعد.' })}</Text>}</Card>
        <Card style={{ flexGrow: 1, flexBasis: 320, gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Deals closing soon', ar: 'صفقات قريبة الإغلاق' })}</Text>
          {closing.length ? closing.map((o) => <Link key={o.id} href={`/crm/opportunities/${o.id}` as never}><HRow justify="space-between" gap={2}><Text tone="accent" weight="600" style={{ flex: 1 }}>{String(o.name)}</Text><Text variant="caption" tone="text-muted" style={{ writingDirection: 'ltr' }}>{String(o.close_date)}</Text></HRow></Link>) : <Text tone="text-muted">{L({ en: 'No open deals closing in the next three weeks.', ar: 'لا صفقات مفتوحة تُغلق خلال ثلاثة أسابيع.' })}</Text>}</Card>
      </View>
      {lk.loaded ? null : <Skeleton height={8} />}
    </Page>
  );
}

export function Today() {
  const { L } = useI18n(); const { session } = useSession(); const errText = useErrorText(); const [err, setErr] = useState<string | null>(null);
  const acts = useLoad(() => api.list('activity').catch(() => []), []); const leads = useLoad(() => api.list('lead').catch(() => []), []);
  const today = dubaiDate();
  const mine = (acts.data ?? []).filter((a) => !a.done_at && a.owner_id === session?.user.id && (!a.due_date || String(a.due_date) <= today));
  const done = async (a: Row) => { try { await api.update('activity', a.id, { done_at: new Date().toISOString() }, a.version); } catch (e) { setErr(errText(e)); } };
  const wa = (n: string) => `https://wa.me/${n.replace(/\D/g, '').replace(/^0/, '971')}`;
  return (
    <Page title={L({ en: 'Today', ar: 'اليوم' })} narrow>
      {err ? <Banner tone="danger" body={err} /> : null}
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Due today and overdue', ar: 'مستحق اليوم ومتأخر' })}</Text>
        {mine.length ? mine.map((a) => <HRow key={a.id} justify="space-between" gap={2} wrap><View style={{ flex: 1, minWidth: 160 }}><Text weight="600">{String(a.subject)}</Text><Text variant="caption" tone="text-muted">{String(a.due_date ?? '')} · {String(a.kind)}</Text></View><Button size="sm" variant="secondary" label={L({ en: 'Done', ar: 'تم' })} accessibilityLabel={`${L({ en: 'Mark done', ar: 'تم' })}: ${String(a.subject)}`} onPress={() => done(a)} /></HRow>) : <Text tone="text-muted">{L({ en: 'You are all caught up.', ar: 'لقد أنجزت كل شيء.' })}</Text>}</Card>
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Call or message a lead', ar: 'اتصل أو راسل عميلًا محتملًا' })}</Text>
        {(leads.data ?? []).filter((l) => l.status !== 'converted' && (l.mobile || l.phone)).slice(0, 6).map((l) => { const n = String(l.mobile || l.phone); return (
          <HRow key={l.id} justify="space-between" gap={2} wrap><Link href={`/crm/leads/${l.id}` as never}><Text tone="accent" weight="600">{[l.first_name, l.last_name].filter(Boolean).join(' ')}</Text></Link>
            <HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Call', ar: 'اتصال' })} accessibilityLabel={`${L({ en: 'Call', ar: 'اتصال' })} ${String(l.first_name)} ${String(l.last_name)}`} onPress={() => void Linking.openURL(`tel:${n}`)} /><Button size="sm" variant="secondary" label="WhatsApp" accessibilityLabel={`WhatsApp ${String(l.first_name)} ${String(l.last_name)}`} onPress={() => void Linking.openURL(wa(n))} /></HRow></HRow>); })}
        <Text variant="caption" tone="text-muted">{L({ en: 'Opens your phone or WhatsApp. Log the call on the lead afterwards.', ar: 'يفتح هاتفك أو واتساب. سجّل المكالمة على العميل بعد ذلك.' })}</Text></Card>
    </Page>
  );
}

/** A manager's override on top of the computed forecast, with the reason kept. Administrators and managers of that person may add one; nobody changes their own number. */
function ForecastAdjust({ period, rows }: { period: string; rows: ForecastRow[] }) {
  const { L, money, dateTime } = useI18n(); const lk = useLookups(); const errText = useErrorText(); const { session } = useSession();
  const hist = useLoad(() => extras.forecastAdjustments(period).catch(() => []), [period]); const [user, setUser] = useState(''); const [amount, setAmount] = useState(''); const [why, setWhy] = useState(''); const [err, setErr] = useState<string | null>(null);
  const total = (uid: string) => (hist.data ?? []).filter((h) => h.user_id === uid).reduce((n, h) => n + h.delta_fils, 0);
  const fils = Math.round(Number(amount) * 100); const ok = !!user && Number.isFinite(fils) && fils !== 0 && why.trim().length >= 3;
  const save = async () => { setErr(null); try { await extras.forecastAdjust(user, period, fils, why); setAmount(''); setWhy(''); hist.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Card style={{ gap: 10 }}>
      <Text variant="h3" level={2}>{L({ en: 'Manager adjustments', ar: 'تعديلات المدير' })}</Text>
      <Text tone="text-muted">{L({ en: 'Add or take away an amount from a person\'s projected number, with a reason. The computed numbers above never change; the adjusted number is shown here.', ar: 'أضف مبلغًا إلى رقم الشخص المتوقع أو اطرحه مع ذكر السبب. لا تتغير الأرقام المحسوبة أعلاه؛ يظهر الرقم المعدّل هنا.' })}</Text>
      {err ? <Banner tone="danger" body={err} /> : null}
      {session?.isAdmin || session?.canManageAccess ? <HRow gap={3} wrap align="flex-end">
        <View style={{ flexBasis: 200 }}><Select label={L({ en: 'Person', ar: 'الشخص' })} value={user} onChange={setUser} options={rows.map((r) => ({ value: r.user_id, label: lk.user(r.user_id) }))} placeholder="" /></View>
        <View style={{ flexBasis: 140 }}><TextField label={L({ en: 'Amount (AED, + or -)', ar: 'المبلغ (درهم، + أو -)' })} value={amount} onChangeText={setAmount} ltr inputMode="decimal" testID="fa-amount" /></View>
        <View style={{ flexGrow: 1, flexBasis: 220 }}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={why} onChangeText={setWhy} testID="fa-reason" /></View>
        <Button label={L({ en: 'Save adjustment', ar: 'حفظ التعديل' })} onPress={save} disabled={!ok} testID="fa-save" />
      </HRow> : null}
      {(hist.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No adjustments for this period.', ar: 'لا توجد تعديلات لهذه الفترة.' })}</Text> : (
        <Stack gap={2}>{rows.filter((r) => total(r.user_id) !== 0).map((r) => <HRow key={r.user_id} gap={3} wrap><Text weight="600">{lk.user(r.user_id)}</Text><Text>{money(r.projected)} → <Text weight="600">{money(r.projected + total(r.user_id))}</Text></Text><Badge tone={total(r.user_id) > 0 ? 'success' : 'warning'} label={`${total(r.user_id) > 0 ? '+' : ''}${money(total(r.user_id))}`} /></HRow>)}
          {(hist.data ?? []).map((h) => <Text key={h.id} variant="caption" tone="text-muted">{dateTime(h.at)} · {lk.user(h.user_id)} · {money(h.delta_fils)} · {h.reason}</Text>)}</Stack>)}
    </Card>
  );
}

export function Forecast() {
  const { L, money, locale } = useI18n(); const lk = useLookups(); const errText = useErrorText();
  const now = dubaiDate(); const q0 = quarterOf(now); const q1 = quarterOf(addDays(now, 92));
  const [period, setPeriod] = useState(q0);
  const f = useLoad(() => api.forecast(period), [period]);
  const cols: Column<ForecastRow>[] = [
    { key: 'who', label: L({ en: 'Person', ar: 'الشخص' }), render: (r) => <Text weight="600">{lk.user(r.user_id)}</Text>, sort: (r) => lk.user(r.user_id) },
    { key: 'closed', label: L({ en: 'Closed', ar: 'مغلقة' }), align: 'end', render: (r) => <Text>{money(r.team.closed)}</Text>, sort: (r) => r.team.closed },
    { key: 'commit', label: L({ en: 'Commit', ar: 'ملتزم بها' }), align: 'end', render: (r) => <Text>{money(r.team.commit)}</Text>, sort: (r) => r.team.commit },
    { key: 'best', label: L({ en: 'Best case', ar: 'أفضل سيناريو' }), align: 'end', hideOnPhone: true, render: (r) => <Text>{money(r.team.best_case)}</Text> },
    { key: 'pipe', label: L({ en: 'Pipeline', ar: 'المسار' }), align: 'end', hideOnPhone: true, render: (r) => <Text>{money(r.team.pipeline)}</Text> },
    { key: 'quota', label: L({ en: 'Quota', ar: 'الحصة' }), align: 'end', hideOnPhone: true, render: (r) => <Text>{r.team_quota ? money(r.team_quota) : '–'}</Text> },
    { key: 'att', label: L({ en: 'Attainment', ar: 'نسبة التحقيق' }), align: 'end', render: (r) => r.attainment_bp === null ? <Text tone="text-muted">–</Text> : <Badge tone={r.attainment_bp >= 10000 ? 'success' : r.attainment_bp >= 5000 ? 'warning' : 'neutral'} label={`${(r.attainment_bp / 100).toFixed(0)}%`} />, sort: (r) => r.attainment_bp },
  ];
  const months = [0, 1, 2].map((i) => { const [y, m] = now.split('-').map(Number); const t = (m! - 1) + i; return `${y! + Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; });
  return (
    <Page title={L({ en: 'Forecast', ar: 'التوقعات' })}>
      <Card><HRow gap={3} wrap align="flex-end"><View style={{ flexBasis: 260 }}><Select label={L({ en: 'Period', ar: 'الفترة' })} value={period} onChange={setPeriod} options={[{ value: q0, label: `${L({ en: 'This quarter', ar: 'هذا الربع' })} (${q0})` }, { value: q1, label: `${L({ en: 'Next quarter', ar: 'الربع القادم' })} (${q1})` }, ...months.map((m) => ({ value: m, label: m }))]} /></View></HRow></Card>
      <Text tone="text-muted">{L({ en: 'Each row shows the person together with everyone below them in the team. Closed = won. Commit and best case come from the stage of each deal. Lost deals never count.', ar: 'يعرض كل صف الشخص مع جميع من هم تحته في الفريق. المغلقة = المحققة. يأتي الالتزام وأفضل سيناريو من مرحلة كل صفقة. الصفقات الخاسرة لا تُحتسب.' })}</Text>
      {f.error ? <Banner tone={f.error === 'FORBIDDEN_FIELD' ? 'warning' : 'danger'} body={f.error === 'FORBIDDEN_FIELD' ? L({ en: 'The forecast needs access to deal amounts, which your role does not have.', ar: 'يحتاج التوقع إلى الوصول إلى مبالغ الصفقات وهو غير متاح لدورك.' }) : errText(new ApiError(f.error))} /> : <DataTable caption={L({ en: 'Forecast', ar: 'التوقعات' })} columns={cols} rows={f.data ?? []} rowKey={(r) => r.user_id} loading={f.loading} />}
      {f.data ? <ForecastAdjust period={period} rows={f.data} /> : null}
      <Text variant="caption" tone="text-muted">{locale === 'ar' ? 'هذه حسابات بسيطة بلا نماذج تنبؤ.' : 'Plain arithmetic on your deals, with no prediction model.'}</Text>
    </Page>
  );
}

const OPS: { value: Op; label: { en: string; ar: string } }[] = [{ value: 'eq', label: { en: 'equals', ar: 'يساوي' } }, { value: 'neq', label: { en: 'is not', ar: 'لا يساوي' } }, { value: 'gt', label: { en: 'greater than', ar: 'أكبر من' } }, { value: 'lt', label: { en: 'less than', ar: 'أقل من' } }, { value: 'contains', label: { en: 'contains', ar: 'يحتوي' } }, { value: 'empty', label: { en: 'is empty', ar: 'فارغ' } }, { value: 'notempty', label: { en: 'is not empty', ar: 'غير فارغ' } }];
const FIELD_LABEL = (f: string) => f.replace(/_/g, ' ');

export function Reports() {
  const { L, money } = useI18n(); const errText = useErrorText(); const { session } = useSession();
  const saved = useLoad(() => api.reports(), []); const subs = useLoad(() => api.reportSubscriptions().catch(() => []), []);
  const [object, setObject] = useState('opportunity'); const [mode, setMode] = useState<'list' | 'summary'>('summary'); const [cols, setCols] = useState<string[]>(['name', 'amount']);
  const [filters, setFilters] = useState<{ field: string; op: Op; value: string }[]>([]); const [group, setGroup] = useState('stage_id'); const [agg, setAgg] = useState('count'); const [aggField, setAggField] = useState('amount');
  const [result, setResult] = useState<ReportResult | null>(null); const [err, setErr] = useState<string | null>(null); const [name, setName] = useState(''); const [dash, setDash] = useState(false); const [busy, setBusy] = useState(false);
  const lk = useLookups();
  const fields = Object.entries(REPORT_FIELDS[object] ?? {}); const numeric = fields.filter(([, t]) => t === 'number' || t === 'money').map(([k]) => k);
  const def = (): ReportDef => ({ object, columns: mode === 'list' ? cols : [], filters: filters.filter((f) => f.field).map((f): Filter => ({ field: f.field, op: f.op, value: REPORT_FIELDS[object]?.[f.field] === 'money' ? Math.round(Number(f.value) * 100) : REPORT_FIELDS[object]?.[f.field] === 'number' ? Number(f.value) : f.value })), ...(mode === 'summary' ? { group_by: group, aggregate: agg === 'count' ? { fn: 'count' as const } : { fn: agg as 'sum', field: aggField } } : {}), chart: 'bar' });
  const run = async () => { setBusy(true); setErr(null); try { setResult(await api.runReport(def())); } catch (e) { setResult(null); setErr(errText(e) + (e instanceof ApiError && e.detail ? ` (${e.detail})` : '')); } finally { setBusy(false); } };
  const load = (r: { definition: ReportDef }) => { const d = r.definition; setObject(d.object); setMode(d.group_by ? 'summary' : 'list'); setCols(d.columns); setGroup(d.group_by ?? 'stage_id'); setFilters(d.filters.map((f) => ({ field: f.field, op: f.op, value: String(f.value ?? '') }))); if (d.aggregate) { setAgg(d.aggregate.fn); if ('field' in d.aggregate) setAggField(d.aggregate.field); } setResult(null); };
  const sub = async (rid: string, v: string) => { setErr(null); try { const cur = (subs.data ?? []).find((x) => x.report_id === rid); if (!v && cur) await api.unsubscribeReport(cur.id); else if (v) await api.subscribeReport(rid, v as 'weekly'); subs.reload(); } catch (e) { setErr(errText(e)); } };
  const exportCsv = () => { if (!result) return; const money = (c: string) => REPORT_FIELDS[object]?.[c] === 'money'; const rows = mode === 'summary' ? [['group', 'count', 'value'], ...result.groups.map((g) => [fmtGroup(g.key), g.count, isMoney ? g.value / 100 : g.value])] : [result.columns, ...result.rows.map((r) => result.columns.map((c) => (money(c) && typeof r[c] === 'number' ? (r[c] as number) / 100 : r[c] ?? '')))]; download(`report-${object}-${dubaiDate(new Date())}.csv`, toCsv(rows)); };
  const save = async () => { try { await api.saveReport({ name: name.trim() || FIELD_LABEL(object), definition: def(), shared: true, on_dashboard: dash }); setName(''); saved.reload(); } catch (e) { setErr(errText(e)); } };
  const fmtGroup = (k: string) => (group === 'stage_id' ? (lk.stage(k)?.name[session ? (L({ en: 'en', ar: 'ar' }) as 'en') : 'en'] ?? k) : group.endsWith('_id') && group.startsWith('owner') ? lk.user(k) || k : k || '–');
  const isMoney = mode === 'summary' && agg !== 'count' && REPORT_FIELDS[object]?.[aggField] === 'money';
  return (
    <Page title={L({ en: 'Reports', ar: 'التقارير' })}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        <Card style={{ flexBasis: 280, flexGrow: 1, gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Saved reports', ar: 'التقارير المحفوظة' })}</Text>
          {(saved.data ?? []).map((r) => <HRow key={r.id} justify="space-between" gap={2} wrap><Button size="sm" variant="ghost" label={r.name} onPress={() => load(r)} /><Select hideLabel label={`${L({ en: 'Email me', ar: 'أرسل لي' })} ${r.name}`} value={(subs.data ?? []).find((x) => x.report_id === r.id)?.frequency ?? ''} onChange={(v) => void sub(r.id, v)} placeholder={L({ en: 'No email', ar: 'بدون بريد' })} options={[{ value: 'weekly', label: L({ en: 'Email me weekly', ar: 'أرسل لي أسبوعيًا' }) }, { value: 'monthly', label: L({ en: 'Email me monthly', ar: 'أرسل لي شهريًا' }) }]} /><Badge tone="neutral" label={r.on_dashboard ? L({ en: 'On dashboard', ar: 'على اللوحة' }) : r.shared ? L({ en: 'Shared', ar: 'مشترك' }) : L({ en: 'Private', ar: 'خاص' })} /></HRow>)}
          {(saved.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'None yet.', ar: 'لا يوجد بعد.' })}</Text> : null}</Card>
        <Card style={{ flexBasis: 480, flexGrow: 3, gap: 12 }}>
          <Text variant="h3" level={2}>{L({ en: 'Build a report', ar: 'إنشاء تقرير' })}</Text>
          <HRow gap={3} wrap>
            <View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'About', ar: 'عن' })} value={object} onChange={(v) => { setObject(v); setCols([Object.keys(REPORT_FIELDS[v] ?? {})[0] ?? '']); setGroup(Object.keys(REPORT_FIELDS[v] ?? {}).find((k) => REPORT_FIELDS[v]?.[k] === 'picklist') ?? ''); setFilters([]); setResult(null); }} options={Object.keys(REPORT_FIELDS).map((o) => ({ value: o, label: o }))} /></View>
            <View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'Shape', ar: 'الشكل' })} value={mode} onChange={(v) => setMode(v as 'list')} options={[{ value: 'summary', label: L({ en: 'Summary (grouped)', ar: 'ملخص (مجمّع)' }) }, { value: 'list', label: L({ en: 'List of records', ar: 'قائمة سجلات' }) }]} /></View>
          </HRow>
          {mode === 'list' ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{fields.map(([k]) => <Checkbox key={k} label={FIELD_LABEL(k)} checked={cols.includes(k)} onChange={(on) => setCols((c) => (on ? [...c, k] : c.filter((x) => x !== k)))} />)}</View> : (
            <HRow gap={3} wrap>
              <View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'Group by', ar: 'تجميع حسب' })} value={group} onChange={setGroup} options={fields.flatMap(([k, t]) => (t === 'date' ? [{ value: `${k}:month`, label: `${FIELD_LABEL(k)} (${L({ en: 'by month', ar: 'حسب الشهر' })})` }] : t === 'picklist' || t === 'text' || t === 'bool' ? [{ value: k, label: FIELD_LABEL(k) }] : []))} /></View>
              <View style={{ flexBasis: 160, flexGrow: 1 }}><Select label={L({ en: 'Measure', ar: 'القياس' })} value={agg} onChange={setAgg} options={[{ value: 'count', label: L({ en: 'Count', ar: 'العدد' }) }, ...(numeric.length ? [{ value: 'sum', label: L({ en: 'Sum', ar: 'المجموع' }) }, { value: 'avg', label: L({ en: 'Average', ar: 'المتوسط' }) }] : [])]} /></View>
              {agg !== 'count' ? <View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'Of', ar: 'من' })} value={aggField} onChange={setAggField} options={numeric.map((k) => ({ value: k, label: FIELD_LABEL(k) }))} /></View> : null}
            </HRow>
          )}
          {filters.map((f, i) => (
            <HRow key={i} gap={2} wrap align="flex-end"><View style={{ flexBasis: 160, flexGrow: 1 }}><Select label={`${L({ en: 'Filter field', ar: 'حقل التصفية' })} ${i + 1}`} value={f.field} onChange={(v) => setFilters((x) => x.map((y, k) => (k === i ? { ...y, field: v } : y)))} options={fields.map(([k]) => ({ value: k, label: FIELD_LABEL(k) }))} /></View>
              <View style={{ flexBasis: 140 }}><Select label={`${L({ en: 'Operator', ar: 'العامل' })} ${i + 1}`} value={f.op} onChange={(v) => setFilters((x) => x.map((y, k) => (k === i ? { ...y, op: v as Op } : y)))} options={OPS.map((o) => ({ value: o.value, label: L(o.label) }))} /></View>
              {f.op !== 'empty' && f.op !== 'notempty' ? <View style={{ flexBasis: 160, flexGrow: 1 }}><TextField label={`${L({ en: 'Value', ar: 'القيمة' })} ${i + 1}`} value={f.value} onChangeText={(v) => setFilters((x) => x.map((y, k) => (k === i ? { ...y, value: v } : y)))} /></View> : null}
              <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove filter', ar: 'حذف التصفية' })} ${i + 1}`} onPress={() => setFilters((x) => x.filter((_, k) => k !== i))} /></HRow>
          ))}
          <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Add a filter', ar: 'إضافة تصفية' })} onPress={() => setFilters((x) => [...x, { field: fields[0]?.[0] ?? '', op: 'eq', value: '' }])} /><Button label={L({ en: 'Run report', ar: 'تشغيل التقرير' })} onPress={run} loading={busy} testID="run-report" /></HRow>
        </Card>
      </View>
      {err ? <Banner tone="danger" body={err} /> : null}
      {result ? (
        <Card style={{ gap: 12 }}>
          <Text variant="h3" level={2}>{L({ en: `${result.total} records`, ar: `${result.total} سجل` })}{result.truncated ? ` (${L({ en: 'first rows shown', ar: 'تُعرض الصفوف الأولى' })})` : ''}</Text>
          {mode === 'summary' ? <BarChart title={L({ en: 'Report chart', ar: 'رسم التقرير' })} data={result.groups.map((g) => ({ label: fmtGroup(g.key), value: g.value }))} display={isMoney ? money : undefined} /> : (
            <DataTable caption={L({ en: 'Report rows', ar: 'صفوف التقرير' })} rows={result.rows.map((r, i) => ({ ...r, __i: i }))} rowKey={(r) => String(r.__i)} columns={result.columns.map((c): Column<Record<string, unknown>> => ({ key: c, label: FIELD_LABEL(c), render: (r) => <Text>{REPORT_FIELDS[object]?.[c] === 'money' && typeof r[c] === 'number' ? money(r[c] as number) : r[c] === null || r[c] === undefined ? '–' : String(r[c])}</Text> }))} />
          )}
          <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Download CSV', ar: 'تنزيل CSV' })} onPress={exportCsv} testID="report-csv" /></HRow>
          <HRow gap={2} wrap align="flex-end"><View style={{ flexBasis: 220, flexGrow: 1 }}><TextField label={L({ en: 'Save as', ar: 'حفظ باسم' })} value={name} onChangeText={setName} /></View><Checkbox label={L({ en: 'Show on dashboard', ar: 'عرض على اللوحة' })} checked={dash} onChange={setDash} /><Button size="sm" variant="secondary" label={L({ en: 'Save report', ar: 'حفظ التقرير' })} onPress={save} /></HRow>
        </Card>
      ) : null}
    </Page>
  );
}

export function Dashboards() {
  const { L, money, locale } = useI18n(); const errText = useErrorText(); const lk = useLookups();
  const reports = useLoad(() => api.reports(), []);
  const widgets = useLoad(async () => Promise.all((reports.data ?? []).filter((r) => r.on_dashboard).map(async (r) => { try { return { r, res: await api.runReport(r.definition), err: null as string | null }; } catch (e) { return { r, res: null, err: errText(e) }; } })), [reports.data]);
  const label = (r: ReportDef, k: string) => (r.group_by === 'stage_id' ? (locale === 'ar' ? lk.stage(k)?.name.ar : lk.stage(k)?.name.en) ?? k : r.group_by?.startsWith('owner') ? lk.user(k) || k : k || '–');
  const router = useRouter();
  return (
    <Page title={L({ en: 'Dashboards', ar: 'لوحات المعلومات' })} actions={<Button variant="secondary" label={L({ en: 'Build a report', ar: 'إنشاء تقرير' })} onPress={() => router.push('/crm/reports')} />}>
      {reports.loading || widgets.loading ? <Skeleton height={160} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        {(widgets.data ?? []).map(({ r, res, err }) => (
          <Card key={r.id} style={{ flexBasis: 360, flexGrow: 1, gap: 8 }}><Text variant="h3" level={2}>{r.name}</Text>
            {err ? <Banner tone="warning" body={err} /> : res ? <BarChart title={r.name} data={res.groups.map((g) => ({ label: label(r.definition, g.key), value: g.value }))} display={r.definition.aggregate && 'field' in r.definition.aggregate && REPORT_FIELDS[r.definition.object]?.[r.definition.aggregate.field] === 'money' ? money : undefined} /> : null}</Card>
        ))}
      </View>
      {!widgets.loading && (widgets.data ?? []).length === 0 ? <Card><Text tone="text-muted">{L({ en: 'No reports are on the dashboard yet. Save a report with "Show on dashboard".', ar: 'لا توجد تقارير على اللوحة بعد. احفظ تقريرًا مع «عرض على اللوحة».' })}</Text></Card> : null}
    </Page>
  );
}
