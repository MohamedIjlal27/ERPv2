import { useState } from 'react';
import { View } from 'react-native';
import { api, type HookEvent, type KeyScope, type SignalKind } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const KINDS: Record<SignalKind, { en: string; ar: string }> = { stale_deal: { en: 'Deal with no movement', ar: 'صفقة بلا حركة' }, hot_lead_untouched: { en: 'Hot lead not contacted', ar: 'عميل ساخن بلا تواصل' }, overdue_task: { en: 'Overdue task', ar: 'مهمة متأخرة' }, quote_unanswered: { en: 'Quote with no answer', ar: 'عرض سعر بلا رد' } };
const EVENTS: Record<HookEvent, { en: string; ar: string }> = { 'lead.created': { en: 'Lead created', ar: 'إنشاء عميل محتمل' }, 'opportunity.won': { en: 'Deal won', ar: 'ربح صفقة' }, 'activity.created': { en: 'Activity created', ar: 'إنشاء نشاط' } };
const useRun = (setErr: (s: string | null) => void, setMsg: (s: string | null) => void, bump: () => void) => { const errText = useErrorText(); return async (f: () => Promise<unknown>, ok = '') => { setErr(null); setMsg(null); try { await f(); if (ok) setMsg(ok); bump(); } catch (e) { setErr(errText(e)); } }; };
const Notes = ({ err, msg }: { err: string | null; msg: string | null }) => <>{err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}</>;

export function AutomationScreen() {
  const { L } = useI18n(); const me = useLoad(() => api.automation.me(), []); const [tab, setTab] = useState<'alerts' | 'terr' | 'keys' | 'hooks'>('alerts'); const title = L({ en: 'Alerts, territories and developer tools', ar: 'التنبيهات والمناطق وأدوات المطورين' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>;
  if (!me.data.read && !me.data.admin) return <Page title={title}><DeniedState /></Page>;
  const m = me.data;
  return (
    <Page title={title}>
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'alerts', label: L({ en: 'Smart alerts', ar: 'تنبيهات ذكية' }) }, { value: 'terr', label: L({ en: 'Territories', ar: 'المناطق' }) }, ...(m.admin ? [{ value: 'keys' as const, label: L({ en: 'API keys', ar: 'مفاتيح API' }) }, { value: 'hooks' as const, label: L({ en: 'Webhooks', ar: 'الويب هوك' }) }] : [])]} />
      {tab === 'alerts' ? <Alerts create={m.create} /> : tab === 'terr' ? <Territories create={m.create} admin={m.admin} /> : tab === 'keys' ? <Keys /> : <Hooks />}
    </Page>
  );
}

function Alerts({ create }: { create: boolean }) {
  const { L, dateTime } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const rules = useLoad(() => api.automation.rules(), [v]); const sigs = useLoad(() => api.automation.signals(), [v]); const [days, setDays] = useState<Record<string, string>>({});
  const shown = (sigs.data ?? []).filter((s) => s.status !== 'resolved');
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      <Card style={{ gap: 8 }}><HRow gap={2} wrap><Text variant="h3" level={2}>{L({ en: 'What to watch', ar: 'ما الذي نراقبه' })}</Text>{create ? <Button size="sm" label={L({ en: 'Check now', ar: 'افحص الآن' })} onPress={() => void run(async () => { const n = await api.automation.scan(); setMsg(L({ en: `${n} new alerts.`, ar: `${n} تنبيهات جديدة.` })); })} testID="sg-scan" /> : null}</HRow>
        <Text variant="caption" tone="text-muted">{L({ en: 'The check runs when you press the button, or on a schedule once your server runs it. It opens one alert per record and closes it when the cause is gone.', ar: 'يعمل الفحص عند الضغط على الزر أو وفق جدول عند تشغيله من الخادم. يفتح تنبيهاً واحداً لكل سجل ويغلقه عند زوال السبب.' })}</Text>
        {(rules.data ?? []).map((r) => <HRow key={r.kind} gap={2} wrap><View style={{ minWidth: 200 }}><Text>{L(KINDS[r.kind])}</Text></View><Checkbox label={`${L({ en: 'On', ar: 'مفعّل' })} · ${L(KINDS[r.kind])}`} checked={r.active} disabled={!create} onChange={(on) => void run(() => api.automation.setRule(r.kind, r.days, on))} />
          <View style={{ width: 110 }}><TextField label={`${L({ en: 'After days', ar: 'بعد أيام' })} · ${L(KINDS[r.kind])}`} value={days[r.kind] ?? String(r.days)} onChangeText={(x) => setDays({ ...days, [r.kind]: x })} ltr inputMode="numeric" /></View>
          {create ? <Button size="sm" variant="secondary" label={L({ en: 'Save', ar: 'احفظ' })} accessibilityLabel={`${L({ en: 'Save', ar: 'احفظ' })} ${L(KINDS[r.kind])}`} disabled={(days[r.kind] ?? String(r.days)) === String(r.days)} onPress={() => void run(() => api.automation.setRule(r.kind, Number(days[r.kind]), r.active), L({ en: 'Saved.', ar: 'تم الحفظ.' }))} /> : null}</HRow>)}</Card>
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Open alerts', ar: 'التنبيهات المفتوحة' })}</Text>
        {shown.length === 0 ? <Text tone="text-muted">{L({ en: 'Nothing needs attention. Press "Check now" to look again.', ar: 'لا شيء يحتاج انتباهاً. اضغط «افحص الآن» للتحقق مجدداً.' })}</Text> : shown.map((s) => <HRow key={s.id} gap={2} wrap><View style={{ flex: 1, minWidth: 220 }}><Text weight="600">{s.message}</Text><Text variant="caption" tone="text-muted">{L(KINDS[s.kind])} · {dateTime(s.created_at)}</Text></View><Badge tone={s.status === 'open' ? 'warning' : 'neutral'} label={s.status === 'open' ? L({ en: 'Open', ar: 'مفتوح' }) : s.status === 'acked' ? L({ en: 'Seen', ar: 'تمت المشاهدة' }) : `${L({ en: 'Snoozed until', ar: 'مؤجل حتى' })} ${s.snooze_until}`} />
          {create ? <><Button size="sm" variant="secondary" label={L({ en: 'Seen', ar: 'شوهد' })} accessibilityLabel={`${L({ en: 'Seen', ar: 'شوهد' })} ${s.message}`} onPress={() => void run(() => api.automation.setSignal(s.id, 'acked'))} /><Button size="sm" variant="ghost" label={L({ en: 'Snooze 3 days', ar: 'أجّل 3 أيام' })} accessibilityLabel={`${L({ en: 'Snooze 3 days', ar: 'أجّل 3 أيام' })} ${s.message}`} onPress={() => void run(() => api.automation.setSignal(s.id, 'snoozed', 3))} /><Button size="sm" variant="ghost" label={L({ en: 'Dismiss', ar: 'تجاهل' })} accessibilityLabel={`${L({ en: 'Dismiss', ar: 'تجاهل' })} ${s.message}`} onPress={() => void run(() => api.automation.setSignal(s.id, 'resolved'))} /></> : null}</HRow>)}</Card>
    </Stack>
  );
}

function Territories({ create, admin }: { create: boolean; admin: boolean }) {
  const { L } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const list = useLoad(() => api.automation.territories(), [v]); const users = useLoad(() => api.users().catch(() => []), []);
  const [name, setName] = useState(''); const [city, setCity] = useState(''); const [ind, setInd] = useState(''); const [owner, setOwner] = useState(''); const [pr, setPr] = useState('100'); const uname = (id: string) => users.data?.find((u) => u.id === id)?.name ?? '';
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      {create ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'New territory rule', ar: 'قاعدة منطقة جديدة' })}</Text><Text variant="caption" tone="text-muted">{L({ en: 'A lead whose city and/or industry match goes to the owner. The lowest priority number wins when several match.', ar: 'العميل الذي تطابق مدينته و/أو مجاله القاعدة يذهب إلى المالك. الأولوية الأقل رقماً تفوز عند تعدد التطابق.' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 200 }}><TextField label={L({ en: 'Rule name', ar: 'اسم القاعدة' })} value={name} onChangeText={setName} /></View><View style={{ width: 160 }}><TextField label={L({ en: 'City (e.g. Dubai)', ar: 'المدينة' })} value={city} onChangeText={setCity} /></View><View style={{ width: 160 }}><TextField label={L({ en: 'Industry', ar: 'المجال' })} value={ind} onChangeText={setInd} /></View>
          <View style={{ width: 200 }}><Select label={L({ en: 'Goes to', ar: 'يذهب إلى' })} value={owner} onChange={setOwner} placeholder="—" options={(users.data ?? []).map((u) => ({ value: u.id, label: u.name }))} /></View><View style={{ width: 100 }}><TextField label={L({ en: 'Priority', ar: 'الأولوية' })} value={pr} onChangeText={setPr} ltr inputMode="numeric" /></View></HRow>
        <HRow gap={2}><Button label={L({ en: 'Add rule', ar: 'أضف القاعدة' })} disabled={!name.trim() || !owner} onPress={() => void run(async () => { await api.automation.saveTerritory(null, { name, city, industry: ind, owner_id: owner, priority: Number(pr) || 100 }); setName(''); setCity(''); setInd(''); }, L({ en: 'Rule added.', ar: 'تمت إضافة القاعدة.' }))} testID="tr-add" />
          {admin ? <Button variant="secondary" label={L({ en: 'Apply to open leads', ar: 'طبّق على العملاء المحتملين' })} onPress={() => void run(async () => { const n = await api.automation.applyTerritories(); setMsg(L({ en: `${n} leads reassigned.`, ar: `تمت إعادة إسناد ${n} عميل.` })); })} testID="tr-apply" /> : null}</HRow></Card> : null}
      {(list.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No territory rules yet.', ar: 'لا قواعد مناطق بعد.' })}</Text> : (list.data ?? []).map((t) => <Card key={t.id}><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 220 }}><Text weight="600">{t.name}</Text><Text tone="text-muted">{[t.city, t.industry].filter(Boolean).join(' · ')} → {uname(t.owner_id)} · {L({ en: 'priority', ar: 'أولوية' })} {t.priority}</Text></View>{create ? <Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'احذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'احذف' })} ${t.name}`} onPress={() => void run(() => api.automation.deleteTerritory(t.id))} /> : null}</HRow></Card>)}
    </Stack>
  );
}

/** When a key stops working and which addresses may use it. */
function KeyLimits({ k, run, done }: { k: { id: string; name: string; expires_at?: string | null; allowed_ips?: string[] }; run: (f: () => Promise<unknown>) => Promise<void>; done: () => void }) {
  const { L } = useI18n(); const [on, setOn] = useState(k.expires_at ? k.expires_at.slice(0, 10) : ''); const [ips, setIps] = useState((k.allowed_ips ?? []).join(', '));
  return <HRow gap={2} wrap align="flex-end"><View style={{ width: 170 }}><TextField label={`${L({ en: 'Stops working on', ar: 'يتوقف في' })} · ${k.name}`} value={on} onChangeText={setOn} ltr placeholder="2027-12-31" /></View>
    <View style={{ flex: 1, minWidth: 220 }}><TextField label={`${L({ en: 'Only from these addresses (optional)', ar: 'من هذه العناوين فقط (اختياري)' })} · ${k.name}`} value={ips} onChangeText={setIps} ltr placeholder="203.0.113.0/24, 198.51.100.7" /></View>
    <Button size="sm" variant="secondary" label={L({ en: 'Save limits', ar: 'احفظ الحدود' })} accessibilityLabel={`${L({ en: 'Save limits', ar: 'احفظ الحدود' })} ${k.name}`} onPress={() => void run(async () => { await api.automation.setKeyLimits(k.id, on.trim() || null, ips.split(',').map((x) => x.trim()).filter(Boolean)); done(); })} /></HRow>;
}

function Keys() {
  const { L, dateTime } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const keys = useLoad(() => api.automation.keys(), [v]); const [name, setName] = useState(''); const [scopes, setScopes] = useState<KeyScope[]>(['read_leads']); const [fresh, setFresh] = useState<string | null>(null); const [test, setTest] = useState(''); const [out, setOut] = useState<string | null>(null);
  const tog = (s: KeyScope, on: boolean) => setScopes(on ? [...scopes, s] : scopes.filter((x) => x !== s));
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Create an API key', ar: 'أنشئ مفتاح API' })}</Text><Text variant="caption" tone="text-muted">{L({ en: 'A key lets another system read your leads: call the lead-list endpoint with the key. You see the key once; we keep only a fingerprint.', ar: 'يتيح المفتاح لنظام آخر قراءة عملائك المحتملين. ترى المفتاح مرة واحدة فقط ونحتفظ ببصمته.' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 240 }}><TextField label={L({ en: 'Key name', ar: 'اسم المفتاح' })} value={name} onChangeText={setName} /></View><Checkbox label={L({ en: 'Read leads', ar: 'قراءة العملاء المحتملين' })} checked={scopes.includes('read_leads')} onChange={(on) => tog('read_leads', on)} /><Checkbox label={L({ en: 'Read contacts', ar: 'قراءة جهات الاتصال' })} checked={scopes.includes('read_contacts')} onChange={(on) => tog('read_contacts', on)} />
          <Checkbox label={L({ en: 'Create leads', ar: 'إنشاء عملاء محتملين' })} checked={scopes.includes('write_leads')} onChange={(on) => tog('write_leads', on)} /><Checkbox label={L({ en: 'Read products', ar: 'قراءة المنتجات' })} checked={scopes.includes('read_products')} onChange={(on) => tog('read_products', on)} /><Checkbox label={L({ en: 'Read orders', ar: 'قراءة الطلبات' })} checked={scopes.includes('read_orders')} onChange={(on) => tog('read_orders', on)} /></HRow>
        <HRow gap={2}><Button label={L({ en: 'Create key', ar: 'أنشئ المفتاح' })} disabled={!name.trim() || !scopes.length} onPress={() => void run(async () => { setFresh(await api.automation.createKey(name, scopes)); setName(''); })} testID="ak-create" /></HRow>
        {fresh ? <Banner tone="warning" title={L({ en: 'Copy this key now. It will not be shown again.', ar: 'انسخ المفتاح الآن، لن يظهر مرة أخرى.' })} body={fresh} /> : null}</Card>
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Your keys', ar: 'مفاتيحك' })}</Text>{(keys.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No keys yet.', ar: 'لا مفاتيح بعد.' })}</Text> : (keys.data ?? []).map((k) => <Stack key={k.id} gap={2}><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 200 }}><Text weight="600">{k.name}</Text><Text variant="caption" tone="text-muted">{k.prefix}… · {k.scopes.join(', ')} · {k.last_used_at ? `${L({ en: 'last used', ar: 'آخر استخدام' })} ${dateTime(k.last_used_at)}` : L({ en: 'never used', ar: 'لم يُستخدم' })}</Text></View>{k.revoked_at ? <Badge tone="neutral" label={L({ en: 'Revoked', ar: 'ملغى' })} /> : <Button size="sm" variant="ghost" label={L({ en: 'Revoke', ar: 'ألغِ' })} accessibilityLabel={`${L({ en: 'Revoke', ar: 'ألغِ' })} ${k.name}`} onPress={() => void run(() => api.automation.revokeKey(k.id))} />}</HRow>{k.revoked_at ? null : <KeyLimits k={k} run={run} done={() => setV((x) => x + 1)} />}</Stack>)}</Card>
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Try a key', ar: 'جرّب مفتاحاً' })}</Text><HRow gap={2} wrap><View style={{ width: 320 }}><TextField label={L({ en: 'Paste a key', ar: 'الصق مفتاحاً' })} value={test} onChangeText={setTest} ltr /></View><Button variant="secondary" label={L({ en: 'Fetch leads', ar: 'اجلب العملاء' })} disabled={!test} onPress={() => void run(async () => setOut(`${(await api.automation.apiLeads(test.trim())).length} ${L({ en: 'leads returned.', ar: 'عميل تم إرجاعه.' })}`))} testID="ak-try" /></HRow>{out ? <Text>{out}</Text> : null}</Card>
    </Stack>
  );
}

function Hooks() {
  const { L, dateTime } = useI18n(); const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const run = useRun(setErr, setMsg, () => setV((x) => x + 1));
  const hooks = useLoad(() => api.automation.webhooks(), [v]); const dl = useLoad(() => api.automation.deliveries(), [v]); const [url, setUrl] = useState('https://'); const [ev, setEv] = useState<HookEvent[]>(['lead.created']);
  const tog = (e: HookEvent, on: boolean) => setEv(on ? [...ev, e] : ev.filter((x) => x !== e));
  return (
    <Stack gap={3}><Notes err={err} msg={msg} />
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Add a webhook', ar: 'أضف ويب هوك' })}</Text><Text variant="caption" tone="text-muted">{L({ en: 'When the events you pick happen, a signed message is queued for your address. In this version sending is simulated: nothing leaves the system until a real sender is connected.', ar: 'عند وقوع الأحداث المختارة تُوضع رسالة موقّعة في الطابور لعنوانك. في هذا الإصدار الإرسال محاكى: لا شيء يغادر النظام قبل ربط مرسل حقيقي.' })}</Text>
        <TextField label={L({ en: 'Address (https)', ar: 'العنوان (https)' })} value={url} onChangeText={setUrl} ltr /><HRow gap={3} wrap>{(Object.keys(EVENTS) as HookEvent[]).map((e) => <Checkbox key={e} label={L(EVENTS[e])} checked={ev.includes(e)} onChange={(on) => tog(e, on)} />)}</HRow>
        <HRow gap={2}><Button label={L({ en: 'Add webhook', ar: 'أضف الويب هوك' })} disabled={!ev.length} onPress={() => void run(async () => { await api.automation.saveWebhook(null, { url, events: ev, active: true }); setUrl('https://'); }, L({ en: 'Webhook added.', ar: 'تمت الإضافة.' }))} testID="wh-add" /></HRow></Card>
      {(hooks.data ?? []).map((w) => <Card key={w.id} style={{ gap: 4 }}><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 220 }}><Text weight="600">{w.url}</Text><Text variant="caption" tone="text-muted">{w.events.map((e) => L(EVENTS[e])).join(', ')} · {L({ en: 'secret', ar: 'السر' })}: {w.secret}</Text></View>{w.failed ? <Badge tone="danger" label={`${w.failed} ${L({ en: 'failed', ar: 'فشل' })}`} /> : null}
        <Button size="sm" variant="secondary" label={L({ en: 'Send test', ar: 'أرسل اختباراً' })} accessibilityLabel={`${L({ en: 'Send test', ar: 'أرسل اختباراً' })} ${w.url}`} onPress={() => void run(() => api.automation.testWebhook(w.id))} /><Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'احذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'احذف' })} ${w.url}`} onPress={() => void run(() => api.automation.deleteWebhook(w.id))} /></HRow></Card>)}
      <Card style={{ gap: 6 }}><HRow gap={2} wrap><Text variant="h3" level={2}>{L({ en: 'Delivery log', ar: 'سجل التسليم' })}</Text><Button size="sm" variant="secondary" label={L({ en: 'Send all waiting', ar: 'أرسل كل المنتظر' })} onPress={() => void run(async () => { const n = await api.automation.sendPending(); setMsg(L({ en: `${n} deliveries processed.`, ar: `تمت معالجة ${n} عملية تسليم.` })); })} testID="wh-send" /></HRow>
        {(dl.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'Nothing queued yet.', ar: 'لا شيء في الطابور.' })}</Text> : (dl.data ?? []).slice(0, 20).map((d) => <HRow key={d.id} gap={2} wrap><Badge tone={d.status === 'sent' ? 'success' : d.status === 'failed' ? 'danger' : 'warning'} label={d.status === 'sent' ? L({ en: 'Sent', ar: 'أُرسل' }) : d.status === 'failed' ? L({ en: 'Failed', ar: 'فشل' }) : L({ en: 'Waiting', ar: 'ينتظر' })} /><Text>{d.event}</Text><Text tone="text-muted">{dateTime(d.created_at)}{d.response_code ? ` · ${d.response_code}` : ''} · {d.attempts} {L({ en: 'tries', ar: 'محاولات' })}</Text>{d.status !== 'sent' ? <Button size="sm" variant="ghost" label={L({ en: 'Retry', ar: 'أعد المحاولة' })} accessibilityLabel={`${L({ en: 'Retry', ar: 'أعد المحاولة' })} ${d.event} ${dateTime(d.created_at)}`} onPress={() => void run(() => api.automation.sendDelivery(d.id))} /> : null}</HRow>)}</Card>
    </Stack>
  );
}
