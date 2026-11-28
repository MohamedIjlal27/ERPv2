import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api, fakePsp, type Attempt } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Skeleton, Stack, Text, layout, space, useTheme } from '@app/ui';

/**
 * Stand-in for the PSP's hosted checkout. It never asks for card data: it only lets you
 * choose the outcome, then "sends the webhook" to the fake backend and returns.
 * Not included in production builds (route group is removed by the build step).
 */
export default function FakePspPage() {
  const { attempt: attemptId, return: ret } = useLocalSearchParams<{ attempt?: string; return?: string }>();
  const { t } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const [a, setA] = useState<Attempt | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (attemptId) void api.getAttempt(String(attemptId)).then(setA).catch(() => setA(null));
  }, [attemptId]);

  const back = () => router.replace(`${ret ?? '/'}?attempt=${attemptId ?? ''}` as never);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
      back();
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c['surface-2'], alignItems: 'center', padding: space[4] }}>
      <View style={{ width: '100%', maxWidth: layout['guest-max'], gap: space[4] }}>
        <Banner tone="warning" title={t('fake.psp.title')} body={t('fake.psp.body')} />
        <Card>
          {a ? (
            <Stack gap={3}>
              <Text variant="label" tone="text-muted">{`Attempt ${a.id} · ${a.method ?? ''}`}</Text>
              <AmountText minor={a.amountMinor} variant="display" />
              <Button testID="psp-approve" full size="lg" label={t('fake.psp.approve')} loading={busy} onPress={() => void act(() => fakePsp.approve(a.id))} />
              <Button testID="psp-approve-dup" full variant="secondary" label={`${t('fake.psp.approve')} + duplicate webhook`} disabled={busy} onPress={() => void act(() => fakePsp.approve(a.id, { duplicateWebhook: true }))} />
              <Button testID="psp-decline" full variant="danger" label={t('fake.psp.decline')} disabled={busy} onPress={() => void act(() => fakePsp.decline(a.id))} />
              <Button testID="psp-timeout" full variant="secondary" label={t('fake.psp.timeout')} disabled={busy} onPress={() => void act(() => fakePsp.timeout(a.id))} />
              <Button full variant="ghost" label={t('common.cancel')} disabled={busy} onPress={() => void act(() => api.cancelAttempt(a.id))} />
            </Stack>
          ) : (
            <Stack gap={2} aria-busy><Skeleton height={20} /><Skeleton height={48} /></Stack>
          )}
        </Card>
      </View>
    </View>
  );
}
