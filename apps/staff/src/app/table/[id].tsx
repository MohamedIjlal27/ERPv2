import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Zap } from 'lucide-react-native';
import { unpaidMinor } from '@app/core';
import { staff } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Button, Card, Divider, Pill, Row, Stack, Text, useTheme } from '@app/ui';
import { ErrorBox, Loading, Screen, useL, useLoad } from '@/features/kit';

/** S33 table detail: live bill, paid / held, actions. */
export default function TableDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const L = useL();
  const { c } = useTheme();
  const { locale, isRTL } = useI18n();
  const router = useRouter();
  const s = useLoad(() => staff.tableBill(String(id)), [id]);
  const bill = s.data?.bill;

  return (
    <Screen
      title={s.data ? `${L({ en: 'Table', ar: 'طاولة' })} ${s.data.table.label}` : '…'}
      right={<Pressable role="button" aria-label={L({ en: 'Back', ar: 'رجوع' })} onPress={() => router.back()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><ArrowLeft color={c.text} size={22} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} /></Pressable>}
      onRefresh={s.reload}
      footer={bill && unpaidMinor(bill) > 0 ? (
        <Button full size="lg" testID="table-take-payment" icon={<Zap size={20} color={c['on-accent']} />} label={L({ en: 'Take payment on this phone', ar: 'استلام الدفع على هذا الهاتف' })}
          onPress={() => router.push(`/terminal?table=${String(id)}`)} />
      ) : undefined}
    >
      {s.data ? <Button variant="secondary" testID="open-bill-builder" label={bill ? L({ en: 'Add items to the bill', ar: 'إضافة عناصر إلى الفاتورة' }) : L({ en: 'Start a bill', ar: 'بدء فاتورة' })} onPress={() => router.push(`/table/add?id=${String(id)}`)} /> : null}
      {s.error ? <ErrorBox code={s.error} onRetry={s.reload} /> : !s.data ? <Loading /> : !bill ? (
        <Card><Text variant="body" tone="text-muted">{L({ en: 'No open bill on this table.', ar: 'لا توجد فاتورة مفتوحة على هذه الطاولة.' })}</Text></Card>
      ) : (
        <Stack gap={3}>
          <Row gap={2}>
            <Pill tone={bill.status === 'part_paid' ? 'warning' : bill.status === 'needs_attention' ? 'danger' : 'info'} label={bill.status === 'part_paid' ? L({ en: 'Part paid', ar: 'مدفوعة جزئيًا' }) : bill.status === 'needs_attention' ? L({ en: 'Needs attention', ar: 'تحتاج متابعة' }) : L({ en: 'Open', ar: 'مفتوحة' })} />
            <Text variant="caption" tone="text-muted">{`${s.data.table.serverName ?? '–'} · v${bill.version}`}</Text>
          </Row>
          {bill.status === 'needs_attention' ? <Card style={{ borderColor: c.danger }}><Text variant="label" tone="danger">{L({ en: 'More was paid than the bill now shows (the POS changed it after payment). Refund the difference from the dashboard.', ar: 'تم دفع أكثر مما تظهره الفاتورة الآن (تغيرت في نقاط البيع بعد الدفع). استرد الفرق من لوحة التحكم.' })}</Text></Card> : null}
          <Card>
            <Stack gap={2}>
              {bill.items.filter((i) => !i.voided).map((i) => (
                <Row key={i.id} style={{ justifyContent: 'space-between' }}>
                  <Text variant="body" style={{ flex: 1 }}>{`${i.qty} × ${locale === 'ar' && i.nameAr ? i.nameAr : i.name}`}</Text>
                  <AmountText minor={i.lineTotalMinor} />
                </Row>
              ))}
              <Divider />
              <Row style={{ justifyContent: 'space-between' }}><Text variant="label" tone="text-muted">{L({ en: 'Bill total', ar: 'إجمالي الفاتورة' })}</Text><AmountText minor={bill.totalMinor} variant="label" /></Row>
              <Row style={{ justifyContent: 'space-between' }}><Text variant="label" tone="text-muted">{L({ en: 'Paid', ar: 'مدفوع' })}</Text><AmountText minor={bill.paidMinor} variant="label" /></Row>
              {bill.reservedMinor ? <Row style={{ justifyContent: 'space-between' }}><Text variant="label" tone="text-muted">{L({ en: 'Being paid now', ar: 'قيد الدفع الآن' })}</Text><AmountText minor={bill.reservedMinor} variant="label" /></Row> : null}
              <Row style={{ justifyContent: 'space-between' }}><Text variant="h3">{L({ en: 'Left to pay', ar: 'المتبقي' })}</Text><AmountText minor={unpaidMinor(bill)} variant="h2" /></Row>
            </Stack>
          </Card>
          <View />
        </Stack>
      )}
    </Screen>
  );
}
