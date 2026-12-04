import { useState } from 'react';
import { ScrollView } from 'react-native';
import { can, ORDER_NEXT, type OrderStatus } from '@app/core';
import { orders } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Stack, Text, space } from '@app/ui';
import { Chip, ErrorBox, Loading, Screen, ago, useL, useLoad, useSession } from '@/features/kit';

const LABEL: Record<OrderStatus, { en: string; ar: string }> = {
  placed: { en: 'New', ar: 'جديد' }, accepted: { en: 'Accepted', ar: 'مقبول' }, preparing: { en: 'Preparing', ar: 'قيد التحضير' }, ready: { en: 'Ready', ar: 'جاهز' },
  served: { en: 'Served', ar: 'تم التقديم' }, rejected: { en: 'Rejected', ar: 'مرفوض' }, cancelled: { en: 'Cancelled', ar: 'ملغى' },
};
const ACTION: Partial<Record<OrderStatus, { en: string; ar: string }>> = {
  accepted: { en: 'Accept', ar: 'قبول' }, preparing: { en: 'Preparing', ar: 'قيد التحضير' }, ready: { en: 'Ready for pickup', ar: 'جاهز للاستلام' }, served: { en: 'Served', ar: 'تم التقديم' }, rejected: { en: 'Reject', ar: 'رفض' },
};

/** S43 order alerts: new orders on my tables, accept / prepare / serve / reject. */
export default function StaffOrders() {
  const L = useL();
  const { locale } = useI18n();
  const { session } = useSession();
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [err, setErr] = useState(false);
  const s = useLoad(() => orders.listOrders({ scope }), [scope]);
  const canAct = can(session?.role, 'menu.toggle_availability');

  return (
    <Screen title={L({ en: 'Orders', ar: 'الطلبات' })} onRefresh={s.reload}>
      <ScrollView horizontal contentContainerStyle={{ gap: space[2] }}>
        <Chip label={L({ en: 'Active', ar: 'النشطة' })} selected={scope === 'active'} onPress={() => setScope('active')} />
        <Chip label={L({ en: 'All', ar: 'الكل' })} selected={scope === 'all'} onPress={() => setScope('all')} />
      </ScrollView>
      {err ? <Banner tone="danger" body={L({ en: 'That change is not possible any more.', ar: 'لم يعد هذا التغيير ممكنًا.' })} /> : null}
      {s.error ? <ErrorBox code={s.error} onRetry={s.reload} /> : !s.data ? <Loading /> : s.data.length === 0 ? (
        <Text variant="body" tone="text-muted" align="center">{L({ en: 'No orders for your tables right now.', ar: 'لا توجد طلبات لطاولاتك الآن.' })}</Text>
      ) : s.data.map((o) => (
        <Card key={o.id}>
          <Stack gap={2}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="h3">{`${L({ en: 'Table', ar: 'طاولة' })} ${o.tableLabel}`}</Text>
              <Pill tone={o.status === 'placed' ? 'warning' : o.status === 'served' ? 'success' : 'info'} label={L(LABEL[o.status])} />
            </Row>
            <Text variant="caption" tone="text-muted">{`${ago(o.createdAt, locale)} · ${o.payMode === 'now' ? L({ en: 'pays now', ar: 'يدفع الآن' }) : L({ en: 'on the bill', ar: 'على الفاتورة' })}`}</Text>
            {o.lines.map((l, i) => (
              <Stack key={i} gap={0}>
                <Text variant="body" weight="semibold">{`${l.qty} × ${locale === 'ar' && l.name.ar ? l.name.ar : l.name.en}`}</Text>
                {l.modifiers.length ? <Text variant="caption" tone="text-muted">{l.modifiers.map((m) => (locale === 'ar' && m.ar ? m.ar : m.en)).join(', ')}</Text> : null}
                {l.note ? <Text variant="caption" tone="warning">{`“${l.note}”`}</Text> : null}
              </Stack>
            ))}
            <AmountText minor={o.totalMinor} weight="semibold" />
            {canAct ? (
              <Row gap={2} style={{ flexWrap: 'wrap' }}>
                {ORDER_NEXT[o.status].filter((x) => x !== 'cancelled').map((to) => (
                  <Button key={to} size="sm" testID={`order-${o.id}-${to}`} variant={to === 'rejected' ? 'danger' : to === 'accepted' ? 'primary' : 'secondary'} label={L(ACTION[to] ?? LABEL[to])}
                    onPress={() => { setErr(false); void orders.setOrderStatus(o.id, to).catch(() => setErr(true)); }} />
                ))}
              </Row>
            ) : null}
          </Stack>
        </Card>
      ))}
    </Screen>
  );
}
