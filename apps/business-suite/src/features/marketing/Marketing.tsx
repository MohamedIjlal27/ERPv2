import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { marketing, type Campaign } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Banner, Button, Card, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField, useTheme } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const STATUS: Record<Campaign['status'], { l: Pair; tone: 'neutral' | 'success' }> = { draft: { l: { en: 'Draft', ar: 'مسودة' }, tone: 'neutral' }, sent: { l: { en: 'Sent', ar: 'أُرسلت' }, tone: 'success' }, cancelled: { l: { en: 'Cancelled', ar: 'ملغاة' }, tone: 'neutral' } };
const AUD: Record<Campaign['audience'], Pair> = { both: { en: 'Contacts and leads', ar: 'جهات الاتصال والعملاء المحتملون' }, contacts: { en: 'Contacts', ar: 'جهات الاتصال' }, leads: { en: 'Leads', ar: 'العملاء المحتملون' } };

export function Campaigns() {
  const { L } = useI18n(); const title = L({ en: 'Campaigns', ar: 'الحملات' }); const me = useLoad(() => marketing.me(), []); const list = useLoad(() => marketing.campaigns(), []); const [open, setOpen] = useState<Campaign | 'new' | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'New campaign', ar: 'حملة جديدة' })} onPress={() => setOpen('new')} testID="new-campaign" /> : undefined}>
      <Banner tone="info" body={L({ en: 'Campaigns go only to people who gave marketing consent and have not opted out. Every email has an unsubscribe link; using it withdraws their consent at once.', ar: 'تصل الحملات فقط إلى من منح موافقة تسويقية ولم يلغِ اشتراكه. في كل رسالة رابط لإلغاء الاشتراك، واستخدامه يسحب موافقته فورًا.' })} />
      <DataTable caption={title} rows={list.data ?? []} rowKey={(c) => c.id} loading={list.loading} onRowPress={setOpen} rowLabel={(c) => `${L({ en: 'Open campaign', ar: 'فتح الحملة' })} ${c.name}`} empty={<EmptyState title={L({ en: 'No campaigns yet', ar: 'لا توجد حملات بعد' })} />}
        columns={[{ key: 'n', label: L({ en: 'Campaign', ar: 'الحملة' }), primary: true, render: (c) => <Text weight="600">{c.name}</Text> }, { key: 'a', label: L({ en: 'Audience', ar: 'الجمهور' }), hideOnPhone: true, render: (c) => <Text>{L(AUD[c.audience])}</Text> }, { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (c) => <Badge tone={STATUS[c.status].tone} label={L(STATUS[c.status].l)} /> },
          { key: 'r', label: L({ en: 'Sent to', ar: 'أُرسلت إلى' }), align: 'end', render: (c) => <Text>{c.status === 'sent' ? c.recipients : '–'}</Text> }, { key: 'u', label: L({ en: 'Unsubscribed', ar: 'ألغوا الاشتراك' }), align: 'end', hideOnPhone: true, render: (c) => <Text>{c.status === 'sent' ? c.unsubscribed : '–'}</Text> }]} />
      {open ? <CampaignDialog campaign={open === 'new' ? null : open} me={me.data} onClose={() => setOpen(null)} onChanged={() => list.reload()} /> : null}
    </Page>
  );
}
function CampaignDialog({ campaign, me, onClose, onChanged }: { campaign: Campaign | null; me: Awaited<ReturnType<typeof marketing.me>> | null; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const draft = !campaign || campaign.status === 'draft'; const [v, setV] = useState({ name: campaign?.name ?? '', subject: campaign?.subject ?? '', body: campaign?.body ?? '', audience: (campaign?.audience ?? 'both') as Campaign['audience'] }); const [id, setId] = useState(campaign?.id ?? null);
  const aud = useLoad(() => (id ? marketing.audience(id) : Promise.resolve(null)), [id, v.audience]); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [confirm, setConfirm] = useState(false);
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(null); setMsg(null); try { await f(); onChanged(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const save = () => run(async () => { const nid = await marketing.saveCampaign(id, v); setId(nid); setMsg(L({ en: 'Saved.', ar: 'تم الحفظ.' })); });
  return (
    <Dialog title={campaign ? campaign.name : L({ en: 'New campaign', ar: 'حملة جديدة' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
      {draft && (me?.canEdit || (!campaign && me?.canCreate)) ? <Button variant="secondary" label={L({ en: 'Save draft', ar: 'حفظ كمسودة' })} loading={busy} disabled={!v.name.trim()} onPress={() => void save()} testID="save-campaign" /> : null}
      {id && draft && me?.canEdit ? <Button variant="ghost" label={L({ en: 'Cancel campaign', ar: 'إلغاء الحملة' })} onPress={() => void run(async () => { await marketing.cancel(id); onClose(); })} /> : null}
      {id && draft && me?.canSend ? <Button label={L({ en: 'Send…', ar: 'إرسال…' })} disabled={!(aud.data?.eligible)} onPress={() => setConfirm(true)} testID="send-campaign" /> : null}</>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}
        {campaign && campaign.status === 'sent' ? <Card style={{ gap: 4 }}><Text weight="600">{L({ en: 'Sent', ar: 'أُرسلت' })}: {campaign.recipients} · {L({ en: 'skipped', ar: 'تخطي' })}: {campaign.skipped} · {L({ en: 'unsubscribed', ar: 'ألغوا الاشتراك' })}: {campaign.unsubscribed}</Text><Text variant="caption" tone="text-muted">{L({ en: 'Skipped people had no email, no consent, or had opted out.', ar: 'تم تخطي من لا بريد له أو لا موافقة له أو ألغى الاشتراك.' })}</Text></Card> : null}
        <TextField label={L({ en: 'Name (for you)', ar: 'الاسم (لك)' })} value={v.name} onChangeText={(x) => setV({ ...v, name: x })} readOnly={!draft} />
        <Select label={L({ en: 'Who it goes to', ar: 'لمن تُرسل' })} value={v.audience} onChange={(x) => setV({ ...v, audience: x as Campaign['audience'] })} disabled={!draft} options={(Object.keys(AUD) as Campaign['audience'][]).map((a) => ({ value: a, label: L(AUD[a]) }))} />
        <TextField label={L({ en: 'Subject', ar: 'الموضوع' })} value={v.subject} onChangeText={(x) => setV({ ...v, subject: x })} readOnly={!draft} maxLength={200} /><TextField label={L({ en: 'Message (plain text)', ar: 'الرسالة (نص عادي)' })} value={v.body} onChangeText={(x) => setV({ ...v, body: x })} multiline readOnly={!draft} maxLength={5000} testID="campaign-body" />
        {draft && aud.data ? <Card style={{ gap: 2 }}><Text weight="600">{L({ en: 'This would reach', ar: 'ستصل إلى' })} {aud.data.eligible} {L({ en: 'people', ar: 'شخصًا' })}</Text><Text variant="caption" tone="text-muted">{aud.data.not_eligible} {L({ en: 'will not get it: no email, no marketing consent, or opted out.', ar: 'لن تصلهم: لا بريد أو لا موافقة تسويقية أو ألغوا الاشتراك.' })}</Text></Card> : null}
        {draft && !id ? <Text tone="text-muted">{L({ en: 'Save the draft to see how many people it would reach.', ar: 'احفظ المسودة لمعرفة عدد من ستصل إليهم.' })}</Text> : null}
        {draft ? <Text variant="caption" tone="text-muted">{L({ en: 'Every email ends with a line saying why the person got it and a link to unsubscribe.', ar: 'تنتهي كل رسالة بسطر يوضح سبب وصولها ورابط لإلغاء الاشتراك.' })}</Text> : null}
        {confirm ? <Banner tone="warning" title={L({ en: 'Send to everyone listed?', ar: 'إرسال إلى كل المذكورين؟' })} body={`${aud.data?.eligible ?? 0} ${L({ en: 'emails will be queued now and cannot be recalled.', ar: 'رسالة ستوضع في قائمة الإرسال الآن ولا يمكن سحبها.' })}`} action={<HRow gap={2}><Button size="sm" label={L({ en: 'Yes, send', ar: 'نعم، أرسل' })} loading={busy} onPress={() => void run(async () => { await marketing.launch(id!); setConfirm(false); onClose(); })} testID="confirm-send" /><Button size="sm" variant="ghost" label={L({ en: 'Not yet', ar: 'ليس الآن' })} onPress={() => setConfirm(false)} /></HRow>} /> : null}</Stack>
    </Dialog>
  );
}

/** The page behind the link in every campaign email: no sign-in, one click, safe to open twice. */
export function Unsubscribe() {
  const { L } = useI18n(); const { c } = useTheme(); const { token } = useLocalSearchParams<{ token: string }>(); const [state, setState] = useState<'working' | 'done' | 'bad'>('working');
  useEffect(() => { let alive = true; void marketing.unsubscribe(String(token ?? '')).then(() => alive && setState('done')).catch(() => alive && setState('bad')); return () => { alive = false; }; }, [token]);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c['surface-2'] }} contentContainerStyle={{ alignItems: 'center', padding: 20 }}>
      <View style={{ width: '100%', maxWidth: 460, gap: 16 }}>
        <Text variant="h1" level={1}>{L({ en: 'Unsubscribe', ar: 'إلغاء الاشتراك' })}</Text>
        {state === 'working' ? <Text tone="text-muted">…</Text> : state === 'done' ? <Banner tone="success" title={L({ en: 'You are unsubscribed', ar: 'تم إلغاء اشتراكك' })} body={L({ en: 'We will not send you marketing emails any more. Emails about something you ordered or asked for are not affected.', ar: 'لن نرسل إليك رسائل تسويقية بعد الآن. لا تتأثر الرسائل المتعلقة بطلب قدمته أو شيء طلبته.' })} /> : <Banner tone="warning" title={L({ en: 'This link is not valid', ar: 'هذا الرابط غير صالح' })} body={L({ en: 'It may be mistyped or too old. Reply to the email and we will remove you by hand.', ar: 'قد يكون به خطأ أو قديم. ردّ على الرسالة وسنزيلك يدويًا.' })} />}
      </View>
    </ScrollView>
  );
}
