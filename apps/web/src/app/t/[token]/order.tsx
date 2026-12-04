import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChefHat, XCircle } from 'lucide-react-native';
import { api, orders, type GuestOrder, type I18nText } from '@app/api';
import { orderSteps } from '@app/core';
import { useI18n, type MessageKey } from '@app/i18n';
import { AmountText, Banner, Button, Card, Row, Skeleton, StateView, Stack, Text, space, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { useGuest } from '@/features/guest/GuestContext';

/** S19 order status, live. */
export default function OrderStatus() {
  const g = useGuest();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const tx = (x: I18nText) => (locale === 'ar' && x.ar ? x.ar : x.en);
  const [o, setO] = useState<GuestOrder | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(() => {
    if (!id) { setMissing(true); return; }
    orders.getOrder(String(id)).then(setO).catch(() => setMissing(true));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => (g.ctx ? api.subscribeTable(g.ctx.table.id, load) : undefined), [g.ctx, load]);

  if (missing) return <GuestShell><StateView tone="danger" icon={<XCircle color={c.danger} size={24} />} title={t('error.generic.title')} /></GuestShell>;
  if (!o) return <GuestShell title={t('order.title')}><Stack gap={2} aria-busy><Skeleton height={64} /><Skeleton height={120} /></Stack></GuestShell>;

  const failed = o.status === 'rejected' || o.status === 'cancelled';
  const pickup = o.pickupNumber !== null;
  const STEPS = orderSteps(pickup);
  const idx = o.status === 'served' && pickup ? STEPS.length - 1 : STEPS.indexOf(o.status);
  const lines = g.bill?.items.filter((i) => o.billLineIds.includes(i.id)) ?? [];
  const unpaid = lines.some((i) => !i.voided && i.claimedQty < i.qty - 1e-9);

  return (
    <GuestShell title={t('order.title')} subtitle={pickup ? t('landing.counter', { label: o.tableLabel }) : t('landing.table', { label: o.tableLabel })}>
      {pickup && !failed ? (
        <Card>
          <Stack gap={1} style={{ alignItems: 'center' }}>
            <Text variant="label" tone="text-muted">{t('order.pickup')}</Text>
            <Text variant="display" level={2} aria-label={`${t('order.pickup')} ${o.pickupNumber}`}>{`#${o.pickupNumber}`}</Text>
            {o.status === 'ready' ? <Banner tone="success" title={t('order.status.ready')} /> : <Text variant="caption" tone="text-muted" align="center">{t('order.pickupHint')}</Text>}
          </Stack>
        </Card>
      ) : null}
      {failed ? (
        <Banner tone="danger" title={t(`order.status.${o.status}` as MessageKey)} body={o.refundNeeded ? t('order.refundNeeded') : undefined} />
      ) : (
        <Card>
          <View role="list" style={{ gap: space[3] }}>
            {STEPS.map((s, i) => {
              const done = i <= idx;
              return (
                <View key={s} role="listitem" aria-current={i === idx ? 'step' : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
                  <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? c.accent : c['surface-2'] }}>
                    {done ? <Check size={16} color={c['on-accent']} /> : null}
                  </View>
                  <Text variant="body" weight={i === idx ? 'semibold' : 'regular'} tone={done ? 'text' : 'text-muted'} live={i === idx}>{t(`order.status.${s}` as MessageKey)}</Text>
                </View>
              );
            })}
          </View>
        </Card>
      )}
      <Card>
        <Stack gap={2}>
          {o.lines.map((l, i) => (
            <Row key={i} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text variant="body">{`${l.qty} × ${tx(l.name)}`}</Text>
                {l.modifiers.length ? <Text variant="caption" tone="text-muted">{l.modifiers.map(tx).join(', ')}</Text> : null}
              </View>
              <AmountText minor={l.unitPriceMinor * l.qty} />
            </Row>
          ))}
        </Stack>
      </Card>
      {!failed ? <Text variant="caption" tone="text-muted">{t('order.onBill')}</Text> : null}
      <Stack gap={2}>
        {!failed && o.payMode === 'now' && unpaid ? <Button full testID="order-pay" label={t('order.payNow')} onPress={() => router.push(`/t/${g.token}/pay?order=${o.id}`)} /> : null}
        <Button full variant="secondary" label={t('landing.viewBill')} onPress={() => router.push(`/t/${g.token}/bill`)} />
        <Button full variant="ghost" icon={<ChefHat size={18} color={c.accent} />} label={t('order.another')} onPress={() => router.push(`/t/${g.token}/menu`)} />
      </Stack>
    </GuestShell>
  );
}
