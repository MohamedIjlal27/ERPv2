import { useState } from 'react';
import { View } from 'react-native';
import { FORM_KEYS, ratingSummary } from '@/core/outreach';
import { api, type Cadence, type CadenceStep, type FormField, type FormKey, type OutForm } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, BarChart, Button, Card, Checkbox, DeniedState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const KEY_LABEL: Record<FormKey, { en: string; ar: string }> = { first_name: { en: 'First name', ar: 'الاسم الأول' }, last_name: { en: 'Last name', ar: 'اسم العائلة' }, company_name: { en: 'Company', ar: 'الشركة' }, email: { en: 'Email', ar: 'البريد' }, phone: { en: 'Phone', ar: 'الهاتف' }, message: { en: 'Message', ar: 'الرسالة' } };
const num = (v: string) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? x : 0; };

export function OutreachScreen() {
  const { L } = useI18n(); const me = useLoad(() => api.outreach.me(), []); const [tab, setTab] = useState<'cad' | 'forms' | 'rev'>('cad'); const title = L({ en: 'Follow-ups and forms', ar: 'المتابعات والنماذج' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>;
  if (!me.data.read) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'cad', label: L({ en: 'Cadences', ar: 'تسلسلات المتابعة' }) }, { value: 'forms', label: L({ en: 'Forms', ar: 'النماذج' }) }, { value: 'rev', label: L({ en: 'Reviews', ar: 'التقييمات' }) }]} />
      {tab === 'cad' ? <Cadences create={me.data.create} edit={me.data.edit} /> : tab === 'forms' ? <Forms edit={me.data.edit} /> : <Reviews create={me.data.create} edit={me.data.edit} />}
    </Page>
  );
}
const useRun = (setErr: (s: string | null) => void, setMsg: (s: string | null) => void, bump: () => void) => { const errText = useErrorText(); return async (f: () => Promise<unknown>, ok = '') => { setErr(null); setMsg(null); try { await f(); if (ok) setMsg(ok); bump(); } catch (e) { setErr(errText(e)); } }; };
const Notes = ({ err, msg }: { err: string | null; msg: string | null }) => <>{err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}</>;

function Cadences({ create, edit }: { create: boolean; edit: boolean }) {
  const { L } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const cads = useLoad(() => api.outreach.cadences(), [v]); const ens = useLoad(() => api.outreach.enrollments(), [v]); const leads = useLoad(() => api.list('lead'), []); const contacts = useLoad(() => api.list('contact'), []);
  const [id, setId] = useState<string | null>(null); const [name, setName] = useState(''); const [active, setActive] = useState(true); const [steps, setSteps] = useState<CadenceStep[]>([{ day: 0, kind: 'task', title: '', body: '' }]);
  const [ec, setEc] = useState(''); const [et, setEt] = useState<'lead' | 'contact'>('lead'); const [es, setEs] = useState('');
  const load = (c: Cadence | null) => { setId(c?.id ?? null); setName(c?.name ?? ''); setActive(c?.active ?? true); setSteps(c ? c.steps.map((s) => ({ ...s })) : [{ day: 0, kind: 'task', title: '', body: '' }]); };
  const setStep = (i: number, p: Partial<CadenceStep>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const who = (type: string, sid: string) => { const r = (type === 'lead' ? leads.data : contacts.data)?.find((x) => x.id === sid); return r ? `${String(r.first_name ?? '')} ${String(r.last_name ?? '')}`.trim() : sid; };
  const nameOf = (r: Record<string, unknown>) => `${String(r.first_name ?? '')} ${String(r.last_name ?? '')}`.trim() || String(r.email ?? r.id);
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      <Text tone="text-muted">{L({ en: 'A cadence is a list of follow-up steps after a day count. A task step makes a task for the owner; a message step writes to the person\'s inbox (demo channel). When a person writes back, their cadence stops.', ar: 'التسلسل قائمة خطوات متابعة بعد عدد من الأيام. خطوة المهمة تنشئ مهمة للمالك، وخطوة الرسالة تكتب في صندوق الشخص (قناة تجريبية). عندما يرد الشخص يتوقف تسلسله.' })}</Text>
      {(cads.data ?? []).map((c) => <Card key={c.id} style={{ gap: 4 }}><HRow gap={2} wrap><Text weight="600">{c.name}</Text>{!c.active ? <Badge tone="warning" label={L({ en: 'Off', ar: 'متوقف' })} /> : null}<Badge tone="info" label={`${c.steps.length} ${L({ en: 'steps', ar: 'خطوات' })}`} /></HRow>
        {c.steps.map((s, i) => <Text key={i} tone="text-muted">{L({ en: 'Day', ar: 'اليوم' })} {s.day} · {s.kind === 'task' ? L({ en: 'Task', ar: 'مهمة' }) : L({ en: 'Message', ar: 'رسالة' })} · {s.title}</Text>)}
        {edit ? <HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${c.name}`} onPress={() => load(c)} /><Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'حذف' })} ${c.name}`} onPress={() => void run(() => api.outreach.deleteCadence(c.id))} /></HRow> : null}</Card>)}
      {edit ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{id ? L({ en: 'Edit cadence', ar: 'تعديل التسلسل' }) : L({ en: 'New cadence', ar: 'تسلسل جديد' })}</Text>
        <View style={{ maxWidth: 360 }}><TextField label={L({ en: 'Cadence name', ar: 'اسم التسلسل' })} value={name} onChangeText={setName} /></View>
        {steps.map((s, i) => <Card key={i} tone="muted" style={{ gap: 6 }}><HRow gap={2} wrap><View style={{ width: 90 }}><TextField label={`${L({ en: 'Day', ar: 'اليوم' })} ${i + 1}`} value={String(s.day)} onChangeText={(t) => setStep(i, { day: num(t) })} ltr inputMode="numeric" /></View><View style={{ width: 150 }}><Select label={`${L({ en: 'Step type', ar: 'نوع الخطوة' })} ${i + 1}`} value={s.kind} onChange={(x) => setStep(i, { kind: x as 'task' | 'message' })} options={[{ value: 'task', label: L({ en: 'Task', ar: 'مهمة' }) }, { value: 'message', label: L({ en: 'Message', ar: 'رسالة' }) }]} /></View><View style={{ flex: 1, minWidth: 180 }}><TextField label={`${L({ en: 'Step title', ar: 'عنوان الخطوة' })} ${i + 1}`} value={s.title} onChangeText={(t) => setStep(i, { title: t })} /></View></HRow>
          {s.kind === 'message' ? <TextField label={`${L({ en: 'Step message', ar: 'نص الرسالة' })} ${i + 1}`} value={s.body} onChangeText={(t) => setStep(i, { body: t })} multiline hint="{{first_name}} {{last_name}} {{company}}" /> : null}
          {steps.length > 1 ? <HRow gap={2}><Button size="sm" variant="ghost" label={L({ en: 'Remove step', ar: 'احذف الخطوة' })} accessibilityLabel={`${L({ en: 'Remove step', ar: 'احذف الخطوة' })} ${i + 1}`} onPress={() => setSteps(steps.filter((_, j) => j !== i))} /></HRow> : null}</Card>)}
        <Checkbox label={L({ en: 'Cadence is active', ar: 'التسلسل مفعّل' })} checked={active} onChange={setActive} />
        <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Add step', ar: 'أضف خطوة' })} onPress={() => setSteps([...steps, { day: steps[steps.length - 1]?.day ?? 0, kind: 'task', title: '', body: '' }])} />
          <Button label={id ? L({ en: 'Save cadence', ar: 'احفظ التسلسل' }) : L({ en: 'Add cadence', ar: 'أضف التسلسل' })} disabled={!name.trim()} onPress={() => void run(async () => { await api.outreach.saveCadence(id, { name, active, steps }); load(null); }, L({ en: 'Cadence saved.', ar: 'تم حفظ التسلسل.' }))} testID="oc-save" />{id ? <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => load(null)} /> : null}</HRow></Card> : null}
      {create ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Enrol someone', ar: 'سجّل شخصا' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 220 }}><Select label={L({ en: 'Cadence to start', ar: 'التسلسل' })} value={ec} onChange={setEc} placeholder="—" options={(cads.data ?? []).filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))} /></View>
          <View style={{ width: 140 }}><Select label={L({ en: 'Type', ar: 'النوع' })} value={et} onChange={(x) => { setEt(x as 'lead' | 'contact'); setEs(''); }} options={[{ value: 'lead', label: L({ en: 'Lead', ar: 'عميل محتمل' }) }, { value: 'contact', label: L({ en: 'Contact', ar: 'جهة اتصال' }) }]} /></View>
          <View style={{ width: 240 }}><Select label={L({ en: 'Person', ar: 'الشخص' })} value={es} onChange={setEs} placeholder="—" options={((et === 'lead' ? leads.data : contacts.data) ?? []).filter((r) => et !== 'lead' || r.status !== 'converted').map((r) => ({ value: String(r.id), label: nameOf(r) }))} /></View></HRow>
        <HRow gap={2} wrap><Button label={L({ en: 'Enrol', ar: 'سجّل' })} disabled={!ec || !es} onPress={() => void run(async () => { await api.outreach.enroll(ec, et, es); setEs(''); }, L({ en: 'Enrolled.', ar: 'تم التسجيل.' }))} testID="oc-enrol" />
          <Button variant="secondary" label={L({ en: 'Run due steps now', ar: 'نفّذ الخطوات المستحقة الآن' })} onPress={() => void run(async () => { const n = await api.outreach.runCadences(); setMsg(`${n} ${L({ en: 'steps ran.', ar: 'خطوات نُفّذت.' })}`); })} testID="oc-run" /></HRow>
        <Text variant="caption" tone="text-muted">{L({ en: 'A scheduled job would run the due steps every morning; this button does the same by hand.', ar: 'ستشغّل مهمة مجدولة الخطوات المستحقة كل صباح، وهذا الزر يفعل ذلك يدويا.' })}</Text></Card> : null}
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'People in cadences', ar: 'الأشخاص في التسلسلات' })}</Text>
        {(ens.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'Nobody is enrolled yet.', ar: 'لا أحد مسجّل بعد.' })}</Text> : (ens.data ?? []).map((e) => { const c = cads.data?.find((x) => x.id === e.cadence_id); const nm = who(e.subject_type, e.subject_id); return (
          <HRow key={e.id} gap={2} wrap><Text>{nm}</Text><Text tone="text-muted">{c?.name ?? ''} · {L({ en: 'step', ar: 'خطوة' })} {Math.min(e.step_index + 1, c?.steps.length ?? 1)}/{c?.steps.length ?? 0}</Text>
            <Badge tone={e.status === 'active' ? 'success' : e.status === 'done' ? 'info' : 'neutral'} label={e.status === 'active' ? L({ en: 'Active', ar: 'نشط' }) : e.status === 'done' ? L({ en: 'Finished', ar: 'منتهٍ' }) : `${L({ en: 'Stopped', ar: 'متوقف' })}${e.stopped_reason ? `: ${e.stopped_reason}` : ''}`} />
            {create && e.status === 'active' ? <Button size="sm" variant="ghost" label={L({ en: 'Stop', ar: 'أوقف' })} accessibilityLabel={`${L({ en: 'Stop', ar: 'أوقف' })} ${nm}`} onPress={() => void run(() => api.outreach.stopEnrollment(e.id))} /> : null}</HRow>); })}</Card>
    </Stack>
  );
}

function Forms({ edit }: { edit: boolean }) {
  const { L, dateTime } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const forms = useLoad(() => api.outreach.forms(), [v]); const cads = useLoad(() => api.outreach.cadences(), []); const [view, setView] = useState<string | null>(null); const subs = useLoad(() => (view ? api.outreach.submissions(view) : Promise.resolve([])), [view, v]);
  const blank = () => ({ id: null as string | null, name: '', slug: '', title: '', intro: '', thanks: 'Thank you. We will be in touch.', consent: '', cad: '', active: true, fields: { first_name: { on: true, label: 'Your name', req: true }, last_name: { on: false, label: 'Last name', req: false }, company_name: { on: false, label: 'Company', req: false }, email: { on: true, label: 'Email', req: true }, phone: { on: true, label: 'Phone', req: false }, message: { on: true, label: 'How can we help?', req: false } } as Record<FormKey, { on: boolean; label: string; req: boolean }> });
  const [f, setF] = useState(blank);
  const open = (x: OutForm) => setF({ id: x.id, name: x.name, slug: x.slug, title: x.title, intro: x.intro, thanks: x.thanks, consent: x.consent_text, cad: x.cadence_id ?? '', active: x.active, fields: Object.fromEntries(FORM_KEYS.map((k) => { const y = x.fields.find((z) => z.key === k); return [k, { on: !!y, label: y?.label ?? L(KEY_LABEL[k]), req: y?.required ?? false }]; })) as never });
  const fields = (): FormField[] => FORM_KEYS.filter((k) => f.fields[k].on).map((k) => ({ key: k, label: f.fields[k].label, required: f.fields[k].req, type: k === 'email' ? 'email' : k === 'phone' ? 'phone' : k === 'message' ? 'textarea' : 'text' }));
  const set = (p: Partial<ReturnType<typeof blank>>) => setF({ ...f, ...p });
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      <Text tone="text-muted">{L({ en: 'A form has its own public page. Each submission makes a lead (or reuses the lead with the same email), records marketing consent only if the box is ticked, and can start a cadence.', ar: 'لكل نموذج صفحة عامة. كل إرسال ينشئ عميلا محتملا (أو يعيد استخدام العميل بنفس البريد)، ويسجّل موافقة التسويق فقط إذا حُدد المربع، ويمكنه بدء تسلسل متابعة.' })}</Text>
      {(forms.data ?? []).map((x) => <Card key={x.id} style={{ gap: 4 }}><HRow gap={2} wrap><Text weight="600">{x.name}</Text>{!x.active ? <Badge tone="warning" label={L({ en: 'Off', ar: 'متوقف' })} /> : null}<Badge tone="info" label={`${x.submissions} ${L({ en: 'submissions', ar: 'إرسالات' })}`} /></HRow><Text tone="text-muted" style={{ writingDirection: 'ltr' }}>/f/{x.slug}</Text>
        <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'View submissions', ar: 'عرض الإرسالات' })} accessibilityLabel={`${L({ en: 'View submissions', ar: 'عرض الإرسالات' })} ${x.name}`} onPress={() => setView(view === x.id ? null : x.id)} />{edit ? <><Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${x.name}`} onPress={() => open(x)} /><Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'حذف' })} ${x.name}`} onPress={() => void run(() => api.outreach.deleteForm(x.id))} /></> : null}</HRow>
        {view === x.id ? ((subs.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No submissions yet.', ar: 'لا إرسالات بعد.' })}</Text> : (subs.data ?? []).slice(0, 10).map((s) => <Text key={s.id}>{dateTime(s.created_at)} · {Object.values(s.values).filter(Boolean).join(' · ')}</Text>)) : null}</Card>)}
      {edit ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{f.id ? L({ en: 'Edit form', ar: 'تعديل النموذج' }) : L({ en: 'New form', ar: 'نموذج جديد' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 220 }}><TextField label={L({ en: 'Form name', ar: 'اسم النموذج' })} value={f.name} onChangeText={(t) => set({ name: t })} /></View><View style={{ width: 220 }}><TextField label={L({ en: 'Page address (letters, numbers, dashes)', ar: 'عنوان الصفحة' })} value={f.slug} onChangeText={(t) => set({ slug: t.toLowerCase() })} ltr /></View></HRow>
        <TextField label={L({ en: 'Page title', ar: 'عنوان الصفحة' })} value={f.title} onChangeText={(t) => set({ title: t })} /><TextField label={L({ en: 'Introduction', ar: 'مقدمة' })} value={f.intro} onChangeText={(t) => set({ intro: t })} multiline />
        {FORM_KEYS.map((k) => <HRow key={k} gap={3} wrap><Checkbox label={`${L({ en: 'Ask for', ar: 'اطلب' })} ${L(KEY_LABEL[k])}`} checked={f.fields[k].on} onChange={(on) => set({ fields: { ...f.fields, [k]: { ...f.fields[k], on } } })} />
          {f.fields[k].on ? <><View style={{ width: 200 }}><TextField label={`${L(KEY_LABEL[k])} ${L({ en: 'label', ar: 'التسمية' })}`} value={f.fields[k].label} onChangeText={(t) => set({ fields: { ...f.fields, [k]: { ...f.fields[k], label: t } } })} /></View><Checkbox label={`${L(KEY_LABEL[k])} ${L({ en: 'is required', ar: 'مطلوب' })}`} checked={f.fields[k].req} onChange={(req) => set({ fields: { ...f.fields, [k]: { ...f.fields[k], req } } })} /></> : null}</HRow>)}
        <TextField label={L({ en: 'Marketing consent text (leave empty for no tick box)', ar: 'نص موافقة التسويق' })} value={f.consent} onChangeText={(t) => set({ consent: t })} /><TextField label={L({ en: 'Thank-you message', ar: 'رسالة الشكر' })} value={f.thanks} onChangeText={(t) => set({ thanks: t })} />
        <View style={{ maxWidth: 300 }}><Select label={L({ en: 'Start this cadence for new leads', ar: 'ابدأ هذا التسلسل للعملاء الجدد' })} value={f.cad} onChange={(x) => set({ cad: x })} placeholder={L({ en: 'None', ar: 'لا شيء' })} options={(cads.data ?? []).map((c) => ({ value: c.id, label: c.name }))} /></View>
        <Checkbox label={L({ en: 'Form is active', ar: 'النموذج مفعّل' })} checked={f.active} onChange={(a) => set({ active: a })} />
        <HRow gap={2}><Button label={f.id ? L({ en: 'Save form', ar: 'احفظ النموذج' }) : L({ en: 'Add form', ar: 'أضف النموذج' })} disabled={!f.name.trim() || !f.slug.trim()} onPress={() => void run(async () => { await api.outreach.saveForm(f.id, { name: f.name, slug: f.slug, title: f.title, intro: f.intro, thanks: f.thanks, consent_text: f.consent, fields: fields(), cadence_id: f.cad || null, owner_id: null, active: f.active }); setF(blank()); }, L({ en: 'Form saved.', ar: 'تم حفظ النموذج.' }))} testID="of-save" />{f.id ? <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setF(blank())} /> : null}</HRow></Card> : null}
    </Stack>
  );
}

function Reviews({ create, edit }: { create: boolean; edit: boolean }) {
  const { L, dateTime } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const st = useLoad(() => api.outreach.reviewSetting(), [v]); const rows = useLoad(() => api.outreach.reviews(), [v]); const contacts = useLoad(() => api.list('contact'), []); const [cid, setCid] = useState('');
  const [url, setUrl] = useState<string | null>(null); const [thr, setThr] = useState<string | null>(null); const [text, setText] = useState<string | null>(null);
  const sum = ratingSummary(rows.data ?? []); const nameOf = (id: string) => { const r = contacts.data?.find((x) => x.id === id); return r ? `${String(r.first_name ?? '')} ${String(r.last_name ?? '')}`.trim() : ''; };
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      <HRow gap={2} wrap><Badge tone="info" label={`${L({ en: 'Requests', ar: 'الطلبات' })}: ${sum.sent}`} /><Badge tone="success" label={`${L({ en: 'Rated', ar: 'مقيّمة' })}: ${sum.rated}`} /><Badge tone="accent" label={`${L({ en: 'Average', ar: 'المتوسط' })}: ${sum.average || '—'}`} /></HRow>
      {sum.rated ? <BarChart title={L({ en: 'Ratings', ar: 'التقييمات' })} data={sum.dist.map((n, i) => ({ label: `${i + 1}★`, value: n }))} /> : null}
      {create ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Ask for a review', ar: 'اطلب تقييما' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 260 }}><Select label={L({ en: 'Customer to ask', ar: 'العميل' })} value={cid} onChange={setCid} placeholder="—" options={(contacts.data ?? []).map((c) => ({ value: String(c.id), label: `${String(c.first_name ?? '')} ${String(c.last_name ?? '')}`.trim() }))} /></View>
          <Button label={L({ en: 'Send review request', ar: 'أرسل طلب التقييم' })} disabled={!cid} onPress={() => void run(async () => { await api.outreach.requestReview(cid); setCid(''); }, L({ en: 'Request sent to the inbox.', ar: 'أُرسل الطلب إلى الصندوق.' }))} testID="or-send" /></HRow></Card> : null}
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Requests and answers', ar: 'الطلبات والإجابات' })}</Text>
        {(rows.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No review requests yet.', ar: 'لا طلبات تقييم بعد.' })}</Text> : (rows.data ?? []).map((r) => <View key={r.id} style={{ gap: 2 }}><HRow gap={2} wrap><Text weight="600">{nameOf(r.contact_id)}</Text>{r.status === 'rated' ? <Badge tone={(r.rating ?? 0) >= (st.data?.review_threshold ?? 4) ? 'success' : 'danger'} label={`${r.rating}★`} /> : <Badge tone="neutral" label={L({ en: 'Waiting', ar: 'بالانتظار' })} />}<Text variant="caption" tone="text-muted">{dateTime(r.created_at)}</Text></HRow>{r.comment ? <Text tone="text-muted">{r.comment}</Text> : null}{r.status === 'sent' ? <Text variant="caption" tone="text-muted" style={{ writingDirection: 'ltr' }}>/r/{r.token}</Text> : null}</View>)}</Card>
      {edit && st.data ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Review settings', ar: 'إعدادات التقييم' })}</Text>
        <TextField label={L({ en: 'Where happy customers are sent (https link)', ar: 'رابط توجيه العملاء الراضين' })} value={url ?? st.data.review_url} onChangeText={setUrl} ltr /><View style={{ width: 200 }}><TextField label={L({ en: 'Happy from (stars)', ar: 'راضٍ من (نجوم)' })} value={thr ?? String(st.data.review_threshold)} onChangeText={setThr} ltr inputMode="numeric" /></View>
        <TextField label={L({ en: 'Request message', ar: 'نص الطلب' })} value={text ?? st.data.review_message} onChangeText={setText} multiline hint="{{first_name}} {{link}}" />
        <Text variant="caption" tone="text-muted">{L({ en: 'Ratings below the line make a follow-up task for the customer\'s owner and are never sent to the public link.', ar: 'التقييمات دون الحد تنشئ مهمة متابعة لمالك العميل ولا تُوجَّه إلى الرابط العام.' })}</Text>
        <HRow gap={2}><Button label={L({ en: 'Save review settings', ar: 'احفظ إعدادات التقييم' })} onPress={() => void run(() => api.outreach.saveReviewSetting({ review_url: url ?? st.data!.review_url, review_threshold: num(thr ?? String(st.data!.review_threshold)), review_message: text ?? st.data!.review_message }), L({ en: 'Settings saved.', ar: 'تم حفظ الإعدادات.' }))} testID="or-save" /></HRow></Card> : null}
    </Stack>
  );
}
