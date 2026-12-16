import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { ATTACH_TYPES, portal, type PortalTicket } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Banner, Button, Card, Stack, Text, TextField, useTheme } from '@/ui';
import { useErrorText } from '../common';
import { PublicArticles } from './Kb';

const STATUS: Record<PortalTicket['status'], Pair> = { open: { en: 'Open: we are looking at it', ar: 'مفتوح: نعمل عليه' }, pending: { en: 'Waiting for your answer', ar: 'بانتظار ردك' }, resolved: { en: 'Resolved', ar: 'تم الحل' }, closed: { en: 'Closed', ar: 'مغلق' } };

/** The public help page: no sign-in. Open a request, or follow one with the private link from your email (number and token in the address). */
export function Help() {
  const { L, locale, dateTime } = useI18n(); const { c } = useTheme(); const errText = useErrorText(); const errRef = useRef(errText); errRef.current = errText; const p = useLocalSearchParams<{ slug: string; number?: string; token?: string }>(); const slug = String(p.slug ?? '');
  const [key, setKey] = useState<{ number: number; token: string } | null>(p.number && p.token ? { number: Number(p.number), token: String(p.token) } : null); const [t, setT] = useState<PortalTicket | null>(null); const [err, setErr] = useState<string | null>(null); const [closed, setClosed] = useState(false); const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: '', email: '', subject: '', message: '' }); const [reply, setReply] = useState(''); const [lookup, setLookup] = useState({ number: '', token: '' }); const [made, setMade] = useState(false);
  useEffect(() => { if (Platform.OS === 'web') document.title = L({ en: 'Help', ar: 'المساعدة' }); }, [L]);
  const load = useCallback(async (k: { number: number; token: string }) => { try { setT(await portal.status(slug, k.number, k.token)); setErr(null); } catch (e) { setT(null); setErr((e as { code?: string }).code === 'PORTAL_CLOSED' ? 'closed' : (e as { code?: string }).code === 'NOT_FOUND' ? 'nf' : errRef.current(e)); if ((e as { code?: string }).code === 'PORTAL_CLOSED') setClosed(true); } }, [slug]);
  useEffect(() => { if (key) void load(key); }, [key, load]);
  const create = async () => { setBusy(true); setErr(null); try { const r = await portal.create(slug, f); setMade(true); setKey(r); if (Platform.OS === 'web') window.history.replaceState(null, '', `/help/${slug}?number=${r.number}&token=${r.token}`); } catch (e) { if ((e as { code?: string }).code === 'PORTAL_CLOSED') setClosed(true); else setErr(errText(e)); } finally { setBusy(false); } };
  const send = async () => { if (!key) return; setBusy(true); setErr(null); try { await portal.reply(slug, key.number, key.token, reply); setReply(''); await load(key); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const bad = { name: !f.name.trim(), email: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()), subject: !f.subject.trim(), message: !f.message.trim() };
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c['surface-2'] }} contentContainerStyle={{ alignItems: 'center', padding: 20 }}>
      <View style={{ width: '100%', maxWidth: 640, gap: 16 }}>
        <Text variant="h1" level={1}>{L({ en: 'How can we help?', ar: 'كيف نساعدك؟' })}</Text>
        {closed ? <Banner tone="warning" title={L({ en: 'This help page is not open', ar: 'صفحة المساعدة هذه غير متاحة' })} body={L({ en: 'Please contact the company directly.', ar: 'يرجى التواصل مع الشركة مباشرة.' })} /> : t ? (
          <Stack gap={3}>
            {made ? <Banner tone="success" title={`${L({ en: 'Request received', ar: 'تم استلام الطلب' })} #${t.number}`} body={L({ en: 'Keep this page\'s address: it is your private link to follow the request. We also emailed it to you.', ar: 'احتفظ بعنوان هذه الصفحة: إنه رابطك الخاص لمتابعة الطلب. أرسلناه أيضًا إلى بريدك.' })} /> : null}
            <Card style={{ gap: 6 }}><HStatus t={t} L={L} /><Text variant="h3">#{t.number} · {t.subject}</Text><Text>{t.message}</Text><Text variant="caption" tone="text-muted">{dateTime(t.created_at)}</Text></Card>
            {t.replies.map((r, i) => <Card key={i} style={{ gap: 4, borderStartWidth: 3, borderStartColor: r.from_customer ? c.border : c.accent }}><Text weight="600">{r.from_customer ? L({ en: 'You', ar: 'أنت' }) : L({ en: 'Support', ar: 'الدعم' })}</Text><Text>{r.body}</Text><Text variant="caption" tone="text-muted">{dateTime(r.created_at)}</Text></Card>)}
            {t.status !== 'closed' ? <Card style={{ gap: 8 }}>{err && err !== 'nf' ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Your reply', ar: 'ردك' })} value={reply} onChangeText={setReply} multiline maxLength={5000} testID="help-reply" /><View style={{ flexDirection: 'row' }}><Button label={L({ en: 'Send reply', ar: 'إرسال الرد' })} onPress={() => void send()} loading={busy} disabled={!reply.trim()} testID="help-send" /></View></Card> : <Banner tone="info" body={L({ en: 'This request is closed. Open a new one if you still need help.', ar: 'هذا الطلب مغلق. افتح طلبًا جديدًا إن كنت لا تزال بحاجة إلى مساعدة.' })} />}
            {key && t.status !== 'closed' ? <HelpFiles slug={slug} k={key} files={t.files ?? []} onAdded={() => void load(key)} /> : null}
          </Stack>
        ) : (
          <Stack gap={3}>
            {err === 'nf' ? <Banner tone="warning" body={L({ en: 'We could not find that request. Check the link from your email.', ar: 'لم نجد هذا الطلب. تحقق من الرابط في بريدك.' })} /> : err ? <Banner tone="danger" body={err} /> : null}
            <PublicArticles slug={slug} />
            <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Open a request', ar: 'افتح طلبًا' })}</Text>
              <TextField label={L({ en: 'Your name', ar: 'اسمك' })} value={f.name} onChangeText={(x) => setF({ ...f, name: x })} required maxLength={120} testID="help-name" /><TextField label={L({ en: 'Your email', ar: 'بريدك الإلكتروني' })} value={f.email} onChangeText={(x) => setF({ ...f, email: x })} ltr inputMode="email" required testID="help-email" hint={L({ en: 'We reply here and by email. We use it only for this request.', ar: 'نرد هنا وبالبريد. نستخدمه لهذا الطلب فقط.' })} />
              <TextField label={L({ en: 'Subject', ar: 'الموضوع' })} value={f.subject} onChangeText={(x) => setF({ ...f, subject: x })} required maxLength={200} testID="help-subject" /><TextField label={L({ en: 'What is the problem?', ar: 'ما المشكلة؟' })} value={f.message} onChangeText={(x) => setF({ ...f, message: x })} multiline required maxLength={5000} testID="help-message" />
              <View style={{ flexDirection: 'row' }}><Button label={L({ en: 'Send request', ar: 'إرسال الطلب' })} onPress={() => void create()} loading={busy} disabled={bad.name || bad.email || bad.subject || bad.message} testID="help-create" /></View></Card>
            <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Already have a request?', ar: 'لديك طلب سابق؟' })}</Text><Text tone="text-muted">{L({ en: 'Use the link in our email. Or enter its number and code.', ar: 'استخدم الرابط في رسالتنا، أو أدخل رقمه ورمزه.' })}</Text>
              <TextField label={L({ en: 'Request number', ar: 'رقم الطلب' })} value={lookup.number} onChangeText={(x) => setLookup({ ...lookup, number: x })} ltr inputMode="numeric" /><TextField label={L({ en: 'Code from the email link (token)', ar: 'الرمز من رابط البريد' })} value={lookup.token} onChangeText={(x) => setLookup({ ...lookup, token: x })} ltr />
              <View style={{ flexDirection: 'row' }}><Button variant="secondary" label={L({ en: 'Open', ar: 'فتح' })} onPress={() => setKey({ number: Number(lookup.number), token: lookup.token.trim() })} disabled={!lookup.number || !lookup.token} /></View></Card>
          </Stack>)}
        <Text variant="caption" tone="text-muted" align={locale === 'ar' ? 'right' : 'left'}>{L({ en: 'Anyone with your private link can read and answer this request, so do not share it.', ar: 'كل من لديه رابطك الخاص يستطيع قراءة هذا الطلب والرد عليه، فلا تشاركه.' })}</Text>
      </View>
    </ScrollView>
  );
}
function HStatus({ t, L }: { t: PortalTicket; L: (p: Pair) => string }) { return <Badge tone={t.status === 'resolved' ? 'success' : t.status === 'closed' ? 'neutral' : 'info'} label={L(STATUS[t.status])} />; }

const KB = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
/** the customer's own files on their request: they can add more (documents, images), up to 10 a day */
function HelpFiles({ slug, k, files, onAdded }: { slug: string; k: { number: number; token: string }; files: NonNullable<PortalTicket['files']>; onAdded: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const input = useRef<HTMLInputElement | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  if (Platform.OS !== 'web') return null;
  const add = async (f: File | undefined) => { if (!f) return; setErr(null); setBusy(true); try { await portal.attach(slug, k.number, k.token, { name: f.name, type: f.type, data: await f.arrayBuffer() }); onAdded(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); if (input.current) input.current.value = ''; } };
  return (
    <Card style={{ gap: 8 }}>
      <Text variant="h3" level={2}>{L({ en: 'Your files', ar: 'ملفاتك' })}</Text>
      {err ? <Banner tone="danger" body={err} /> : null}
      {files.length ? files.map((f, i) => <Text key={i}>{f.name} <Text variant="caption" tone="text-muted">({KB(f.size)})</Text></Text>) : <Text tone="text-muted">{L({ en: 'No files yet.', ar: 'لا توجد ملفات بعد.' })}</Text>}
      <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" label={busy ? L({ en: 'Uploading…', ar: 'جارٍ الرفع…' }) : L({ en: 'Add a file', ar: 'إضافة ملف' })} disabled={busy} onPress={() => input.current?.click()} testID="help-add-file" /></View>
      <Text variant="caption" tone="text-muted">{L({ en: 'PDF, images, text or office documents, up to 4 MB each.', ar: 'ملفات PDF أو صور أو نصوص أو مستندات مكتبية، حتى 4 ميغابايت لكل ملف.' })}</Text>
      <input ref={input} type="file" accept={ATTACH_TYPES.join(',')} onChange={(e) => void add(e.target.files?.[0])} aria-label={L({ en: 'Choose a file', ar: 'اختر ملفًا' })} data-testid="help-file-input" style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} />
    </Card>
  );
}
