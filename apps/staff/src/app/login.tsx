import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { dashboard } from '@app/api';
import { Banner, Button, Card, Stack, Text, TextField, space } from '@app/ui';
import { ROLE, Screen, useL, useSession } from '@/features/kit';

/**
 * S30 sign-in. The phone + 6-digit code fields show the real flow's shape; in this demo build
 * the code is not sent and you pick a seeded staff member instead. Real OTP = Supabase Auth.
 */
export default function Login() {
  const L = useL();
  const router = useRouter();
  const { setSession } = useSession();
  const [phone, setPhone] = useState('+971');
  const [busy, setBusy] = useState<string | null>(null);
  const go = async (id: string) => {
    setBusy(id);
    try {
      setSession(await dashboard.signIn(id));
      router.replace('/');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Screen title={L({ en: 'Sign in', ar: 'تسجيل الدخول' })}>
      <Stack gap={3}>
        <TextField ltr label={L({ en: 'Mobile number', ar: 'رقم الجوال' })} value={phone} onChangeText={setPhone} inputMode="tel" autoComplete="tel" />
        <Button full label={L({ en: 'Send code', ar: 'إرسال الرمز' })} disabled />
        <Banner tone="warning" title={L({ en: 'Demo build', ar: 'نسخة تجريبية' })} body={L({ en: 'Codes are not sent in the demo. Pick a team member below to sign in as them.', ar: 'لا تُرسل الرموز في النسخة التجريبية. اختر أحد أعضاء الفريق أدناه لتسجيل الدخول باسمه.' })} />
        <Card>
          <Stack gap={2}>
            {dashboard.demoRoles().map((r) => (
              <Button key={r.staffId} testID={`signin-${r.name}`} full variant="secondary" loading={busy === r.staffId} disabled={!!busy}
                label={`${r.name} · ${L(ROLE[r.role] ?? { en: r.role, ar: r.role })}`} onPress={() => void go(r.staffId)} />
            ))}
          </Stack>
        </Card>
        <View style={{ height: space[4] }} />
        <Text variant="caption" tone="text-muted" align="center">{L({ en: 'Staff app · working name', ar: 'تطبيق الموظفين · اسم مؤقت' })}</Text>
      </Stack>
    </Screen>
  );
}
