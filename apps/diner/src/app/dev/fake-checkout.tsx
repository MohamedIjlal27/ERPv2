import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { rewards } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Card, Stack, Text } from '@app/ui';
import { Screen, useL, useMe } from '@/features/kit';

/** Stand-in for the PSP's hosted subscription checkout. Never asks for card data. */
export default function FakeCheckout() {
  const { session, return: ret } = useLocalSearchParams<{ session?: string; return?: string }>();
  const L = useL();
  const { money } = useI18n();
  const router = useRouter();
  const { refresh } = useMe();
  const [busy, setBusy] = useState(false);
  const done = async (approved: boolean) => {
    setBusy(true);
    try {
      await rewards.completeCheckout(String(session), approved);
    } finally {
      refresh();
      setBusy(false);
      router.replace((ret ? String(ret) : '/') as never);
    }
  };
  return (
    <Screen title={L({ en: 'Payment partner (demo)', ar: 'شريك الدفع (تجريبي)' })}>
      <Banner tone="warning" body={L({ en: 'This page stands in for the hosted checkout where a real card would be saved. No card is entered here.', ar: 'تحل هذه الصفحة محل صفحة الدفع التي تُحفظ فيها البطاقة فعليًا. لا تُدخل أي بطاقة هنا.' })} />
      <Card>
        <Stack gap={3}>
          <Text variant="body">{L({ en: `Today: ${money(0)}. After the free month: ${money(rewards.planPriceMinor)} a month.`, ar: `اليوم: ${money(0)}. بعد الشهر المجاني: ${money(rewards.planPriceMinor)} شهريًا.` })}</Text>
          <Button full testID="checkout-approve" loading={busy} label={L({ en: 'Approve (demo)', ar: 'موافقة (تجريبي)' })} onPress={() => void done(true)} />
          <Button full variant="secondary" label={L({ en: 'Decline (demo)', ar: 'رفض (تجريبي)' })} disabled={busy} onPress={() => void done(false)} />
        </Stack>
      </Card>
    </Screen>
  );
}
