import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { dashboard } from '@app/api';
import { Banner, Button, Card, Stack, Text, layout, space, useTheme } from '@app/ui';
import { LangToggle } from '@/components/GuestShell';
import { ROLE_LABEL, useL, useSession } from '@/features/dashboard/kit';

/**
 * S50 sign-in. DEMO ONLY: pick a seeded staff member to see role-gated screens.
 * The real screen is phone/email OTP via Supabase Auth (replica-backend); no passwords here.
 */
export default function Login() {
  const { c } = useTheme();
  const L = useL();
  const router = useRouter();
  const { setSession } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const roles = dashboard.demoRoles();

  const go = async (id: string) => {
    setBusy(id);
    setErr(false);
    try {
      const s = await dashboard.signIn(id);
      setSession(s);
      router.replace(s.role === 'waiter' ? '/dashboard/payments' : '/dashboard');
    } catch {
      setErr(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', padding: space[4] }}>
      <View style={{ width: '100%', maxWidth: layout['guest-max'], gap: space[4], marginTop: space[10] }}>
        <View style={{ alignItems: 'flex-end' }}><LangToggle /></View>
        <Text variant="h1">{L({ en: 'Sign in to your dashboard', ar: 'تسجيل الدخول إلى لوحة التحكم' })}</Text>
        <Banner tone="warning" title={L({ en: 'Demo sign-in', ar: 'تسجيل دخول تجريبي' })}
          body={L({ en: 'Choose a demo staff member to see what each role can do. The real sign-in sends a one-time code to your phone.', ar: 'اختر موظفًا تجريبيًا لمعرفة صلاحيات كل دور. تسجيل الدخول الفعلي يرسل رمزًا لمرة واحدة إلى هاتفك.' })} />
        {err ? <Banner tone="danger" body={L({ en: "That account can't sign in.", ar: 'لا يمكن لهذا الحساب تسجيل الدخول.' })} /> : null}
        <Card>
          <Stack gap={2}>
            {roles.map((r) => (
              <Button key={r.staffId} testID={`signin-${r.role}-${r.name}`} full variant="secondary" loading={busy === r.staffId} disabled={!!busy}
                label={`${r.name} · ${L(ROLE_LABEL[r.role] ?? { en: r.role, ar: r.role })}`} onPress={() => void go(r.staffId)} />
            ))}
          </Stack>
        </Card>
      </View>
    </View>
  );
}
