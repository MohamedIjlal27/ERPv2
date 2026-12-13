import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { cleanKeywords, PLACEHOLDERS, render } from '@/core/inbox';
import { api, type BotFlow, type MsgChannel, type MsgTemplate, type MsgThread } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, EmptyState, Row as HRow, Select, Stack, Tabs, Text, TextField, useTheme, useWide } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const CH: Record<MsgChannel, { en: string; ar: string }> = { whatsapp: { en: 'WhatsApp', ar: 'واتساب' }, sms: { en: 'SMS', ar: 'رسائل نصية' }, email: { en: 'Email', ar: 'بريد' } };
const chOptions = (L: (p: { en: string; ar: string }) => string) => (['whatsapp', 'sms', 'email'] as const).map((c) => ({ value: c, label: L(CH[c]) }));

export function InboxScreen() {
  const { L } = useI18n(); const me = useLoad(() => api.inbox.me(), []); const [tab, setTab] = useState<'chats' | 'templates' | 'bot'>('chats'); const title = L({ en: 'Inbox', ar: 'صندوق الرسائل' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>;
  if (!me.data.read) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      <Banner tone="info" body={L({ en: 'This is a demo channel: messages stay inside the app and nothing is sent to WhatsApp, SMS or email. Connecting a real channel needs your provider account; the screens and rules here stay the same.', ar: 'هذه قناة تجريبية: تبقى الرسائل داخل التطبيق ولا يُرسل شيء إلى واتساب أو الرسائل النصية أو البريد. يتطلب ربط قناة حقيقية حساب مزوّد الخدمة، وتبقى الشاشات والقواعد كما هي.' })} />
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'chats', label: L({ en: 'Conversations', ar: 'المحادثات' }) }, { value: 'templates', label: L({ en: 'Templates', ar: 'القوالب' }) }, { value: 'bot', label: L({ en: 'Chatbot', ar: 'الروبوت' }) }]} />
      {tab === 'chats' ? <Chats canCreate={me.data.create} /> : tab === 'templates' ? <Templates canEdit={me.data.edit} /> : <Flows canEdit={me.data.edit} />}
    </Page>
  );
}

function Chats({ canCreate }: { canCreate: boolean }) {
  const { L, dateTime } = useI18n(); const { c } = useTheme(); const wide = useWide(); const errText = useErrorText(); const [v, setV] = useState(0); const [sel, setSel] = useState<string | null>(null); const [filter, setFilter] = useState<'open' | 'closed'>('open'); const [err, setErr] = useState<string | null>(null);
  const threads = useLoad(() => api.inbox.threads(), [v]); const users = useLoad(() => api.users().catch(() => []), []); const contacts = useLoad(() => api.list('contact'), []); const tpls = useLoad(() => api.inbox.templates(), []);
  const [demo, setDemo] = useState(false); const [dch, setDch] = useState<MsgChannel>('whatsapp'); const [dh, setDh] = useState('+971 50 123 4567'); const [dn, setDn] = useState(''); const [db, setDb] = useState('');
  const run = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setV((x) => x + 1); } catch (e) { setErr(errText(e)); } };
  const list = (threads.data ?? []).filter((t) => t.status === filter); const cur = (threads.data ?? []).find((t) => t.id === sel) ?? null; const userName = (id: string | null) => (id ? users.data?.find((u) => u.id === id)?.name ?? '' : '');
  const listPane = (
    <Stack gap={2} style={{ flex: wide ? undefined : 1, width: wide ? 320 : undefined }}>
      <Tabs label={L({ en: 'Status', ar: 'الحالة' })} value={filter} onChange={setFilter} options={[{ value: 'open', label: L({ en: 'Open', ar: 'مفتوحة' }) }, { value: 'closed', label: L({ en: 'Closed', ar: 'مغلقة' }) }]} />
      {list.length === 0 ? <EmptyState title={L({ en: 'No conversations here', ar: 'لا محادثات هنا' })} body={L({ en: 'Use the demo channel below to simulate a customer message.', ar: 'استخدم القناة التجريبية أدناه لمحاكاة رسالة من عميل.' })} /> : list.map((t) => (
        <Card key={t.id} style={{ gap: 2, borderColor: sel === t.id ? c.accent : c.border }}>
          <Button variant="ghost" label={`${t.display_name || t.handle}${t.unread ? ` (${t.unread})` : ''}`} accessibilityLabel={`${t.display_name || t.handle}${t.unread ? ` (${t.unread})` : ''}`} onPress={() => { setSel(t.id); if (t.unread) void api.inbox.markRead(t.id).then(() => setV((x) => x + 1)); }} />
          <Text variant="caption" tone="text-muted" numberOfLines={1}>{L(CH[t.channel])} · {t.last_text}</Text>
          <Text variant="caption" tone="text-muted">{dateTime(t.last_at)}{t.assignee_id ? ` · ${userName(t.assignee_id)}` : ''}</Text>
        </Card>))}
    </Stack>
  );
  return (
    <Stack gap={3}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 16, alignItems: 'flex-start' }}>
        {wide || !cur ? listPane : null}
        {cur ? <Thread t={cur} wide={wide} canCreate={canCreate} users={users.data ?? []} contacts={contacts.data ?? []} tpls={(tpls.data ?? []).filter((x) => x.active && x.channel === cur.channel)} run={run} onBack={() => setSel(null)} /> : wide ? <Card style={{ flex: 1 }}><Text tone="text-muted">{L({ en: 'Choose a conversation.', ar: 'اختر محادثة.' })}</Text></Card> : null}
      </View>
      {canCreate ? <Card style={{ gap: 8 }}>
        <HRow gap={2} justify="space-between" wrap><Text variant="h3" level={2}>{L({ en: 'Demo channel', ar: 'القناة التجريبية' })}</Text><Button size="sm" variant="secondary" label={demo ? L({ en: 'Hide', ar: 'إخفاء' }) : L({ en: 'Simulate a customer message', ar: 'حاكِ رسالة من عميل' })} onPress={() => setDemo(!demo)} /></HRow>
        {demo ? <><HRow gap={2} wrap><View style={{ width: 150 }}><Select label={L({ en: 'Channel', ar: 'القناة' })} value={dch} onChange={(x) => setDch(x as MsgChannel)} options={chOptions(L)} /></View><View style={{ width: 200 }}><TextField label={dch === 'email' ? L({ en: 'Email address', ar: 'البريد' }) : L({ en: 'Phone number', ar: 'رقم الهاتف' })} value={dh} onChangeText={setDh} ltr /></View><View style={{ width: 180 }}><TextField label={L({ en: 'Customer name', ar: 'اسم العميل' })} value={dn} onChangeText={setDn} /></View></HRow>
          <TextField label={L({ en: 'Customer message', ar: 'رسالة العميل' })} value={db} onChangeText={setDb} multiline />
          <HRow gap={2}><Button label={L({ en: 'Receive message', ar: 'استقبل الرسالة' })} disabled={!db.trim() || !dh.trim()} onPress={() => void run(async () => { const id = await api.inbox.receive(dch, dh, dn, db); setDb(''); setFilter('open'); setSel(id); })} testID="ib-receive" /></HRow></> : null}
      </Card> : null}
    </Stack>
  );
}

function Thread({ t, wide, canCreate, users, contacts, tpls, run, onBack }: { t: MsgThread; wide: boolean; canCreate: boolean; users: { id: string; name: string }[]; contacts: Record<string, unknown>[]; tpls: MsgTemplate[]; run: (f: () => Promise<unknown>) => Promise<void>; onBack: () => void }) {
  const { L, dateTime } = useI18n(); const { c } = useTheme(); const [v, setV] = useState(0); const msgs = useLoad(() => api.inbox.messages(t.id), [t.id, t.last_at, v]); const [body, setBody] = useState(''); const [tpl, setTpl] = useState('');
  const person = contacts.find((x) => x.id === t.contact_id); const first = person ? String(person.first_name ?? '') : t.display_name.split(' ')[0] ?? '';
  const cname = (r: Record<string, unknown>) => `${String(r.first_name ?? '')} ${String(r.last_name ?? '')}`.trim() || String(r.email ?? r.id);
  return (
    <Card style={{ flex: 1, gap: 8, width: wide ? undefined : '100%' }}>
      <HRow gap={2} wrap justify="space-between"><HRow gap={2} wrap>{wide ? null : <Button size="sm" variant="ghost" label={L({ en: 'Back to list', ar: 'العودة للقائمة' })} onPress={onBack} />}<Text variant="h3" level={2}>{t.display_name || t.handle}</Text><Badge tone="info" label={L(CH[t.channel])} />{t.lead_id ? <Badge tone="accent" label={L({ en: 'Lead captured', ar: 'عميل محتمل' })} /> : null}</HRow>
        {canCreate ? <Button size="sm" variant="secondary" label={t.status === 'open' ? L({ en: 'Close conversation', ar: 'أغلق المحادثة' }) : L({ en: 'Reopen conversation', ar: 'أعد فتح المحادثة' })} onPress={() => void run(() => api.inbox.setStatus(t.id, t.status === 'open' ? 'closed' : 'open'))} /> : null}</HRow>
      <Text variant="caption" tone="text-muted"><Text variant="caption" tone="text-muted" style={{ writingDirection: 'ltr' }}>{t.handle}</Text></Text>
      {canCreate ? <HRow gap={2} wrap><View style={{ width: 200 }}><Select label={L({ en: 'Assigned to', ar: 'مسند إلى' })} value={t.assignee_id ?? ''} onChange={(x) => void run(() => api.inbox.assign(t.id, x || null))} placeholder={L({ en: 'Nobody', ar: 'لا أحد' })} options={users.map((u) => ({ value: u.id, label: u.name }))} /></View>
        <View style={{ width: 220 }}><Select label={L({ en: 'Linked contact', ar: 'جهة الاتصال' })} value={t.contact_id ?? ''} onChange={(x) => void run(() => api.inbox.link(t.id, x || null))} placeholder={L({ en: 'None', ar: 'لا شيء' })} options={contacts.map((x) => ({ value: String(x.id), label: cname(x) }))} /></View></HRow> : null}
      <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ gap: 6 }} tabIndex={0} accessibilityLabel={L({ en: 'Messages', ar: 'الرسائل' })}>
        {(msgs.data ?? []).map((m) => (
          <View key={m.id} style={{ alignSelf: m.direction === 'in' ? 'flex-start' : 'flex-end', maxWidth: '85%', backgroundColor: m.direction === 'in' ? c['surface-2'] : m.direction === 'bot' ? c['accent-soft'] : c.accent, borderRadius: 12, padding: 10, gap: 2 }}>
            <Text tone={m.direction === 'out' ? 'on-accent' : m.direction === 'bot' ? 'on-accent-soft' : 'text'}>{m.body}</Text>
            <Text variant="caption" tone={m.direction === 'out' ? 'on-accent' : m.direction === 'bot' ? 'on-accent-soft' : 'text-muted'}>{m.direction === 'bot' ? `${L({ en: 'Chatbot', ar: 'الروبوت' })} · ` : ''}{dateTime(m.created_at)}</Text>
          </View>))}
      </ScrollView>
      {canCreate ? <>
        {tpls.length ? <View style={{ maxWidth: 360 }}><Select label={L({ en: 'Use a template', ar: 'استخدم قالبا' })} value={tpl} onChange={(x) => { setTpl(x); const f = tpls.find((y) => y.id === x); if (f) setBody(render(f.body, { first_name: first, last_name: person ? String(person.last_name ?? '') : '', company: '' })); }} placeholder="—" options={tpls.map((x) => ({ value: x.id, label: x.name }))} /></View> : null}
        <TextField label={L({ en: 'Reply', ar: 'الرد' })} value={body} onChangeText={setBody} multiline />
        <HRow gap={2}><Button label={L({ en: 'Send reply', ar: 'أرسل الرد' })} disabled={!body.trim()} onPress={() => void run(async () => { await api.inbox.reply(t.id, body); setBody(''); setTpl(''); setV((x) => x + 1); })} testID="ib-reply" /></HRow></> : null}
    </Card>
  );
}

function Templates({ canEdit }: { canEdit: boolean }) {
  const { L } = useI18n(); const errText = useErrorText(); const [v, setV] = useState(0); const list = useLoad(() => api.inbox.templates(), [v]); const [err, setErr] = useState<string | null>(null);
  const [id, setId] = useState<string | null>(null); const [name, setName] = useState(''); const [ch, setCh] = useState<MsgChannel>('whatsapp'); const [body, setBody] = useState(''); const [active, setActive] = useState(true);
  const run = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setV((x) => x + 1); } catch (e) { setErr(errText(e)); } };
  const edit = (t: MsgTemplate | null) => { setId(t?.id ?? null); setName(t?.name ?? ''); setCh(t?.channel ?? 'whatsapp'); setBody(t?.body ?? ''); setActive(t?.active ?? true); };
  return (
    <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
      {(list.data ?? []).map((t) => <Card key={t.id} style={{ gap: 4 }}><HRow gap={2} wrap><Text weight="600">{t.name}</Text><Badge tone="info" label={L(CH[t.channel])} />{!t.active ? <Badge tone="warning" label={L({ en: 'Off', ar: 'متوقف' })} /> : null}</HRow><Text tone="text-muted">{t.body}</Text>
        {canEdit ? <HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${t.name}`} onPress={() => edit(t)} /><Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'حذف' })} ${t.name}`} onPress={() => void run(() => api.inbox.deleteTemplate(t.id))} /></HRow> : null}</Card>)}
      {canEdit ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{id ? L({ en: 'Edit template', ar: 'تعديل القالب' }) : L({ en: 'New template', ar: 'قالب جديد' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 240 }}><TextField label={L({ en: 'Template name', ar: 'اسم القالب' })} value={name} onChangeText={setName} /></View><View style={{ width: 160 }}><Select label={L({ en: 'Template channel', ar: 'قناة القالب' })} value={ch} onChange={(x) => setCh(x as MsgChannel)} options={chOptions(L)} /></View></HRow>
        <TextField label={L({ en: 'Template text', ar: 'نص القالب' })} value={body} onChangeText={setBody} multiline hint={`${L({ en: 'You can use', ar: 'يمكنك استخدام' })} ${PLACEHOLDERS.join(' ')}`} />
        <Checkbox label={L({ en: 'Template is active', ar: 'القالب مفعّل' })} checked={active} onChange={setActive} />
        <HRow gap={2}><Button label={id ? L({ en: 'Save template', ar: 'احفظ القالب' }) : L({ en: 'Add template', ar: 'أضف القالب' })} disabled={!name.trim() || !body.trim()} onPress={() => void run(async () => { await api.inbox.saveTemplate(id, { name, channel: ch, body, active }); edit(null); })} testID="ib-tpl-save" />{id ? <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => edit(null)} /> : null}</HRow></Card> : <Text tone="text-muted">{L({ en: 'Only people with edit rights can change templates.', ar: 'يعدّل القوالب من لديه صلاحية التعديل فقط.' })}</Text>}
    </Stack>
  );
}

function Flows({ canEdit }: { canEdit: boolean }) {
  const { L } = useI18n(); const errText = useErrorText(); const [v, setV] = useState(0); const list = useLoad(() => api.inbox.flows(), [v]); const [err, setErr] = useState<string | null>(null);
  const [id, setId] = useState<string | null>(null); const [name, setName] = useState(''); const [kw, setKw] = useState(''); const [reply, setReply] = useState(''); const [cap, setCap] = useState(true); const [active, setActive] = useState(true);
  const run = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setV((x) => x + 1); } catch (e) { setErr(errText(e)); } };
  const edit = (f: BotFlow | null) => { setId(f?.id ?? null); setName(f?.name ?? ''); setKw(f?.keywords.join(', ') ?? ''); setReply(f?.reply ?? ''); setCap(f?.capture_lead ?? true); setActive(f?.active ?? true); };
  return (
    <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
      <Text tone="text-muted">{L({ en: 'When a customer message contains one of a flow\'s keywords, the chatbot answers with its reply. Flows are checked in the order they were created; the first match answers. A flow can also save the sender as a new lead.', ar: 'عندما تحتوي رسالة العميل على إحدى كلمات التدفق يرد الروبوت بنصه. تُفحص التدفقات بترتيب إنشائها ويرد أول تدفق مطابق. ويمكن للتدفق أيضا حفظ المرسل كعميل محتمل جديد.' })}</Text>
      {(list.data ?? []).map((f) => <Card key={f.id} style={{ gap: 4 }}><HRow gap={2} wrap><Text weight="600">{f.name}</Text>{f.capture_lead ? <Badge tone="accent" label={L({ en: 'Captures a lead', ar: 'يحفظ عميلا' })} /> : null}{!f.active ? <Badge tone="warning" label={L({ en: 'Off', ar: 'متوقف' })} /> : null}</HRow>
        <Text tone="text-muted">{L({ en: 'Keywords', ar: 'الكلمات' })}: {f.keywords.join(', ') || '—'}</Text><Text>{f.reply}</Text>
        {canEdit ? <HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${f.name}`} onPress={() => edit(f)} /><Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'حذف' })} ${f.name}`} onPress={() => void run(() => api.inbox.deleteFlow(f.id))} /></HRow> : null}</Card>)}
      {canEdit ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{id ? L({ en: 'Edit flow', ar: 'تعديل التدفق' }) : L({ en: 'New flow', ar: 'تدفق جديد' })}</Text>
        <View style={{ maxWidth: 360 }}><TextField label={L({ en: 'Flow name', ar: 'اسم التدفق' })} value={name} onChangeText={setName} /></View>
        <TextField label={L({ en: 'Keywords (comma separated)', ar: 'الكلمات (مفصولة بفاصلة)' })} value={kw} onChangeText={setKw} />
        <TextField label={L({ en: 'Chatbot reply', ar: 'رد الروبوت' })} value={reply} onChangeText={setReply} multiline />
        <Checkbox label={L({ en: 'Save the sender as a lead', ar: 'احفظ المرسل كعميل محتمل' })} checked={cap} onChange={setCap} /><Checkbox label={L({ en: 'Flow is active', ar: 'التدفق مفعّل' })} checked={active} onChange={setActive} />
        <HRow gap={2}><Button label={id ? L({ en: 'Save flow', ar: 'احفظ التدفق' }) : L({ en: 'Add flow', ar: 'أضف التدفق' })} disabled={!name.trim() || !reply.trim()} onPress={() => void run(async () => { await api.inbox.saveFlow(id, { name, keywords: cleanKeywords(kw), reply, capture_lead: cap, active }); edit(null); })} testID="ib-flow-save" />{id ? <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => edit(null)} /> : null}</HRow></Card> : null}
    </Stack>
  );
}
