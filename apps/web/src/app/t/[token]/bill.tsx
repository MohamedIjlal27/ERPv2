import { useState } from 'react';
import { useRouter } from 'expo-router';
import { api } from '@app/api';
import { CheckCircle2, Receipt, WifiOff } from 'lucide-react-native';
import { remainingMinor, unpaidMinor } from '@app/core';
import { useI18n } from '@app/i18n';
import { Banner, Button, Card, Skeleton, StateView, Stack, Text, useTheme } from '@app/ui';
import { BillCard } from '@/components/BillCard';
import { GuestShell } from '@/components/GuestShell';
import { useGuest } from '@/features/guest/GuestContext';

/** S02 Bill, S15 settled, plus empty / loading / error / stale / offline */
export default function BillScreen() {
  const g = useGuest();
  const { t, money, locale } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const [machineAsked, setMachineAsked] = useState(false);

  const venue = g.ctx?.venue;
  const title = t('bill.title');
  const subtitle = g.ctx ? `${locale === 'ar' && venue?.name.ar ? venue.name.ar : venue?.name.en} · ${t('landing.table', { label: g.ctx.table.label })}` : undefined;

  if (g.phase === 'invalid' || g.phase === 'error') {
    return (
      <GuestShell title={title}>
        <StateView tone="danger" icon={<Receipt color={c.danger} size={24} />} title={t('landing.invalid.title')} body={t('landing.invalid.body')} code={g.errorCode ?? undefined} />
      </GuestShell>
    );
  }

  if (g.phase === 'loading' || g.billPhase === 'loading' || !venue) {
    return (
      <GuestShell title={title} subtitle={subtitle}>
        <Card>
          <Stack gap={3} aria-busy>
            {[0, 1, 2, 3].map((k) => <Skeleton key={k} height={20} />)}
            <Skeleton height={28} width="60%" />
          </Stack>
        </Card>
      </GuestShell>
    );
  }

  if (g.billPhase === 'error') {
    return (
      <GuestShell title={title} subtitle={subtitle}>
        <StateView tone="danger" icon={<WifiOff color={c.danger} size={24} />} title={t('bill.error.title')} body={t('bill.error.body')}
          action={<Button label={t('common.retry')} variant="secondary" onPress={g.retry} />} />
      </GuestShell>
    );
  }

  const bill = g.bill;
  if (!bill || (bill.status === 'paid' && unpaidMinor(bill) === 0)) {
    // No open bill: either never opened (empty) or just settled
    return (
      <GuestShell title={title} subtitle={subtitle}>
        {bill ? (
          <StateView tone="success" icon={<CheckCircle2 color={c.success} size={24} />} title={t('bill.settled.title')} body={t('bill.settled.body')} />
        ) : (
          <StateView icon={<Receipt color={c.accent} size={24} />} title={t('bill.empty.title')} body={t('bill.empty.body')} />
        )}
      </GuestShell>
    );
  }

  if (bill.items.filter((i) => !i.voided).length === 0) {
    return (
      <GuestShell title={title} subtitle={subtitle}>
        <StateView icon={<Receipt color={c.accent} size={24} />} title={t('bill.empty.title')} body={t('bill.empty.body')} />
      </GuestShell>
    );
  }

  const payable = remainingMinor(bill);
  const canPay = g.online && !g.stale && payable > 0 && (bill.status === 'open' || bill.status === 'part_paid');

  return (
    <GuestShell
      title={title}
      subtitle={subtitle}
      footer={
        <Stack gap={2}>
          {bill.reservedMinor > 0 ? <Text variant="caption" tone="text-muted" align="center" live>{t('bill.inProgress', { amount: money(bill.reservedMinor) })}</Text> : null}
          <Text variant="caption" tone="text-muted" align="center">{t('checkout.noFee')}</Text>
          <Button
            size="lg"
            full
            testID="pay-cta"
            label={payable > 0 ? `${t('bill.pay')} · ${money(payable)}` : t('bill.pay')}
            disabled={!canPay}
            onPress={() => router.push(`/t/${g.token}/pay`)}
          />
          {machineAsked ? (
            <Text variant="caption" tone="success" align="center" live>{t('bill.cardMachineSent')}</Text>
          ) : (
            <Button full variant="ghost" testID="ask-card-machine" label={t('bill.cardMachine')}
              onPress={() => { if (g.ctx) void api.askForCardMachine(g.ctx.table.id).then(() => setMachineAsked(true)).catch(() => undefined); }} />
          )}
        </Stack>
      }
    >
      {g.stale ? <Banner tone="warning" body={t('bill.stale')} /> : null}
      <BillCard bill={bill} vatRateBp={venue.vatRateBp} inclusive={venue.pricesIncludeVat} />
    </GuestShell>
  );
}
