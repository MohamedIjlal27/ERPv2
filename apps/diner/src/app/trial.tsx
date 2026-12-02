import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Gift } from 'lucide-react-native';
import { PayError } from '@app/core';
import { rewards } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Card, Row, Stack, Text, useTheme } from '@app/ui';
import { Screen, fmtDate, useL, useMe } from '@/features/kit';

/** S81 free trial → hosted PSP subscription checkout (fake page here). */
export default function Trial() {
  const L = useL();
  const { c } = useTheme();
  const { money, locale } = useI18n();
  const router = useRouter();
  const { me } = useMe();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const price = money(rewards.planPriceMinor);
  const endsOn = fmtDate(new Date(Date.now() + rewards.trialDays * 86_400_000).toISOString(), locale);

  const start = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { redirectUrl } = await rewards.startTrial('/');
      router.push(redirectUrl as never);
    } catch (e) {
      const reason = e instanceof PayError ? (e.detail?.reason as string | undefined) : undefined;
      setErr(reason === 'trial_used' ? L({ en: 'This number has already used its free month.', ar: 'استخدم هذا الرقم شهره المجاني من قبل.' }) : reason === 'already_member' ? L({ en: "You're already a member.", ar: 'أنت عضو بالفعل.' }) : L({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={L({ en: 'Your first month is free', ar: 'شهرك الأول مجاني' })}
      footer={
        <Stack gap={2}>
          <Button full size="lg" variant="highlight" testID="start-trial" loading={busy} disabled={me?.isMember} label={L({ en: 'Start free month', ar: 'ابدأ الشهر المجاني' })} onPress={() => void start()} />
          <Button full variant="ghost" label={L({ en: 'Not now', ar: 'ليس الآن' })} onPress={() => router.replace('/')} />
        </Stack>
      }>
      {err ? <Banner tone="danger" body={err} /> : null}
      <Card>
        <Stack gap={2}>
          <Row gap={2}><Gift size={22} color={c.accent} /><Text variant="h2">{L({ en: 'Membership', ar: 'العضوية' })}</Text></Row>
          <Text variant="body">{L({ en: `Free until ${endsOn}, then ${price} a month.`, ar: `مجانًا حتى ${endsOn}، ثم ${price} شهريًا.` })}</Text>
          <Text variant="label" weight="regular" tone="text-muted">{L({ en: '• Member discounts at partner venues, applied when you pay\n• Points on every member payment, spendable on any bill\n• Cancel in one tap, no fee. Cancel within 48 hours of a charge and we refund it in full', ar: '• خصومات للأعضاء لدى المطاعم الشريكة تُطبّق عند الدفع\n• نقاط على كل دفعة للأعضاء يمكن استخدامها في أي فاتورة\n• ألغِ بنقرة واحدة بدون رسوم. إذا ألغيت خلال 48 ساعة من الخصم نرد المبلغ بالكامل' })}</Text>
        </Stack>
      </Card>
      <Text variant="caption" tone="text-muted">{L({ en: `We'll ask for a card on our payment partner's secure page. Nothing is charged today. We remind you 3 days before the free month ends. Placeholder price: ${price}.`, ar: `سنطلب بطاقة في صفحة شريك الدفع الآمنة. لن يتم خصم أي مبلغ اليوم. سنذكّرك قبل 3 أيام من انتهاء الشهر المجاني. سعر مؤقت: ${price}.` })}</Text>
    </Screen>
  );
}
