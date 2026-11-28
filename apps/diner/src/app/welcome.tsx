import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { PayError } from '@app/core';
import { rewards, type ConsentPurpose } from '@app/api';
import { Banner, Button, Card, Stack, Text, TextField, space, useTheme } from '@app/ui';
import { Screen, useL, useMe } from '@/features/kit';

const PURPOSES: { key: ConsentPurpose; required: boolean; label: { en: string; ar: string }; body: { en: string; ar: string } }[] = [
  { key: 'service', required: true, label: { en: 'Run my membership (required)', ar: 'إدارة عضويتي (إلزامي)' }, body: { en: 'We use your name, number and payments at partner venues to give you discounts and points.', ar: 'نستخدم اسمك ورقمك ومدفوعاتك لدى الشركاء لمنحك الخصومات والنقاط.' } },
  { key: 'marketing', required: false, label: { en: 'Send me offers', ar: 'أرسل لي العروض' }, body: { en: 'Occasional messages about new venues and offers. Turn off any time.', ar: 'رسائل عرضية عن المطاعم والعروض الجديدة. يمكنك الإيقاف في أي وقت.' } },
  { key: 'analytics', required: false, label: { en: 'Help improve the app', ar: 'المساعدة في تحسين التطبيق' }, body: { en: 'Anonymous usage statistics.', ar: 'إحصاءات استخدام مجهولة الهوية.' } },
  { key: 'partner_sharing', required: false, label: { en: 'Share my visits with venues', ar: 'مشاركة زياراتي مع المطاعم' }, body: { en: 'Venues I visit can see my name and visit history to recognise me.', ar: 'يمكن للمطاعم التي أزورها رؤية اسمي وسجل زياراتي للتعرف علي.' } },
];

/** S80 onboarding: name, phone (OTP in the real build), per-purpose consent (PDPL), or demo sign-in. */
export default function Welcome() {
  const L = useL();
  const { c } = useTheme();
  const router = useRouter();
  const { refresh } = useMe();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+971');
  const [consent, setConsent] = useState<Record<ConsentPurpose, boolean>>({ service: false, marketing: false, analytics: false, partner_sharing: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const valid = name.trim().length > 1 && phone.replace(/\D/g, '').length >= 9 && consent.service;

  const join = async () => {
    setBusy(true);
    setErr(null);
    try {
      await rewards.signUp({ name, phone, consents: consent });
      refresh();
      router.replace('/trial');
    } catch (e) {
      setErr(e instanceof PayError ? L({ en: 'Check your name, number and the required consent.', ar: 'تحقق من الاسم والرقم والموافقة الإلزامية.' }) : L({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={L({ en: 'Save every time you eat out', ar: 'وفّر في كل مرة تتناول فيها الطعام خارجًا' })}
      footer={<Button full size="lg" testID="join" label={L({ en: 'Continue', ar: 'متابعة' })} disabled={!valid} loading={busy} onPress={() => void join()} />}>
      <Text variant="body" tone="text-muted">{L({ en: 'Member discounts at partner restaurants, applied when you pay the bill from your phone.', ar: 'خصومات للأعضاء لدى المطاعم الشريكة، تُطبّق عند دفع الفاتورة من هاتفك.' })}</Text>
      {err ? <Banner tone="danger" body={err} /> : null}
      <TextField label={L({ en: 'Your name', ar: 'اسمك' })} value={name} onChangeText={setName} autoComplete="name" />
      <TextField ltr label={L({ en: 'Mobile number', ar: 'رقم الجوال' })} value={phone} onChangeText={setPhone} inputMode="tel" autoComplete="tel"
        hint={L({ en: 'In the live app we text you a 6-digit code. The demo skips it.', ar: 'في التطبيق الفعلي نرسل إليك رمزًا من 6 أرقام. النسخة التجريبية تتخطاه.' })} />
      <Card>
        <Stack gap={3}>
          <Text variant="h3">{L({ en: 'Your choices', ar: 'اختياراتك' })}</Text>
          {PURPOSES.map((p) => {
            const on = consent[p.key];
            return (
              <Pressable key={p.key} role="checkbox" aria-checked={on} testID={`consent-${p.key}`} onPress={() => setConsent({ ...consent, [p.key]: !on })}
                style={{ flexDirection: 'row', gap: space[3], alignItems: 'flex-start', minHeight: 44 }}>
                <View style={{ width: 24, height: 24, borderRadius: 4, borderWidth: 2, marginTop: 2, borderColor: on ? c.accent : c['border-input'], backgroundColor: on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  {on ? <Check size={16} color={c['on-accent']} /> : null}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="body" weight="semibold">{L(p.label)}</Text>
                  <Text variant="caption" tone="text-muted">{L(p.body)}</Text>
                </View>
              </Pressable>
            );
          })}
          <Text variant="caption" tone="text-muted">{L({ en: `Optional choices start off. Change them any time in Profile → Privacy. Policy version ${rewards.policyVersion}.`, ar: `الخيارات الاختيارية غير مفعّلة افتراضيًا. غيّرها في أي وقت من الملف الشخصي ← الخصوصية. إصدار السياسة ${rewards.policyVersion}.` })}</Text>
        </Stack>
      </Card>
      <Card>
        <Stack gap={2}>
          <Text variant="label" tone="text-muted">{L({ en: 'Demo: sign in as an existing member', ar: 'تجريبي: سجّل الدخول كعضو حالي' })}</Text>
          {rewards.demoDiners().map((d) => (
            <Button key={d.id} variant="secondary" testID={`demo-${d.id}`} label={`${d.name}${d.member ? ' ★' : ''}`} onPress={() => void rewards.signIn(d.id).then(() => { refresh(); router.replace('/'); })} />
          ))}
        </Stack>
      </Card>
    </Screen>
  );
}
