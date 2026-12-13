import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { checkSubmission } from '@/core/outreach';
import { api } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Card, Checkbox, Skeleton, Stack, Text, TextField } from '@/ui';
import { useErrorText, useLoad } from '../common';
import { Shell } from '../booking/PublicBooking';

/** The public page of a form: no account, no sign-in. */
export function PublicForm() {
  const { L } = useI18n(); const errText = useErrorText(); const slug = String(useLocalSearchParams<{ slug: string }>().slug ?? ''); const form = useLoad(() => api.outreach.formView(slug), [slug]);
  const [vals, setVals] = useState<Record<string, string>>({}); const [consent, setConsent] = useState(false); const [bad, setBad] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  if (form.error) return <Shell title={L({ en: 'Page not found', ar: 'الصفحة غير موجودة' })}><Card><Text variant="h2" level={1}>{L({ en: 'This form is not available', ar: 'هذا النموذج غير متاح' })}</Text></Card></Shell>;
  if (!form.data) return <Shell title="…"><Skeleton height={200} /></Shell>;
  const f = form.data;
  const submit = async () => {
    setErr(null); const { bad: b } = checkSubmission(f.fields, vals); setBad(b); if (b) return; setBusy(true);
    try { setDone((await api.outreach.formSubmit(slug, vals, consent)).thanks); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Shell title={f.title || f.name}>
      <Card style={{ gap: 12 }}>
        <Text variant="h2" level={1}>{f.title || f.name}</Text>
        {f.intro ? <Text tone="text-muted">{f.intro}</Text> : null}
        {done ? <Banner tone="success" body={done} /> : <Stack gap={3}>
          {err ? <Banner tone="danger" body={err} /> : null}
          {f.fields.map((x) => <TextField key={x.key} label={x.label} required={x.required} value={vals[x.key] ?? ''} onChangeText={(t) => setVals({ ...vals, [x.key]: t })} multiline={x.type === 'textarea'} inputMode={x.type === 'email' ? 'email' : x.type === 'phone' ? 'tel' : 'text'} ltr={x.type === 'email' || x.type === 'phone'} error={bad === x.key ? L({ en: 'Please check this answer.', ar: 'يرجى مراجعة هذه الإجابة.' }) : null} />)}
          {f.consent_text ? <Checkbox label={f.consent_text} checked={consent} onChange={setConsent} /> : null}
          <View><Button label={L({ en: 'Send', ar: 'إرسال' })} onPress={() => void submit()} loading={busy} testID="pf-send" /></View>
          <Text variant="caption" tone="text-muted">{L({ en: `Your details go to ${f.company} and are used to answer you.`, ar: `تصل بياناتك إلى ${f.company} وتُستخدم للرد عليك.` })}</Text>
        </Stack>}
      </Card>
    </Shell>
  );
}

/** The public page of a review request: pick stars, say a few words. */
export function PublicReview() {
  const { L } = useI18n(); const errText = useErrorText(); const token = String(useLocalSearchParams<{ token: string }>().token ?? ''); const info = useLoad(() => api.outreach.reviewView(token), [token]);
  const [stars, setStars] = useState(0); const [text, setText] = useState(''); const [err, setErr] = useState<string | null>(null); const [share, setShare] = useState<string | null | undefined>(undefined); const [busy, setBusy] = useState(false);
  if (info.error) return <Shell title={L({ en: 'Page not found', ar: 'الصفحة غير موجودة' })}><Card><Text variant="h2" level={1}>{L({ en: 'This link is not valid', ar: 'هذا الرابط غير صالح' })}</Text></Card></Shell>;
  if (!info.data) return <Shell title="…"><Skeleton height={160} /></Shell>;
  const i = info.data; const finished = i.status === 'rated' || share !== undefined;
  const send = async () => { setErr(null); setBusy(true); try { setShare((await api.outreach.reviewSubmit(token, stars, text)).share_url); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  return (
    <Shell title={L({ en: 'Rate your visit', ar: 'قيّم زيارتك' })}>
      <Card style={{ gap: 12 }}>
        <Text variant="h2" level={1}>{L({ en: `How did we do, ${i.first_name || 'friend'}?`, ar: `كيف كان أداؤنا ${i.first_name || ''}؟` })}</Text><Text tone="text-muted">{i.company}</Text>
        {finished ? <Stack gap={2}><Banner tone="success" body={L({ en: 'Thank you for your feedback.', ar: 'شكرا لملاحظاتك.' })} />{share ? <Text>{L({ en: 'Glad you enjoyed it. Would you share it publicly?', ar: 'يسعدنا أنك استمتعت. هل تشاركه علنا؟' })} <Text style={{ writingDirection: 'ltr' }}>{share}</Text></Text> : null}</Stack> : <Stack gap={3}>
          {err ? <Banner tone="danger" body={err} /> : null}
          <View role="radiogroup" aria-label={L({ en: 'Rating', ar: 'التقييم' })} style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{[1, 2, 3, 4, 5].map((n) => <Button key={n} variant={stars === n ? 'primary' : 'secondary'} label={`${n}★`} accessibilityLabel={`${n} ${L({ en: n === 1 ? 'star' : 'stars', ar: 'نجوم' })}`} onPress={() => setStars(n)} />)}</View>
          <TextField label={L({ en: 'Tell us more (optional)', ar: 'أخبرنا المزيد (اختياري)' })} value={text} onChangeText={setText} multiline />
          <View><Button label={L({ en: 'Send my rating', ar: 'أرسل تقييمي' })} disabled={!stars} onPress={() => void send()} loading={busy} testID="pr-send" /></View></Stack>}
      </Card>
    </Shell>
  );
}
