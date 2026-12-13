import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { callStats, fmtDuration, OUTCOMES } from '@/core/collab';
import { api, type CallOutcome, type ChatChannel, type Meeting } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, EmptyState, Row as HRow, Select, Stack, Tabs, Text, TextField, useTheme, useWide } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const OUT: Record<CallOutcome, { en: string; ar: string }> = { answered: { en: 'Answered', ar: 'تم الرد' }, no_answer: { en: 'No answer', ar: 'لا رد' }, voicemail: { en: 'Voicemail', ar: 'بريد صوتي' }, busy: { en: 'Busy', ar: 'مشغول' }, wrong_number: { en: 'Wrong number', ar: 'رقم خاطئ' } };
const nameOf = (r: Record<string, unknown> | undefined) => (r ? `${String(r.first_name ?? '')} ${String(r.last_name ?? '')}`.trim() || String(r.email ?? '') : '');
const useRun = (setErr: (s: string | null) => void, setMsg: (s: string | null) => void, bump: () => void) => { const errText = useErrorText(); return async (f: () => Promise<unknown>, ok = '') => { setErr(null); setMsg(null); try { await f(); if (ok) setMsg(ok); bump(); } catch (e) { setErr(errText(e)); } }; };
const Notes = ({ err, msg }: { err: string | null; msg: string | null }) => <>{err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}</>;

export function CollabScreen() {
  const { L } = useI18n(); const me = useLoad(() => api.collab.me(), []); const [tab, setTab] = useState<'calls' | 'meet' | 'chat'>('calls'); const title = L({ en: 'Calls, meetings and chat', ar: 'المكالمات والاجتماعات والدردشة' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>;
  if (!me.data.read) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'calls', label: L({ en: 'Calls', ar: 'المكالمات' }) }, { value: 'meet', label: L({ en: 'Meetings', ar: 'الاجتماعات' }) }, { value: 'chat', label: L({ en: 'Team chat', ar: 'دردشة الفريق' }) }]} />
      {tab === 'calls' ? <Calls create={me.data.create} /> : tab === 'meet' ? <Meetings create={me.data.create} /> : <Chat create={me.data.create} />}
    </Page>
  );
}

function Calls({ create }: { create: boolean }) {
  const { L, dateTime, isRTL } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const calls = useLoad(() => api.collab.calls(), [v]); const contacts = useLoad(() => api.list('contact'), []); const leads = useLoad(() => api.list('lead'), []);
  const [type, setType] = useState<'contact' | 'lead'>('contact'); const [who, setWho] = useState(''); const [dir, setDir] = useState<'in' | 'out'>('out'); const [mins, setMins] = useState('0'); const [oc, setOc] = useState<CallOutcome>('answered'); const [note, setNote] = useState('');
  const stats = callStats(calls.data ?? []); const lookup = (c: { contact_id: string | null; lead_id: string | null }) => nameOf((c.contact_id ? contacts.data : leads.data)?.find((x) => x.id === (c.contact_id ?? c.lead_id)));
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      <HRow gap={2} wrap><Badge tone="info" label={`${L({ en: 'Calls', ar: 'المكالمات' })}: ${stats.total}`} /><Badge tone="success" label={`${L({ en: 'Answered', ar: 'تم الرد' })}: ${stats.rate}%`} /><Badge tone="accent" label={`${L({ en: 'Talk time', ar: 'وقت المحادثة' })}: ${fmtDuration(stats.talk, isRTL)}`} /><Badge tone="neutral" label={`${L({ en: 'Average', ar: 'المتوسط' })}: ${fmtDuration(stats.average, isRTL)}`} /></HRow>
      {create ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Log a call', ar: 'سجّل مكالمة' })}</Text>
        <Text variant="caption" tone="text-muted">{L({ en: 'This records a call that already happened. The app does not place calls; each logged call also appears on the person\'s timeline.', ar: 'يسجّل هذا مكالمة تمت بالفعل. التطبيق لا يجري المكالمات، وتظهر كل مكالمة مسجلة في سجل الشخص.' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 140 }}><Select label={L({ en: 'Person type', ar: 'نوع الشخص' })} value={type} onChange={(x) => { setType(x as 'contact' | 'lead'); setWho(''); }} options={[{ value: 'contact', label: L({ en: 'Contact', ar: 'جهة اتصال' }) }, { value: 'lead', label: L({ en: 'Lead', ar: 'عميل محتمل' }) }]} /></View>
          <View style={{ width: 240 }}><Select label={L({ en: 'Who was called', ar: 'من تم الاتصال به' })} value={who} onChange={setWho} placeholder="—" options={((type === 'contact' ? contacts.data : leads.data) ?? []).map((r) => ({ value: String(r.id), label: nameOf(r) }))} /></View>
          <View style={{ width: 130 }}><Select label={L({ en: 'Direction', ar: 'الاتجاه' })} value={dir} onChange={(x) => setDir(x as 'in' | 'out')} options={[{ value: 'out', label: L({ en: 'Outgoing', ar: 'صادرة' }) }, { value: 'in', label: L({ en: 'Incoming', ar: 'واردة' }) }]} /></View>
          <View style={{ width: 150 }}><Select label={L({ en: 'Outcome', ar: 'النتيجة' })} value={oc} onChange={(x) => setOc(x as CallOutcome)} options={OUTCOMES.map((o) => ({ value: o, label: L(OUT[o]) }))} /></View><View style={{ width: 120 }}><TextField label={L({ en: 'Minutes', ar: 'الدقائق' })} value={mins} onChangeText={setMins} ltr inputMode="decimal" /></View></HRow>
        <TextField label={L({ en: 'Call notes', ar: 'ملاحظات المكالمة' })} value={note} onChangeText={setNote} multiline />
        <HRow gap={2}><Button label={L({ en: 'Log call', ar: 'سجّل المكالمة' })} disabled={!who} onPress={() => void run(async () => { await api.collab.logCall({ contact_id: type === 'contact' ? who : null, lead_id: type === 'lead' ? who : null, direction: dir, duration_s: Math.round((Number(mins) || 0) * 60), outcome: oc, note }); setNote(''); setMins('0'); }, L({ en: 'Call logged.', ar: 'تم تسجيل المكالمة.' }))} testID="cl-log" /></HRow></Card> : null}
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Recent calls', ar: 'آخر المكالمات' })}</Text>
        {(calls.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No calls logged yet.', ar: 'لا مكالمات مسجلة بعد.' })}</Text> : (calls.data ?? []).slice(0, 30).map((c) => <View key={c.id} style={{ gap: 2 }}><HRow gap={2} wrap><Text weight="600">{lookup(c)}</Text><Badge tone={c.outcome === 'answered' ? 'success' : 'neutral'} label={L(OUT[c.outcome])} /><Text tone="text-muted">{c.direction === 'in' ? L({ en: 'Incoming', ar: 'واردة' }) : L({ en: 'Outgoing', ar: 'صادرة' })} · {fmtDuration(c.duration_s, isRTL)} · {dateTime(c.called_at)}</Text></HRow>{c.note ? <Text tone="text-muted">{c.note}</Text> : null}</View>)}</Card>
    </Stack>
  );
}

const dubai = (date: string, time: string) => new Date(`${date}T${time}:00+04:00`).toISOString();
function Meetings({ create }: { create: boolean }) {
  const { L, dateTime } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const list = useLoad(() => api.collab.meetings(), [v]); const users = useLoad(() => api.users().catch(() => []), []); const contacts = useLoad(() => api.list('contact'), []);
  const [title, setTitle] = useState(''); const [date, setDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10)); const [from, setFrom] = useState('10:00'); const [to, setTo] = useState('11:00'); const [place, setPlace] = useState(''); const [cid, setCid] = useState(''); const [agenda, setAgenda] = useState(''); const [att, setAtt] = useState<string[]>([]);
  const uname = (id: string | null) => users.data?.find((u) => u.id === id)?.name ?? '';
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      {create ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Schedule a meeting', ar: 'حدد موعد اجتماع' })}</Text>
        <HRow gap={2} wrap><View style={{ flex: 1, minWidth: 220 }}><TextField label={L({ en: 'Meeting title', ar: 'عنوان الاجتماع' })} value={title} onChangeText={setTitle} /></View><View style={{ width: 150 }}><TextField label={L({ en: 'Date (YYYY-MM-DD)', ar: 'التاريخ' })} value={date} onChangeText={setDate} ltr /></View><View style={{ width: 100 }}><TextField label={L({ en: 'From (Dubai)', ar: 'من' })} value={from} onChangeText={setFrom} ltr /></View><View style={{ width: 100 }}><TextField label={L({ en: 'To (Dubai)', ar: 'إلى' })} value={to} onChangeText={setTo} ltr /></View></HRow>
        <HRow gap={2} wrap><View style={{ width: 240 }}><TextField label={L({ en: 'Place or video link', ar: 'المكان أو رابط الفيديو' })} value={place} onChangeText={setPlace} /></View><View style={{ width: 240 }}><Select label={L({ en: 'About this contact', ar: 'بخصوص جهة الاتصال' })} value={cid} onChange={setCid} placeholder={L({ en: 'Nobody in particular', ar: 'لا أحد محدد' })} options={(contacts.data ?? []).map((c) => ({ value: String(c.id), label: nameOf(c) }))} /></View></HRow>
        <TextField label={L({ en: 'Agenda', ar: 'جدول الأعمال' })} value={agenda} onChangeText={setAgenda} multiline />
        <Text weight="600">{L({ en: 'Who is invited', ar: 'المدعوون' })}</Text><HRow gap={3} wrap>{(users.data ?? []).map((u) => <Checkbox key={u.id} label={u.name} checked={att.includes(u.id)} onChange={(on) => setAtt(on ? [...att, u.id] : att.filter((x) => x !== u.id))} />)}</HRow>
        <HRow gap={2}><Button label={L({ en: 'Schedule meeting', ar: 'حدد الاجتماع' })} disabled={!title.trim() || !date} onPress={() => void run(async () => { await api.collab.saveMeeting(null, { title, starts_at: dubai(date, from), ends_at: dubai(date, to), location: place, contact_id: cid || null, lead_id: null, agenda, attendees: att }); setTitle(''); setAgenda(''); }, L({ en: 'Meeting scheduled.', ar: 'تم تحديد الاجتماع.' }))} testID="mt-save" /></HRow></Card> : null}
      {(list.data ?? []).length === 0 ? <EmptyState title={L({ en: 'No meetings yet', ar: 'لا اجتماعات بعد' })} body={L({ en: 'You see meetings you made or are invited to.', ar: 'ترى الاجتماعات التي أنشأتها أو دُعيت إليها.' })} /> : (list.data ?? []).map((m) => <MeetingCard key={m.id} m={m} create={create} uname={uname} cname={nameOf(contacts.data?.find((c) => c.id === m.contact_id))} run={run} dateTime={dateTime} />)}
    </Stack>
  );
}
function MeetingCard({ m, create, uname, cname, run, dateTime }: { m: Meeting; create: boolean; uname: (id: string | null) => string; cname: string; run: (f: () => Promise<unknown>, ok?: string) => Promise<void>; dateTime: (s: string) => string }) {
  const { L } = useI18n(); const [notes, setNotes] = useState(m.notes); const [text, setText] = useState(''); const [who, setWho] = useState('');
  return (
    <Card style={{ gap: 6 }}>
      <HRow gap={2} wrap><Text variant="h3" level={2}>{m.title}</Text><Badge tone={m.status === 'scheduled' ? 'info' : m.status === 'done' ? 'success' : 'neutral'} label={m.status === 'scheduled' ? L({ en: 'Scheduled', ar: 'مجدول' }) : m.status === 'done' ? L({ en: 'Done', ar: 'تم' }) : L({ en: 'Cancelled', ar: 'ملغي' })} /></HRow>
      <Text>{dateTime(m.starts_at)} – {dateTime(m.ends_at)}{m.location ? ` · ${m.location}` : ''}</Text>
      <Text tone="text-muted">{L({ en: 'With', ar: 'مع' })}: {m.attendees.map((a) => uname(a)).filter(Boolean).join(', ')}{cname ? ` · ${cname}` : ''}</Text>
      {m.agenda ? <Text>{m.agenda}</Text> : null}
      {m.actions.map((a) => <Checkbox key={a.id} label={`${a.text}${a.assignee_id ? ` (${uname(a.assignee_id)})` : ''}`} checked={a.done} disabled={!create} onChange={(d) => void run(() => api.collab.setActionDone(a.id, d))} />)}
      {create ? <><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 180 }}><TextField label={`${L({ en: 'New action item', ar: 'بند إجراء جديد' })} · ${m.title}`} value={text} onChangeText={setText} /></View><View style={{ width: 180 }}><Select label={`${L({ en: 'Assigned to', ar: 'مسند إلى' })} · ${m.title}`} value={who} onChange={setWho} placeholder="—" options={m.attendees.map((a) => ({ value: a, label: uname(a) }))} /></View>
        <Button size="sm" variant="secondary" label={L({ en: 'Add action', ar: 'أضف إجراء' })} accessibilityLabel={`${L({ en: 'Add action', ar: 'أضف إجراء' })} ${m.title}`} disabled={!text.trim()} onPress={() => void run(async () => { await api.collab.addAction(m.id, text, who || null); setText(''); setWho(''); })} /></HRow>
        <TextField label={`${L({ en: 'Meeting notes', ar: 'ملاحظات الاجتماع' })} · ${m.title}`} value={notes} onChangeText={setNotes} multiline />
        <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Save notes', ar: 'احفظ الملاحظات' })} accessibilityLabel={`${L({ en: 'Save notes', ar: 'احفظ الملاحظات' })} ${m.title}`} disabled={notes === m.notes} onPress={() => void run(() => api.collab.saveNotes(m.id, notes), L({ en: 'Notes saved.', ar: 'تم حفظ الملاحظات.' }))} />
          {m.status === 'scheduled' ? <><Button size="sm" label={L({ en: 'Mark done', ar: 'تم' })} accessibilityLabel={`${L({ en: 'Mark done', ar: 'تم' })} ${m.title}`} onPress={() => void run(() => api.collab.setMeetingStatus(m.id, 'done'))} /><Button size="sm" variant="ghost" label={L({ en: 'Cancel meeting', ar: 'ألغِ الاجتماع' })} accessibilityLabel={`${L({ en: 'Cancel meeting', ar: 'ألغِ الاجتماع' })} ${m.title}`} onPress={() => void run(() => api.collab.setMeetingStatus(m.id, 'cancelled'))} /></> : <Button size="sm" variant="ghost" label={L({ en: 'Reopen', ar: 'أعد الفتح' })} accessibilityLabel={`${L({ en: 'Reopen', ar: 'أعد الفتح' })} ${m.title}`} onPress={() => void run(() => api.collab.setMeetingStatus(m.id, 'scheduled'))} />}</HRow></> : null}
    </Card>
  );
}

function Chat({ create }: { create: boolean }) {
  const { L, dateTime } = useI18n(); const { c } = useTheme(); const wide = useWide(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const chans = useLoad(() => api.collab.channels(), [v]); const users = useLoad(() => api.users().catch(() => []), []); const [sel, setSel] = useState<string | null>(null); const [body, setBody] = useState(''); const [nn, setNn] = useState(''); const [dm, setDm] = useState('');
  const cur = (chans.data ?? []).find((x) => x.id === sel) ?? (wide ? chans.data?.[0] : undefined) ?? null; const msgs = useLoad(() => (cur ? api.collab.chatMessages(cur.id) : Promise.resolve([])), [cur?.id, v]);
  const me = api.session()?.user.id; const uname = (id: string | null) => users.data?.find((u) => u.id === id)?.name ?? '';
  useEffect(() => { const t = setInterval(() => setV((x) => x + 1), 5000); return () => clearInterval(t); }, []);
  useEffect(() => { if (cur && cur.unread) void api.collab.markChatRead(cur.id).then(() => setV((x) => x + 1)); }, [cur?.id, cur?.unread]);
  const title = (ch: ChatChannel) => (ch.kind === 'channel' ? `# ${ch.name}` : uname(ch.member_ids.find((x) => x !== me) ?? null) || L({ en: 'Direct chat', ar: 'محادثة مباشرة' }));
  const list = (
    <Stack gap={2} style={{ width: wide ? 260 : '100%' }}>
      {(chans.data ?? []).map((ch) => <Button key={ch.id} variant={cur?.id === ch.id ? 'primary' : 'secondary'} label={`${title(ch)}${ch.unread ? ` (${ch.unread})` : ''}`} accessibilityLabel={`${title(ch)}${ch.unread ? ` (${ch.unread})` : ''}`} onPress={() => setSel(ch.id)} />)}
      {create ? <><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 120 }}><TextField label={L({ en: 'New channel name', ar: 'اسم القناة الجديدة' })} value={nn} onChangeText={setNn} /></View><Button size="sm" variant="secondary" label={L({ en: 'Create channel', ar: 'أنشئ القناة' })} disabled={!nn.trim()} onPress={() => void run(async () => { setSel(await api.collab.createChannel(nn)); setNn(''); })} /></HRow>
        <Select label={L({ en: 'Start a direct chat', ar: 'ابدأ محادثة مباشرة' })} value={dm} onChange={(x) => { setDm(''); if (x) void run(async () => setSel(await api.collab.openDm(x))); }} placeholder="—" options={(users.data ?? []).filter((u) => u.id !== me).map((u) => ({ value: u.id, label: u.name }))} /></> : null}
    </Stack>
  );
  return (
    <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 16, alignItems: 'flex-start' }}>
        {wide || !cur ? list : null}
        {cur ? <Card style={{ flex: 1, width: wide ? undefined : '100%', gap: 8 }}>
          <HRow gap={2} wrap>{wide ? null : <Button size="sm" variant="ghost" label={L({ en: 'Back to channels', ar: 'العودة للقنوات' })} onPress={() => setSel(null)} />}<Text variant="h3" level={2}>{title(cur)}</Text></HRow>
          <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ gap: 6 }} tabIndex={0} accessibilityLabel={L({ en: 'Chat messages', ar: 'رسائل الدردشة' })}>
            {(msgs.data ?? []).map((m) => <View key={m.id} style={{ alignSelf: m.sender_id === me ? 'flex-end' : 'flex-start', maxWidth: '85%', backgroundColor: m.sender_id === me ? c.accent : c['surface-2'], borderRadius: 12, padding: 10 }}><Text variant="caption" tone={m.sender_id === me ? 'on-accent' : 'text-muted'}>{uname(m.sender_id)} · {dateTime(m.created_at)}</Text><Text tone={m.sender_id === me ? 'on-accent' : 'text'}>{m.body}</Text></View>)}
          </ScrollView>
          {create ? <><TextField label={L({ en: 'Message', ar: 'الرسالة' })} value={body} onChangeText={setBody} multiline /><HRow gap={2}><Button label={L({ en: 'Send message', ar: 'أرسل الرسالة' })} disabled={!body.trim()} onPress={() => void run(async () => { await api.collab.send(cur.id, body); setBody(''); })} testID="ch-send" /></HRow></> : null}
        </Card> : null}
      </View>
    </Stack>
  );
}
