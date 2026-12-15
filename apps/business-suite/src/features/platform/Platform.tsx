import { useState } from 'react';
import { Platform as RNPlatform, View } from 'react-native';
import { api, extras, type Provider } from '@/data';
import { MCP_TOOLS, PROVIDERS } from '@/core/platform';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

type Tab = 'hub' | 'sms' | 'backup' | 'sandbox' | 'mcp';
const useRun = (setErr: (s: string | null) => void, setMsg: (s: string | null) => void, bump: () => void) => { const errText = useErrorText(); return async (f: () => Promise<unknown>, ok = '') => { setErr(null); setMsg(null); try { await f(); if (ok) setMsg(ok); bump(); } catch (e) { setErr(errText(e)); } }; };
const Notes = ({ err, msg }: { err: string | null; msg: string | null }) => <>{err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}</>;
const useBox = () => { const [v, setV] = useState(0); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); return { v, err, msg, setMsg, run: useRun(setErr, setMsg, () => setV((x) => x + 1)) }; };

export function PlatformScreen() {
  const { L } = useI18n(); const me = useLoad(() => api.automation.me(), []); const [tab, setTab] = useState<Tab>('hub'); const title = L({ en: 'Integrations, SMS and backups', ar: 'التكاملات والرسائل والنسخ الاحتياطي' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>;
  const m = me.data; if (!m.read && !m.admin) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      <Banner tone="info" body={L({ en: 'This version uses stand-in connections: nothing is sent to a real carrier or service until you link your own accounts.', ar: 'تستخدم هذه النسخة اتصالات تجريبية: لا يُرسل شيء إلى مشغّل أو خدمة حقيقية قبل ربط حساباتك.' })} />
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'hub', label: L({ en: 'Integrations', ar: 'التكاملات' }) }, { value: 'sms', label: L({ en: 'SMS', ar: 'الرسائل النصية' }) }, ...(m.admin ? [{ value: 'backup' as const, label: L({ en: 'Backups', ar: 'النسخ الاحتياطي' }) }, { value: 'sandbox' as const, label: L({ en: 'Sandbox', ar: 'بيئة التجربة' }) }, { value: 'mcp' as const, label: L({ en: 'AI assistants (MCP)', ar: 'المساعدات الذكية (MCP)' }) }] : [])]} />
      {tab === 'hub' ? <Hub admin={m.admin} /> : tab === 'sms' ? <Sms create={m.create} /> : tab === 'backup' ? <Backups /> : tab === 'sandbox' ? <Sandbox /> : <Mcp />}
    </Page>
  );
}

/** The self-check: each line is a thing that should never be true or a queue that is stuck. */
function SystemCheck() {
  const { L } = useI18n(); const r = useLoad(() => extras.systemCheck().catch(() => []), []);
  if (!r.data?.length) return null;
  const bad = r.data.filter((x) => !x.ok);
  return (
    <Card style={{ gap: 6 }}><HRow gap={2} wrap><Text variant="h3" level={2}>{L({ en: 'System checks', ar: 'فحوصات النظام' })}</Text><Badge tone={bad.length ? 'danger' : 'success'} label={bad.length ? `${bad.length} ${L({ en: 'need attention', ar: 'تحتاج انتباهًا' })}` : L({ en: 'All fine', ar: 'كل شيء سليم' })} /></HRow>
      {bad.map((x) => <Text key={x.name} tone="danger">{x.detail}: {x.n}</Text>)}
      <HRow><Button size="sm" variant="secondary" label={L({ en: 'Check again', ar: 'افحص مجددًا' })} onPress={r.reload} /></HRow></Card>
  );
}

function Hub({ admin }: { admin: boolean }) {
  const { L, dateTime } = useI18n(); const b = useBox(); const list = useLoad(() => api.platform.integrations(), [b.v]); const [acct, setAcct] = useState<Partial<Record<Provider, string>>>({});
  return (
    <Stack gap={3}><Notes err={b.err} msg={b.msg} />
      {admin ? <SystemCheck /> : null}
      {PROVIDERS.map((p) => { const c = list.data?.find((x) => x.provider === p.id); const name = L(p); return (
        <Card key={p.id} style={{ gap: 6 }}><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 220 }}><Text weight="600">{name}</Text><Text variant="caption" tone="text-muted">{L(p.hint)}</Text></View><Badge tone={c ? 'success' : 'neutral'} label={c ? L({ en: 'Connected', ar: 'متصل' }) : L({ en: 'Not connected', ar: 'غير متصل' })} /></HRow>
          {c ? <HRow gap={2} wrap><Text tone="text-muted">{c.account} · {c.last_sync_at ? `${L({ en: 'last sync', ar: 'آخر مزامنة' })} ${dateTime(c.last_sync_at)}` : L({ en: 'never synced', ar: 'لم تتم المزامنة' })} · {c.synced} {L({ en: 'records', ar: 'سجل' })}</Text>
            {admin ? <><Checkbox label={L({ en: 'Send for real (needs your provider)', ar: 'أرسل فعليًا (يحتاج مزودك)' })} checked={c.live === true} onChange={(v) => void b.run(async () => { await api.platform.setLive(p.id, v); })} /><Button size="sm" variant="secondary" label={L({ en: 'Sync now', ar: 'زامن الآن' })} accessibilityLabel={`${L({ en: 'Sync now', ar: 'زامن الآن' })} ${name}`} onPress={() => void b.run(async () => { const n = await api.platform.sync(p.id); b.setMsg(L({ en: `${n} records exchanged (stand-in).`, ar: `تم تبادل ${n} سجل (تجريبي).` })); })} /><Button size="sm" variant="ghost" label={L({ en: 'Disconnect', ar: 'افصل' })} accessibilityLabel={`${L({ en: 'Disconnect', ar: 'افصل' })} ${name}`} onPress={() => void b.run(() => api.platform.disconnect(p.id))} /></> : null}</HRow>
            : admin ? <HRow gap={2} wrap><View style={{ width: 280 }}><TextField label={`${L({ en: 'Account name', ar: 'اسم الحساب' })} · ${name}`} value={acct[p.id] ?? ''} onChangeText={(x) => setAcct({ ...acct, [p.id]: x })} /></View><Button label={L({ en: 'Connect', ar: 'اربط' })} accessibilityLabel={`${L({ en: 'Connect', ar: 'اربط' })} ${name}`} disabled={!(acct[p.id] ?? '').trim()} onPress={() => void b.run(() => api.platform.connect(p.id, acct[p.id] ?? ''), L({ en: 'Connected.', ar: 'تم الربط.' }))} testID={`pl-connect-${p.id}`} /></HRow> : null}</Card>); })}
    </Stack>
  );
}

function Sms({ create }: { create: boolean }) {
  const { L, dateTime } = useI18n(); const b = useBox(); const list = useLoad(() => api.platform.sms(), [b.v]); const [to, setTo] = useState(''); const [body, setBody] = useState('');
  return (
    <Stack gap={3}><Notes err={b.err} msg={b.msg} />
      {create ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Send a text message', ar: 'أرسل رسالة نصية' })}</Text><Text variant="caption" tone="text-muted">{L({ en: 'Needs the SMS integration to be connected. A number ending in 0000 is refused by the stand-in carrier, so you can see a failure.', ar: 'يتطلب ربط تكامل الرسائل النصية. الرقم المنتهي بـ 0000 يرفضه المشغّل التجريبي لتشاهد حالة الفشل.' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 220 }}><TextField label={L({ en: 'Phone number', ar: 'رقم الهاتف' })} value={to} onChangeText={setTo} ltr inputMode="tel" /></View><View style={{ flex: 1, minWidth: 260 }}><TextField label={L({ en: 'Message', ar: 'الرسالة' })} value={body} onChangeText={setBody} /></View></HRow>
        <HRow gap={2}><Button label={L({ en: 'Send', ar: 'أرسل' })} disabled={!to.trim() || !body.trim()} onPress={() => void b.run(async () => { const s = await api.platform.sendSms(to, body); if (s === 'sent') { b.setMsg(L({ en: 'Message sent.', ar: 'تم إرسال الرسالة.' })); setBody(''); } else b.setMsg(L({ en: 'The carrier refused this number.', ar: 'رفض المشغّل هذا الرقم.' })); })} testID="sms-send" /></HRow></Card> : null}
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Sent messages', ar: 'الرسائل المرسلة' })}</Text>{(list.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No messages yet.', ar: 'لا رسائل بعد.' })}</Text> : (list.data ?? []).slice(0, 30).map((s) => <HRow key={s.id} gap={2} wrap><Badge tone={s.status === 'sent' ? 'success' : 'danger'} label={s.status === 'sent' ? L({ en: 'Sent', ar: 'أُرسلت' }) : L({ en: 'Failed', ar: 'فشلت' })} /><Text weight="600">{s.to_phone}</Text><Text tone="text-muted">{s.body}</Text><Text variant="caption" tone="text-muted">{dateTime(s.created_at)}</Text></HRow>)}</Card>
    </Stack>
  );
}

function Backups() {
  const { L, dateTime } = useI18n(); const b = useBox(); const list = useLoad(() => api.platform.backups(), [b.v]); const [label, setLabel] = useState('');
  const download = (name: string, data: unknown) => { if (RNPlatform.OS !== 'web') return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = `${name.replace(/[^\w-]+/g, '-')}.json`; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <Stack gap={3}><Notes err={b.err} msg={b.msg} />
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Take a backup', ar: 'خذ نسخة احتياطية' })}</Text><Text variant="caption" tone="text-muted">{L({ en: 'A backup holds your leads, contacts and accounts. Restoring puts back records that were deleted since; it never overwrites a record that still exists. The server also takes a daily backup and keeps the last 14.', ar: 'تحفظ النسخة العملاء المحتملين وجهات الاتصال والحسابات. تعيد الاستعادة السجلات المحذوفة ولا تستبدل أي سجل موجود. يأخذ الخادم نسخة يومية ويحتفظ بآخر 14.' })}</Text>
        <HRow gap={2} wrap><View style={{ width: 280 }}><TextField label={L({ en: 'Backup name', ar: 'اسم النسخة' })} value={label} onChangeText={setLabel} /></View><Button label={L({ en: 'Back up now', ar: 'انسخ الآن' })} disabled={!label.trim()} onPress={() => void b.run(async () => { await api.platform.createBackup(label); setLabel(''); }, L({ en: 'Backup saved.', ar: 'تم حفظ النسخة.' }))} testID="bk-create" /></HRow></Card>
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Saved backups', ar: 'النسخ المحفوظة' })}</Text>{(list.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No backups yet.', ar: 'لا نسخ بعد.' })}</Text> : (list.data ?? []).map((k) => <HRow key={k.id} gap={2} wrap><View style={{ flex: 1, minWidth: 220 }}><Text weight="600">{k.label}</Text><Text variant="caption" tone="text-muted">{dateTime(k.created_at)} · {k.counts.lead} {L({ en: 'leads', ar: 'عميل' })}, {k.counts.contact} {L({ en: 'contacts', ar: 'جهة' })}, {k.counts.account} {L({ en: 'accounts', ar: 'حساب' })}{k.kind === 'auto' ? ` · ${L({ en: 'automatic', ar: 'تلقائية' })}` : ''}</Text></View>
        <Button size="sm" variant="secondary" label={L({ en: 'Restore', ar: 'استعد' })} accessibilityLabel={`${L({ en: 'Restore', ar: 'استعد' })} ${k.label}`} onPress={() => void b.run(async () => { const r = await api.platform.restoreBackup(k.id); b.setMsg(L({ en: `Restored ${r.lead} leads, ${r.contact} contacts, ${r.account} accounts.`, ar: `تمت استعادة ${r.lead} عميل و${r.contact} جهة اتصال و${r.account} حساب.` })); })} />
        <Button size="sm" variant="ghost" label={L({ en: 'Download', ar: 'نزّل' })} accessibilityLabel={`${L({ en: 'Download', ar: 'نزّل' })} ${k.label}`} onPress={() => void b.run(async () => download(k.label, await api.platform.exportBackup(k.id)))} />
        <Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'احذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'احذف' })} ${k.label}`} onPress={() => void b.run(() => api.platform.deleteBackup(k.id))} /></HRow>)}</Card>
    </Stack>
  );
}

function Sandbox() {
  const { L } = useI18n(); const b = useBox(); const n = useLoad(() => api.platform.sandboxCount(), [b.v]);
  return (
    <Stack gap={3}><Notes err={b.err} msg={b.msg} />
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Sandbox sample data', ar: 'بيانات تجريبية' })}</Text><Text variant="caption" tone="text-muted">{L({ en: 'Add five clearly marked sample leads (source "sandbox") to learn and test with. Clearing removes only those, never your real records.', ar: 'أضف خمسة عملاء تجريبيين بوضوح (المصدر «sandbox») للتعلم والتجربة. يزيل المسح هؤلاء فقط ولا يمس سجلاتك الحقيقية.' })}</Text>
        <Text>{L({ en: 'Sample leads now:', ar: 'العملاء التجريبيون الآن:' })} <Text weight="600">{n.data ?? 0}</Text></Text>
        <HRow gap={2}><Button label={L({ en: 'Add sample leads', ar: 'أضف عملاء تجريبيين' })} onPress={() => void b.run(async () => { const k = await api.platform.loadSandbox(); b.setMsg(L({ en: `${k} sample leads added.`, ar: `تمت إضافة ${k} عميل تجريبي.` })); })} testID="sb-load" /><Button variant="secondary" label={L({ en: 'Clear sample leads', ar: 'امسح العملاء التجريبيين' })} onPress={() => void b.run(async () => { const k = await api.platform.clearSandbox(); b.setMsg(L({ en: `${k} sample leads removed.`, ar: `تمت إزالة ${k} عميل تجريبي.` })); })} testID="sb-clear" /></HRow></Card>
    </Stack>
  );
}

function Mcp() {
  const { L } = useI18n(); const b = useBox(); const [key, setKey] = useState(''); const [tool, setTool] = useState<string>(MCP_TOOLS[0].name); const [out, setOut] = useState<string | null>(null);
  const url = `${typeof window !== 'undefined' && window.location ? window.location.origin : 'https://your-server'}/mcp`;
  const cfg = JSON.stringify({ mcpServers: { 'business-suite': { url, headers: { Authorization: 'Bearer <your API key>' } } } }, null, 2);
  return (
    <Stack gap={3}><Notes err={b.err} msg={b.msg} />
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Connect an AI assistant', ar: 'اربط مساعداً ذكياً' })}</Text><Text variant="caption" tone="text-muted">{L({ en: 'Assistants that speak MCP can read your leads and contacts with an API key (create one under Alerts and developer tools). Access is read-only, limited to the key\'s scopes, and the server runs it: in this demo there is no server, so use the test below.', ar: 'المساعدات التي تدعم MCP تقرأ عملاءك وجهات اتصالك بمفتاح API (أنشئه من التنبيهات وأدوات المطورين). الوصول للقراءة فقط وبحدود صلاحيات المفتاح، ويشغّله الخادم: لا يوجد خادم في هذا العرض فاستخدم الاختبار أدناه.' })}</Text>
        <Text weight="600">{L({ en: 'Address', ar: 'العنوان' })}: {url}</Text><Text variant="caption" tone="text-muted">{L({ en: 'Settings to paste into the assistant:', ar: 'الإعدادات لنسخها في المساعد:' })}</Text><View style={{ padding: 8 }}><Text>{cfg}</Text></View>
        {MCP_TOOLS.map((t) => <Text key={t.name}><Text weight="600">{t.name}</Text> · {L(t)} · {L({ en: 'needs scope', ar: 'يحتاج صلاحية' })} {t.scope}</Text>)}</Card>
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Try a tool', ar: 'جرّب أداة' })}</Text><HRow gap={2} wrap><View style={{ width: 200 }}><Select label={L({ en: 'Tool', ar: 'الأداة' })} value={tool} onChange={setTool} options={MCP_TOOLS.map((t) => ({ value: t.name, label: t.name }))} /></View><View style={{ width: 320 }}><TextField label={L({ en: 'API key', ar: 'مفتاح API' })} value={key} onChangeText={setKey} ltr /></View>
        <Button variant="secondary" label={L({ en: 'Run tool', ar: 'شغّل الأداة' })} disabled={!key.trim()} onPress={() => void b.run(async () => { const rows = tool === 'list_contacts' ? await api.platform.apiContacts(key.trim()) : await api.automation.apiLeads(key.trim()); setOut(`${tool}: ${rows.length} ${L({ en: 'rows returned.', ar: 'صف تم إرجاعه.' })}`); })} testID="mcp-run" /></HRow>{out ? <Text>{out}</Text> : null}</Card>
    </Stack>
  );
}
