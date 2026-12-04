import { useState } from 'react';
import { View } from 'react-native';
import { can, ORDER_NEXT, PayError, type OrderStatus } from '@app/core';
import { orders, type OrderRow } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Segmented, Stack, Text, space } from '@app/ui';
import { DashShell, LoadState, fmtDateTime, useL, useLoad, useSession } from '@/features/dashboard/kit';

export const ORDER_LABEL: Record<OrderStatus, { en: string; ar: string }> = {
  placed: { en: 'New', ar: 'جديد' }, accepted: { en: 'Accepted', ar: 'مقبول' }, preparing: { en: 'Preparing', ar: 'قيد التحضير' }, ready: { en: 'Ready', ar: 'جاهز' },
  served: { en: 'Served', ar: 'تم التقديم' }, rejected: { en: 'Rejected', ar: 'مرفوض' }, cancelled: { en: 'Cancelled', ar: 'ملغى' },
};
const ACTION: Partial<Record<OrderStatus, { en: string; ar: string }>> = {
  accepted: { en: 'Accept', ar: 'قبول' }, preparing: { en: 'Preparing', ar: 'قيد التحضير' }, ready: { en: 'Ready for pickup', ar: 'جاهز للاستلام' }, served: { en: 'Served', ar: 'تم التقديم' }, rejected: { en: 'Reject', ar: 'رفض' },
};

/** S55 orders: live queue with status actions. */
export default function Orders() {
  const L = useL();
  const { locale } = useI18n();
  const { session } = useSession();
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [err, setErr] = useState<string | null>(null);
  const s = useLoad(() => orders.listOrders({ scope }), [scope]);
  const canAct = can(session?.role, 'menu.toggle_availability');

  const move = async (o: OrderRow, to: OrderStatus) => {
    setErr(null);
    try { await orders.setOrderStatus(o.id, to); } catch (e) {
      setErr(e instanceof PayError && e.code === 'FORBIDDEN' ? L({ en: "Your role can't change orders.", ar: 'لا يسمح دورك بتغيير الطلبات.' }) : L({ en: 'That change is not possible any more. The order moved on.', ar: 'لم يعد هذا التغيير ممكنًا. تغيرت حالة الطلب.' }));
    }
  };

  return (
    <DashShell title={{ en: 'Orders', ar: 'الطلبات' }} requires="payments.view"
      action={<View style={{ minWidth: 240 }}><Segmented label={L({ en: 'Show', ar: 'عرض' })} value={scope} onChange={setScope} options={[{ value: 'active', label: L({ en: 'Active', ar: 'النشطة' }) }, { value: 'all', label: L({ en: 'All', ar: 'الكل' }) }]} /></View>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <LoadState state={s}>
        {(s.data ?? []).length === 0 ? (
          <Card><Text variant="body" tone="text-muted">{L({ en: 'No orders right now. New orders appear here instantly.', ar: 'لا توجد طلبات الآن. تظهر الطلبات الجديدة هنا فورًا.' })}</Text></Card>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
            {(s.data ?? []).map((o) => (
              <Card key={o.id} style={{ width: 320, flexGrow: 1, borderWidth: o.status === 'placed' ? 2 : 1 }}>
                <Stack gap={2}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text variant="h3">{`${L({ en: 'Table', ar: 'طاولة' })} ${o.tableLabel}`}</Text>
                    <Pill tone={o.status === 'placed' ? 'warning' : o.status === 'served' ? 'success' : o.status === 'rejected' || o.status === 'cancelled' ? 'danger' : 'info'} label={L(ORDER_LABEL[o.status])} />
                  </Row>
                  <Text variant="caption" tone="text-muted">{`${fmtDateTime(o.createdAt, locale)} · ${o.staffName ?? '–'} · ${o.payMode === 'now' ? L({ en: 'pays now', ar: 'يدفع الآن' }) : L({ en: 'on the bill', ar: 'على الفاتورة' })}`}</Text>
                  {o.lines.map((l, i) => (
                    <Stack key={i} gap={0}>
                      <Text variant="body" weight="semibold">{`${l.qty} × ${locale === 'ar' && l.name.ar ? l.name.ar : l.name.en}`}</Text>
                      {l.modifiers.length ? <Text variant="caption" tone="text-muted">{l.modifiers.map((m) => (locale === 'ar' && m.ar ? m.ar : m.en)).join(', ')}</Text> : null}
                      {l.note ? <Text variant="caption" tone="warning">{`“${l.note}”`}</Text> : null}
                    </Stack>
                  ))}
                  <Row style={{ justifyContent: 'space-between' }}>
                    <AmountText minor={o.totalMinor} weight="semibold" />
                    <Text variant="caption" tone={o.paidMinor >= o.totalMinor ? 'success' : 'text-muted'}>{o.paidMinor >= o.totalMinor ? L({ en: 'Paid', ar: 'مدفوع' }) : o.paidMinor > 0 ? L({ en: 'Part paid', ar: 'مدفوع جزئيًا' }) : L({ en: 'Not paid yet', ar: 'لم يُدفع بعد' })}</Text>
                  </Row>
                  {o.refundNeeded ? <Banner tone="warning" body={L({ en: 'The guest paid for items that were rejected. Refund them from Payments.', ar: 'دفع الضيف ثمن عناصر مرفوضة. استرد المبلغ من صفحة المدفوعات.' })} /> : null}
                  {canAct ? (
                    <Row gap={2} style={{ flexWrap: 'wrap' }}>
                      {ORDER_NEXT[o.status].filter((x) => x !== 'cancelled').map((to) => (
                        <Button key={to} size="sm" testID={`order-${o.id}-${to}`} variant={to === 'rejected' ? 'danger' : to === 'accepted' ? 'primary' : 'secondary'} label={L(ACTION[to] ?? ORDER_LABEL[to])} onPress={() => void move(o, to)} />
                      ))}
                    </Row>
                  ) : null}
                </Stack>
              </Card>
            ))}
          </View>
        )}
      </LoadState>
    </DashShell>
  );
}
