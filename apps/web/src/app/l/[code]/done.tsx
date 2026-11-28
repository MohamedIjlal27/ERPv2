import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Clock, XCircle } from 'lucide-react-native';
import { api, type Attempt } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Button, Card, Skeleton, StateView, Stack, Text, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';

export async function generateStaticParams(): Promise<{ code: string }[]> {
  return ['cater-0412', 'deposit-terrace'].map((code) => ({ code }));
}

/** S22 payment link result */
export default function LinkDone() {
  const { code, attempt } = useLocalSearchParams<{ code: string; attempt?: string }>();
  const { t } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const [a, setA] = useState<Attempt | null>(null);

  useEffect(() => {
    if (!attempt) return;
    let alive = true;
    let tries = 0;
    const tick = async () => {
      const next = await api.getAttempt(String(attempt)).catch(() => null);
      if (!alive || !next) return;
      setA(next);
      if ((next.status === 'pending' || next.status === 'unknown') && tries++ < 40) setTimeout(tick, 1500);
    };
    void tick();
    return () => { alive = false; };
  }, [attempt]);

  if (!a) return <GuestShell><Stack gap={3} aria-busy><Skeleton height={56} width={56} /><Skeleton height={24} /></Stack></GuestShell>;
  if (a.status === 'captured') {
    return (
      <GuestShell>
        <StateView tone="success" icon={<CheckCircle2 color={c.success} size={24} />} title={t('result.success.title')} body={t('result.success.body')} />
        <Card><Stack gap={2}>
          <AmountText minor={a.amountMinor} variant="display" />
          <Text variant="caption" tone="text-muted">{t('result.receiptNo', { no: a.receiptNo ?? '' })}</Text>
        </Stack></Card>
      </GuestShell>
    );
  }
  if (a.status === 'pending' || a.status === 'unknown') {
    return <GuestShell><StateView icon={<Clock color={c.accent} size={24} />} title={t('result.unknown.title')} body={t('result.unknown.body')} /></GuestShell>;
  }
  return (
    <GuestShell>
      <StateView tone="danger" icon={<XCircle color={c.danger} size={24} />} title={t('result.failed.title')} body={t('result.failed.body')}
        action={<Button label={t('common.retry')} onPress={() => router.replace(`/l/${code}` as never)} />} />
    </GuestShell>
  );
}
