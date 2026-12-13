import { useState } from 'react';
import { View } from 'react-native';
import { filsToInput, parseAmount } from '@/core/money';
import { hr, type Interview } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, DeniedState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { Shell } from '../booking/PublicBooking';
import { useLocalSearchParams } from 'expo-router';

type Tab = 'interviews' | 'offers' | 'pool' | 'careers' | 'lists' | 'attendance' | 'payouts';
const useBox = () => {
  const errText = useErrorText(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  return { v, err, msg, run: async (f: () => Promise<unknown>, ok = '') => { setErr(null); setMsg(null); try { await f(); if (ok) setMsg(ok); setV((x) => x + 1); } catch (e) { setErr(errText(e)); } } };
};
type Box = ReturnType<typeof useBox>;
const Notes = ({ b }: { b: Box }) => <>{b.err ? <Banner tone="danger" body={b.err} /> : null}{b.msg ? <Banner tone="success" body={b.msg} /> : null}</>;
const num = (s: string) => Number.parseInt(s, 10);

export function TalentScreen() {
  const { L } = useI18n(); const me = useLoad(() => hr.me(), []); const [tab, setTab] = useState<Tab>('interviews'); const title = L({ en: 'Hiring and people operations', ar: 'التوظيف وعمليات الموظفين' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>;
  if (!me.data.canRecruit && !me.data.isHr) return <Page title={title}><DeniedState /></Page>;
  const o = (value: Tab, en: string, ar: string) => ({ value, label: L({ en, ar }) });
  return (
    <Page title={title}>
      <Tabs label={title} value={tab} onChange={setTab} options={[o('interviews', 'Interviews', 'المقابلات'), o('offers', 'Offers', 'عروض العمل'), o('pool', 'Talent pool', 'مخزون المواهب'), o('careers', 'Careers page', 'صفحة الوظائف'), o('lists', 'Checklists', 'قوائم المهام'), o('attendance', 'Lateness and overtime', 'التأخير والعمل الإضافي'), o('payouts', 'Expense payouts', 'صرف المصروفات')]} />
      {tab === 'interviews' ? <Interviews /> : tab === 'offers' ? <Offers /> : tab === 'pool' ? <Pool /> : tab === 'careers' ? <Careers /> : tab === 'lists' ? <Lists /> : tab === 'attendance' ? <Attendance /> : <Payouts />}
    </Page>
  );
}

const useNames = () => {
  const apps = useLoad(() => hr.applications(), []); const cands = useLoad(() => hr.candidates(), []); const ops = useLoad(() => hr.openings(), []);
  const { L } = useI18n();
  const appName = (id: string) => { const a = apps.data?.find((x) => x.id === id); const c = cands.data?.find((x) => x.id === a?.candidate_id); const o = ops.data?.find((x) => x.id === a?.opening_id); return `${c?.name ?? '…'} · ${o ? L({ en: o.title_en, ar: o.title_ar }) : ''}`; };
  return { apps: apps.data ?? [], cands: cands.data ?? [], appName };
};

function Interviews() {
  const { L, dateTime } = useI18n(); const b = useBox(); const n = useNames(); const list = useLoad(() => hr.talent.interviews(), [b.v]);
  const [app, setApp] = useState(''); const [when, setWhen] = useState(''); const [mode, setMode] = useState<Interview['mode']>('in_person'); const [score, setScore] = useState<Interview | null>(null);
  const [s, setS] = useState({ skills: '3', communication: '3', culture: '3', recommendation: 'hold' as 'hire' | 'hold' | 'reject', notes: '' });
  return (
    <Stack gap={3}><Notes b={b} />
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Schedule an interview', ar: 'حدد موعد مقابلة' })}</Text>
        <HRow gap={2} wrap><View style={{ flexBasis: 280, flexGrow: 1 }}><Select label={L({ en: 'Application', ar: 'الطلب' })} value={app} onChange={setApp} options={n.apps.map((a) => ({ value: a.id, label: n.appName(a.id) }))} /></View>
          <View style={{ width: 220 }}><TextField label={L({ en: 'Date and time (e.g. 2026-12-20 10:00)', ar: 'التاريخ والوقت (مثال 2026-12-20 10:00)' })} value={when} onChangeText={setWhen} ltr /></View>
          <View style={{ width: 160 }}><Select label={L({ en: 'Type', ar: 'النوع' })} value={mode} onChange={(v) => setMode(v as Interview['mode'])} options={[{ value: 'in_person', label: L({ en: 'In person', ar: 'حضوري' }) }, { value: 'video', label: L({ en: 'Video', ar: 'فيديو' }) }, { value: 'phone', label: L({ en: 'Phone', ar: 'هاتف' }) }]} /></View></HRow>
        <Button label={L({ en: 'Schedule', ar: 'جدولة' })} onPress={() => void b.run(async () => { const d = new Date(`${when.trim().replace(' ', 'T')}:00+04:00`); if (Number.isNaN(d.getTime())) throw Object.assign(new Error('x'), { code: 'INVALID_INPUT' }); await hr.talent.saveInterview(null, { application_id: app, scheduled_at: d.toISOString(), mode }); setWhen(''); }, L({ en: 'Interview scheduled.', ar: 'تمت جدولة المقابلة.' }))} /></Card>
      {(list.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No interviews yet.', ar: 'لا توجد مقابلات بعد.' })}</Text> : (list.data ?? []).map((i) => (
        <Card key={i.id} style={{ gap: 6 }}><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 220 }}><Text weight="600">{n.appName(i.application_id)}</Text><Text variant="caption" tone="text-muted">{dateTime(i.scheduled_at)} · {i.mode}</Text></View><Badge tone={i.status === 'done' ? 'success' : i.status === 'cancelled' ? 'neutral' : 'info'} label={i.status === 'done' ? L({ en: 'Done', ar: 'تمت' }) : i.status === 'cancelled' ? L({ en: 'Cancelled', ar: 'ملغاة' }) : L({ en: 'Scheduled', ar: 'مجدولة' })} /></HRow>
          {i.status === 'done' ? <Text>{L({ en: 'Skills', ar: 'المهارات' })} {i.skills}/5 · {L({ en: 'Communication', ar: 'التواصل' })} {i.communication}/5 · {L({ en: 'Culture fit', ar: 'الملاءمة' })} {i.culture}/5 · {i.recommendation}{i.notes ? ` · ${i.notes}` : ''}</Text> : null}
          {i.status === 'scheduled' ? <HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Score', ar: 'قيّم' })} accessibilityLabel={`${L({ en: 'Score', ar: 'قيّم' })} ${n.appName(i.application_id)}`} onPress={() => setScore(i)} /><Button size="sm" variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} accessibilityLabel={`${L({ en: 'Cancel interview', ar: 'إلغاء المقابلة' })} ${n.appName(i.application_id)}`} onPress={() => void b.run(() => hr.talent.cancelInterview(i.id))} /></HRow> : null}</Card>))}
      {score ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Scorecard', ar: 'بطاقة التقييم' })} · {n.appName(score.application_id)}</Text>
        <HRow gap={2} wrap>{(['skills', 'communication', 'culture'] as const).map((k) => <View key={k} style={{ width: 150 }}><Select label={k === 'skills' ? L({ en: 'Skills', ar: 'المهارات' }) : k === 'communication' ? L({ en: 'Communication', ar: 'التواصل' }) : L({ en: 'Culture fit', ar: 'الملاءمة' })} value={s[k]} onChange={(v) => setS({ ...s, [k]: v })} options={['1', '2', '3', '4', '5'].map((x) => ({ value: x, label: x }))} /></View>)}
          <View style={{ width: 170 }}><Select label={L({ en: 'Recommendation', ar: 'التوصية' })} value={s.recommendation} onChange={(v) => setS({ ...s, recommendation: v as 'hire' })} options={[{ value: 'hire', label: L({ en: 'Hire', ar: 'توظيف' }) }, { value: 'hold', label: L({ en: 'Hold', ar: 'تأجيل' }) }, { value: 'reject', label: L({ en: 'Reject', ar: 'رفض' }) }]} /></View></HRow>
        <TextField label={L({ en: 'Notes', ar: 'ملاحظات' })} value={s.notes} onChangeText={(x) => setS({ ...s, notes: x })} multiline />
        <HRow gap={2}><Button label={L({ en: 'Save scorecard', ar: 'احفظ التقييم' })} onPress={() => void b.run(async () => { await hr.talent.scoreInterview(score.id, { skills: num(s.skills), communication: num(s.communication), culture: num(s.culture), recommendation: s.recommendation, notes: s.notes }); setScore(null); }, L({ en: 'Scorecard saved.', ar: 'تم حفظ التقييم.' }))} /><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={() => setScore(null)} /></HRow></Card> : null}
    </Stack>
  );
}

const offerText = (name: string, role: string, o: { salary_fils: number; start_date: string; probation_months: number }, company: string) =>
  `${company}\n\nDear ${name},\n\nWe are pleased to offer you the position of ${role}, starting on ${o.start_date}.\nMonthly basic salary: AED ${(o.salary_fils / 100).toFixed(2)}.\nProbation period: ${o.probation_months} months.\n\nThis letter is a draft for your review. Its wording must be checked against UAE labour law by a qualified person before it is sent.\n\nSincerely,\n${company}`;

function Offers() {
  const { L } = useI18n(); const b = useBox(); const n = useNames(); const list = useLoad(() => hr.talent.offers(), [b.v]); const ops = useLoad(() => hr.openings(), []);
  const [app, setApp] = useState(''); const [salary, setSalary] = useState(''); const [start, setStart] = useState(''); const [prob, setProb] = useState('3'); const [letter, setLetter] = useState('');
  const tone = (s: string) => (s === 'accepted' ? 'success' : s === 'declined' ? 'danger' : s === 'sent' ? 'info' : 'neutral') as 'success';
  return (
    <Stack gap={3}><Notes b={b} /><Banner tone="info" body={L({ en: 'The letter text is a plain draft. Have your lawyer or HR adviser check the wording before sending.', ar: 'نص الخطاب مسودة بسيطة. اطلب من مستشارك القانوني أو الموارد البشرية مراجعة الصياغة قبل الإرسال.' })} />
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'New or changed offer (drafts only)', ar: 'عرض جديد أو معدل (المسودات فقط)' })}</Text>
        <HRow gap={2} wrap><View style={{ flexBasis: 280, flexGrow: 1 }}><Select label={L({ en: 'Application', ar: 'الطلب' })} value={app} onChange={setApp} options={n.apps.map((a) => ({ value: a.id, label: n.appName(a.id) }))} /></View>
          <View style={{ width: 170 }}><TextField label={L({ en: 'Monthly salary (AED)', ar: 'الراتب الشهري (درهم)' })} value={salary} onChangeText={setSalary} ltr inputMode="decimal" /></View>
          <View style={{ width: 170 }}><TextField label={L({ en: 'Start date (YYYY-MM-DD)', ar: 'تاريخ البدء (YYYY-MM-DD)' })} value={start} onChangeText={setStart} ltr /></View>
          <View style={{ width: 140 }}><Select label={L({ en: 'Probation', ar: 'فترة التجربة' })} value={prob} onChange={setProb} options={['0', '1', '2', '3', '4', '5', '6'].map((x) => ({ value: x, label: `${x} ${L({ en: 'months', ar: 'أشهر' })}` }))} /></View></HRow>
        <Button label={L({ en: 'Save draft offer', ar: 'احفظ مسودة العرض' })} onPress={() => void b.run(async () => { const f = parseAmount(salary); if (f === null) throw Object.assign(new Error('x'), { code: 'INVALID_INPUT' }); await hr.talent.saveOffer(app, { salary_fils: f, start_date: start.trim(), probation_months: num(prob) }); }, L({ en: 'Draft saved.', ar: 'تم حفظ المسودة.' }))} /></Card>
      {(list.data ?? []).map((o) => { const a = n.apps.find((x) => x.id === o.application_id); const c = n.cands.find((x) => x.id === a?.candidate_id); const op = ops.data?.find((x) => x.id === a?.opening_id); const label = n.appName(o.application_id);
        return <Card key={o.id} style={{ gap: 6 }}><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 220 }}><Text weight="600">{label}</Text><Text variant="caption" tone="text-muted">{o.start_date} · {o.probation_months} {L({ en: 'months probation', ar: 'أشهر تجربة' })}</Text></View><Amount fils={o.salary_fils} /><Badge tone={tone(o.status)} label={o.status === 'draft' ? L({ en: 'Draft', ar: 'مسودة' }) : o.status === 'sent' ? L({ en: 'Sent', ar: 'أُرسل' }) : o.status === 'accepted' ? L({ en: 'Accepted', ar: 'مقبول' }) : L({ en: 'Declined', ar: 'مرفوض' })} /></HRow>
          <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Show letter', ar: 'اعرض الخطاب' })} accessibilityLabel={`${L({ en: 'Show letter', ar: 'اعرض الخطاب' })} ${label}`} onPress={() => setLetter(offerText(c?.name ?? '', op?.title_en ?? '', o, 'Your company'))} />
            {o.status === 'draft' ? <Button size="sm" label={L({ en: 'Mark as sent', ar: 'تحديد كمرسل' })} accessibilityLabel={`${L({ en: 'Mark as sent', ar: 'تحديد كمرسل' })} ${label}`} onPress={() => void b.run(() => hr.talent.setOfferStatus(o.id, 'sent'))} /> : null}
            {o.status === 'sent' ? <><Button size="sm" label={L({ en: 'Accepted', ar: 'تم القبول' })} accessibilityLabel={`${L({ en: 'Accepted', ar: 'تم القبول' })} ${label}`} onPress={() => void b.run(() => hr.talent.setOfferStatus(o.id, 'accepted'))} /><Button size="sm" variant="ghost" label={L({ en: 'Declined', ar: 'تم الرفض' })} accessibilityLabel={`${L({ en: 'Declined', ar: 'تم الرفض' })} ${label}`} onPress={() => void b.run(() => hr.talent.setOfferStatus(o.id, 'declined'))} /></> : null}</HRow></Card>; })}
      {letter ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Offer letter (draft)', ar: 'خطاب العرض (مسودة)' })}</Text><Text style={{ whiteSpace: 'pre-wrap' } as never}>{letter}</Text><HRow gap={2}><Button variant="secondary" label={L({ en: 'Print or save as PDF', ar: 'اطبع أو احفظ PDF' })} onPress={() => { if (typeof window !== 'undefined') window.print(); }} /><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={() => setLetter('')} /></HRow></Card> : null}
    </Stack>
  );
}

function Pool() {
  const { L } = useI18n(); const b = useBox(); const n = useNames(); const pool = useLoad(() => hr.talent.pool(), [b.v]); const [note, setNote] = useState('');
  const inPool = new Set((pool.data ?? []).map((p) => p.candidate_id));
  return (
    <Stack gap={3}><Notes b={b} /><TextField label={L({ en: 'Note to save with the candidate', ar: 'ملاحظة تُحفظ مع المرشح' })} value={note} onChangeText={setNote} />
      {n.cands.filter((c) => !c.anonymised_at).map((c) => <Card key={c.id}><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 200 }}><Text weight="600">{c.name}</Text><Text variant="caption" tone="text-muted">{c.email}{inPool.has(c.id) ? ` · ${pool.data?.find((p) => p.candidate_id === c.id)?.note ?? ''}` : ''}</Text></View>
        {inPool.has(c.id) ? <Button size="sm" variant="ghost" label={L({ en: 'Remove from pool', ar: 'أزل من المخزون' })} accessibilityLabel={`${L({ en: 'Remove from pool', ar: 'أزل من المخزون' })} ${c.name}`} onPress={() => void b.run(() => hr.talent.setPool(c.id, false))} /> : <Button size="sm" variant="secondary" label={L({ en: 'Add to pool', ar: 'أضف للمخزون' })} accessibilityLabel={`${L({ en: 'Add to pool', ar: 'أضف للمخزون' })} ${c.name}`} onPress={() => void b.run(() => hr.talent.setPool(c.id, true, note), L({ en: 'Added to the talent pool.', ar: 'أُضيف إلى مخزون المواهب.' }))} />}</HRow></Card>)}
    </Stack>
  );
}

function Careers() {
  const { L } = useI18n(); const b = useBox(); const cur = useLoad(() => hr.talent.careers(), [b.v]); const [f, setF] = useState<{ slug: string; enabled: boolean; intro: string } | null>(null);
  const v = f ?? (cur.data ? { slug: cur.data.slug ?? '', enabled: cur.data.enabled, intro: cur.data.intro } : null); if (!v) return <Text>…</Text>;
  return (
    <Stack gap={3}><Notes b={b} /><Banner tone="info" body={L({ en: 'The public page lists your open jobs. People apply with their name, email and phone and must agree to us keeping their details.', ar: 'تعرض الصفحة العامة وظائفك المفتوحة. يتقدم الناس باسمهم وبريدهم وهاتفهم ويجب أن يوافقوا على حفظ بياناتهم.' })} />
      <Card style={{ gap: 8 }}><TextField label={L({ en: 'Page name (letters, numbers, dashes)', ar: 'اسم الصفحة (حروف وأرقام وشرطات)' })} value={v.slug} onChangeText={(x) => setF({ ...v, slug: x })} ltr />
        <TextField label={L({ en: 'Intro text', ar: 'نص تقديمي' })} value={v.intro} onChangeText={(x) => setF({ ...v, intro: x })} multiline />
        <Checkbox label={L({ en: 'The page is live', ar: 'الصفحة منشورة' })} checked={v.enabled} onChange={(x) => setF({ ...v, enabled: x })} />
        <HRow gap={2} wrap><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void b.run(async () => { await hr.talent.saveCareers({ slug: v.slug.trim() || null, enabled: v.enabled, intro: v.intro }); setF(null); }, L({ en: 'Saved.', ar: 'تم الحفظ.' }))} />
          {cur.data?.enabled && cur.data.slug ? <Text tone="text-muted">/careers/{cur.data.slug}</Text> : null}</HRow></Card>
    </Stack>
  );
}

function Lists() {
  const { L } = useI18n(); const b = useBox(); const tpls = useLoad(() => hr.talent.templates(), [b.v]); const lists = useLoad(() => hr.talent.checklists(), [b.v]); const dir = useLoad(() => hr.directory(), []);
  const [name, setName] = useState(''); const [kind, setKind] = useState<'onboarding' | 'offboarding'>('onboarding'); const [items, setItems] = useState(''); const [emp, setEmp] = useState(''); const [tp, setTp] = useState('');
  const who = (id: string) => dir.data?.find((e) => e.id === id)?.name_en ?? '…';
  return (
    <Stack gap={3}><Notes b={b} />
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Start a checklist for a person', ar: 'ابدأ قائمة مهام لشخص' })}</Text>
        <HRow gap={2} wrap><View style={{ flexBasis: 240, flexGrow: 1 }}><Select label={L({ en: 'Employee', ar: 'الموظف' })} value={emp} onChange={setEmp} options={(dir.data ?? []).map((e) => ({ value: e.id, label: e.name_en }))} /></View>
          <View style={{ flexBasis: 240, flexGrow: 1 }}><Select label={L({ en: 'Template', ar: 'القالب' })} value={tp} onChange={setTp} options={(tpls.data ?? []).map((t) => ({ value: t.id, label: t.name }))} /></View></HRow>
        <Button label={L({ en: 'Start checklist', ar: 'ابدأ القائمة' })} onPress={() => void b.run(() => hr.talent.startChecklist(emp, tp), L({ en: 'Checklist started.', ar: 'بدأت القائمة.' }))} /></Card>
      {(lists.data ?? []).map((c) => <Card key={c.id} style={{ gap: 4 }}><HRow gap={2} wrap><Text weight="600">{c.name} · {who(c.employee_id)}</Text>{c.completed_at ? <Badge tone="success" label={L({ en: 'Complete', ar: 'مكتملة' })} /> : null}</HRow>
        {c.items.map((it, i) => <Checkbox key={i} label={it.t} checked={it.done} onChange={(x) => void b.run(() => hr.talent.tick(c.id, i + 1, x))} />)}</Card>)}
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Templates', ar: 'القوالب' })}</Text>
        {(tpls.data ?? []).map((t) => <HRow key={t.id} gap={2} wrap><Text style={{ flex: 1 }}>{t.name} · {t.kind === 'onboarding' ? L({ en: 'Onboarding', ar: 'مباشرة العمل' }) : L({ en: 'Offboarding', ar: 'إنهاء الخدمة' })} · {t.items.length} {L({ en: 'items', ar: 'بنود' })}</Text><Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Delete template', ar: 'احذف القالب' })} ${t.name}`} onPress={() => void b.run(() => hr.talent.deleteTemplate(t.id))} /></HRow>)}
        <TextField label={L({ en: 'New template name', ar: 'اسم القالب الجديد' })} value={name} onChangeText={setName} />
        <Select label={L({ en: 'Kind', ar: 'النوع' })} value={kind} onChange={(x) => setKind(x as 'onboarding')} options={[{ value: 'onboarding', label: L({ en: 'Onboarding', ar: 'مباشرة العمل' }) }, { value: 'offboarding', label: L({ en: 'Offboarding', ar: 'إنهاء الخدمة' }) }]} />
        <TextField label={L({ en: 'Items, one per line', ar: 'البنود، بند في كل سطر' })} value={items} onChangeText={setItems} multiline />
        <Button label={L({ en: 'Save template', ar: 'احفظ القالب' })} onPress={() => void b.run(async () => { await hr.talent.saveTemplate(null, { name, kind, items: items.split('\n') }); setName(''); setItems(''); }, L({ en: 'Template saved.', ar: 'تم حفظ القالب.' }))} /></Card>
    </Stack>
  );
}

function Attendance() {
  const { L } = useI18n(); const b = useBox(); const rule = useLoad(() => hr.talent.attendanceRule(), [b.v]); const dir = useLoad(() => hr.directory(), []);
  const [month, setMonth] = useState(new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 7)); const rep = useLoad(() => hr.talent.attendanceReport(month), [month, b.v]);
  const [f, setF] = useState<{ work_start: string; grace: string; std: string } | null>(null); const v = f ?? (rule.data ? { work_start: rule.data.work_start, grace: String(rule.data.grace_minutes), std: String(rule.data.std_minutes) } : null);
  return (
    <Stack gap={3}><Notes b={b} />
      {v ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Work rules', ar: 'قواعد الدوام' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 150 }}><TextField label={L({ en: 'Start time', ar: 'وقت البدء' })} value={v.work_start} onChangeText={(x) => setF({ ...v, work_start: x })} ltr /></View><View style={{ width: 180 }}><TextField label={L({ en: 'Grace (minutes)', ar: 'مهلة (دقائق)' })} value={v.grace} onChangeText={(x) => setF({ ...v, grace: x })} ltr inputMode="numeric" /></View><View style={{ width: 200 }}><TextField label={L({ en: 'Standard day (minutes)', ar: 'يوم العمل (دقائق)' })} value={v.std} onChangeText={(x) => setF({ ...v, std: x })} ltr inputMode="numeric" /></View></HRow>
        <Button label={L({ en: 'Save rules', ar: 'احفظ القواعد' })} onPress={() => void b.run(async () => { await hr.talent.saveAttendanceRule({ work_start: v.work_start, grace_minutes: num(v.grace), std_minutes: num(v.std) }); setF(null); }, L({ en: 'Rules saved.', ar: 'تم حفظ القواعد.' }))} /></Card> : null}
      <View style={{ width: 200 }}><TextField label={L({ en: 'Month (YYYY-MM)', ar: 'الشهر (YYYY-MM)' })} value={month} onChangeText={setMonth} ltr /></View>
      {(rep.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No attendance in this month.', ar: 'لا يوجد حضور في هذا الشهر.' })}</Text> : (rep.data ?? []).map((r) => <Card key={r.employee_id}><HRow gap={3} wrap><Text weight="600" style={{ flex: 1, minWidth: 180 }}>{dir.data?.find((e) => e.id === r.employee_id)?.name_en ?? '…'}</Text><Text>{r.days} {L({ en: 'days', ar: 'أيام' })} · {r.late_days} {L({ en: 'late', ar: 'تأخير' })} ({r.late_minutes} {L({ en: 'min', ar: 'د' })}) · {L({ en: 'overtime', ar: 'إضافي' })} {r.overtime_minutes} {L({ en: 'min', ar: 'د' })}</Text></HRow></Card>)}
    </Stack>
  );
}

function Payouts() {
  const { L } = useI18n(); const b = useBox(); const list = useLoad(() => hr.talent.payouts(), [b.v]); const dir = useLoad(() => hr.directory(), []); const rows = list.data ?? []; const total = rows.reduce((n, r) => n + r.total_fils, 0);
  return (
    <Stack gap={3}><Notes b={b} /><Text tone="text-muted">{L({ en: 'Approved claims waiting to be paid. Pay them in your next salary run or bank transfer, then mark them paid here.', ar: 'مطالبات معتمدة بانتظار الدفع. ادفعها مع الرواتب أو بتحويل بنكي ثم حددها كمدفوعة هنا.' })}</Text>
      {rows.length === 0 ? <Text tone="text-muted">{L({ en: 'Nothing waiting to be paid.', ar: 'لا شيء بانتظار الدفع.' })}</Text> : <>
        {rows.map((r) => <Card key={r.claim_id}><HRow gap={2} wrap><Text style={{ flex: 1, minWidth: 180 }} weight="600">{dir.data?.find((e) => e.id === r.employee_id)?.name_en ?? '…'} · {r.title}</Text><Amount fils={r.total_fils} /></HRow></Card>)}
        <HRow gap={2} wrap><Text weight="600">{L({ en: 'Total', ar: 'الإجمالي' })}</Text><Amount fils={total} />
          <Button variant="secondary" label={L({ en: 'Download payout list (CSV)', ar: 'نزّل قائمة الصرف (CSV)' })} onPress={() => { const csv = ['claim,employee,amount_aed', ...rows.map((r) => `${r.claim_id},${(dir.data?.find((e) => e.id === r.employee_id)?.name_en ?? '').replace(/[",\n]/g, ' ')},${filsToInput(r.total_fils)}`)].join('\n'); if (typeof document !== 'undefined') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'payouts.csv'; a.click(); } }} />
          <Button label={L({ en: 'Mark all as paid', ar: 'حدد الكل كمدفوع' })} onPress={() => void b.run(() => hr.talent.markPayouts(rows.map((r) => r.claim_id)), L({ en: 'Marked as paid.', ar: 'تم التحديد كمدفوع.' }))} /></HRow></>}
    </Stack>
  );
}

export function CareersPage() {
  const { L, isRTL } = useI18n(); const errText = useErrorText(); const slug = String(useLocalSearchParams<{ slug: string }>().slug ?? '');
  const [v, setV] = useState<Awaited<ReturnType<typeof hr.talent.careersView>> | null>(null); const [missing, setMissing] = useState(false); const [done, setDone] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ opening_id: '', name: '', email: '', phone: '', consent: false });
  const load = useLoad(async () => { try { setV(await hr.talent.careersView(slug)); } catch { setMissing(true); } return 1; }, [slug]); void load;
  const title = L({ en: 'Work with us', ar: 'انضم إلينا' });
  return (
    <Shell title={title}>
      {missing ? <Banner tone="warning" title={L({ en: 'We could not find this page', ar: 'لم نجد هذه الصفحة' })} body="" /> : !v ? <Text>…</Text> : done ? <Banner tone="success" title={L({ en: 'Thank you. We received your application.', ar: 'شكرًا لك. استلمنا طلبك.' })} body="" /> : (
        <Stack gap={3}><Text variant="h1" level={1}>{title}</Text>{v.intro ? <Text>{v.intro}</Text> : null}{err ? <Banner tone="danger" body={err} /> : null}
          {v.openings.length === 0 ? <Text tone="text-muted">{L({ en: 'No open jobs right now.', ar: 'لا توجد وظائف مفتوحة الآن.' })}</Text> : <Card style={{ gap: 8 }}>
            <Select label={L({ en: 'Job', ar: 'الوظيفة' })} value={f.opening_id} onChange={(x) => setF({ ...f, opening_id: x })} options={v.openings.map((o) => ({ value: o.id, label: isRTL && o.title_ar ? o.title_ar : o.title_en }))} />
            <TextField label={L({ en: 'Full name', ar: 'الاسم الكامل' })} value={f.name} onChangeText={(x) => setF({ ...f, name: x })} />
            <TextField label={L({ en: 'Email', ar: 'البريد الإلكتروني' })} value={f.email} onChangeText={(x) => setF({ ...f, email: x })} ltr inputMode="email" />
            <TextField label={L({ en: 'Phone', ar: 'الهاتف' })} value={f.phone} onChangeText={(x) => setF({ ...f, phone: x })} ltr inputMode="tel" />
            <Checkbox label={L({ en: 'I agree that you keep my details for this recruitment', ar: 'أوافق على أن تحتفظوا ببياناتي لهذا التوظيف' })} checked={f.consent} onChange={(x) => setF({ ...f, consent: x })} />
            <Button label={L({ en: 'Apply', ar: 'قدّم الآن' })} onPress={() => { setErr(null); hr.talent.careersApply(slug, f).then(() => setDone(true), (e) => setErr(errText(e))); }} /></Card>}</Stack>)}
    </Shell>
  );
}
