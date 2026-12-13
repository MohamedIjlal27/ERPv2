import { useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '@/data';
import { BRAND } from '@/brand';
import { useI18n } from '@/i18n';
import { Banner, Button, Card, Stack, Text, TextField, useTheme } from '@/ui';
import { Prefs } from '@/features/shell/AppShell';
import { useSession } from '@/features/session';


/** Real sign-in (a database is connected): the person types their work email, gets a one-time code, and types it back. No password is stored or asked for. */
function CodeSignIn() {
  const { L } = useI18n(); const router = useRouter(); const [email, setEmail] = useState(''); const [code, setCode] = useState(''); const [step, setStep] = useState<'email' | 'code'>('email'); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const fail = (e: unknown) => setErr((e as { code?: string }).code === 'NO_PROFILE' ? L({ en: 'This email is not set up for this company yet. Ask an administrator to add you.', ar: 'هذا البريد غير مضاف لهذه الشركة بعد. اطلب من المسؤول إضافتك.' }) : (e as { code?: string }).code === 'BAD_CODE' ? L({ en: 'That email or code was not accepted. Check it and try again.', ar: 'لم يُقبل البريد أو الرمز. تحقق وحاول مرة أخرى.' }) : L({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' }));
  const send = async () => { setBusy(true); setErr(null); try { await api.auth!.requestCode(email); setStep('code'); } catch (e) { fail(e); } finally { setBusy(false); } };
  const check = async () => { setBusy(true); setErr(null); try { await api.auth!.verifyCode(email, code); router.replace('/crm'); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <Card><Stack gap={3}>
      <Text variant="h3" level={2}>{L({ en: 'Sign in with your work email', ar: 'سجّل الدخول ببريد العمل' })}</Text>
      {err ? <Banner tone="danger" body={err} /> : null}
      {step === 'email'
        ? <><TextField label={L({ en: 'Work email', ar: 'بريد العمل' })} value={email} onChangeText={setEmail} ltr inputMode="email" testID="signin-email" /><Button full label={L({ en: 'Send me a code', ar: 'أرسل لي رمزًا' })} loading={busy} disabled={!email.includes('@')} onPress={send} testID="signin-send" /></>
        : <><Text tone="text-muted">{L({ en: `We sent a code to ${email}. It works once.`, ar: `أرسلنا رمزًا إلى ${email}. يعمل مرة واحدة.` })}</Text><TextField label={L({ en: 'Code from the email', ar: 'الرمز من البريد' })} value={code} onChangeText={setCode} ltr inputMode="numeric" testID="signin-code" /><Button full label={L({ en: 'Sign in', ar: 'تسجيل الدخول' })} loading={busy} disabled={code.trim().length < 4} onPress={check} testID="signin-go" /><Button full variant="ghost" label={L({ en: 'Use a different email', ar: 'استخدم بريدًا آخر' })} onPress={() => { setStep('email'); setCode(''); setErr(null); }} /></>}
    </Stack></Card>
  );
}

/** Demo sign-in: pick a person. Real sign-in (a code sent by email) needs the Node server and a mail account. */
export default function Login() {
  const { L } = useI18n(); const { c } = useTheme(); const router = useRouter(); const { session, ready } = useSession();
  useEffect(() => { if (Platform.OS === 'web') document.title = `Sign in · ${BRAND.name.en}`; }, []);
  useEffect(() => { if (ready && session) router.replace('/crm'); }, [ready, session, router]);
  const users = api.demoUsers();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ alignItems: 'center', padding: 20, gap: 16 }}>
      <View style={{ width: '100%', maxWidth: 520, gap: 16 }}>
        <View style={{ alignItems: 'flex-end' }}><Prefs /></View>
        <Text variant="display">{L({ en: `Sign in to ${BRAND.name.en}`, ar: `تسجيل الدخول إلى ${BRAND.name.ar}` })}</Text>
        <Text tone="text-muted">{api.auth ? L({ en: 'Sign in with the work email your administrator added. We send you a one-time code; there is no password.', ar: 'سجّل الدخول ببريد العمل الذي أضافه مسؤولك. نرسل لك رمزًا لمرة واحدة؛ لا توجد كلمة مرور.' }) : L({ en: 'A CRM for UAE businesses. This is a demo with invented data: choose a person to see what their role can do.', ar: 'نظام لإدارة علاقات العملاء لشركات الإمارات. هذا عرض تجريبي ببيانات وهمية: اختر شخصًا لترى ما يستطيع دوره فعله.' })}</Text>
        {api.auth ? <CodeSignIn /> : <>
        <Banner tone="info" body={L({ en: 'Nothing here is real: no customer data, no email is sent, and AI suggestions use a built-in demo provider.', ar: 'لا شيء هنا حقيقي: لا بيانات عملاء ولا يُرسل بريد وتستخدم اقتراحات الذكاء الاصطناعي مزودًا تجريبيًا مدمجًا.' })} />
        <Card><Stack gap={2}>
          <Text variant="h3" level={2}>{L({ en: 'Choose a person', ar: 'اختر شخصًا' })}</Text>
          {users.map((u) => (
            <Button key={u.id} variant="secondary" full label={`${u.name} · ${u.roleName}${u.isAdmin ? ` · ${L({ en: 'Admin', ar: 'مسؤول' })}` : ''}`} onPress={async () => { await api.signIn(u.id); router.replace('/crm'); }} accessibilityLabel={`${L({ en: 'Sign in as', ar: 'الدخول باسم' })} ${u.name}`} testID={`login-${u.id}`} />
          ))}
        </Stack></Card>
        </>}
      </View>
    </ScrollView>
  );
}
