import { useState } from 'react';
import { View } from 'react-native';
import { dashboard, type Range } from '@app/api';
import { useI18n } from '@app/i18n';
import { Card, Row, Stack, Text, space } from '@app/ui';
import { Bars, DashShell, Kpi, LoadState, RangePicker, fmtDate, useL, useLoad } from '@/features/dashboard/kit';

const METHOD = { apple_pay: 'Apple Pay', google_pay: 'Google Pay', card: { en: 'Card', ar: 'بطاقة' } } as const;

/** S51 overview */
export default function Overview() {
  const L = useL();
  const { money, locale } = useI18n();
  const [range, setRange] = useState<Range>('7d');
  const s = useLoad(() => dashboard.overview(range), [range]);
  const o = s.data;

  return (
    <DashShell title={{ en: 'Overview', ar: 'نظرة عامة' }} requires="overview.view" action={<RangePicker value={range} onChange={setRange} />}>
      <LoadState state={s}>
        {o ? (
          <Stack gap={4}>
            {o.payments === 0 ? (
              <Card><Text variant="body" tone="text-muted">{L({ en: 'No payments in this period yet. They appear here the moment a guest pays.', ar: 'لا توجد مدفوعات في هذه الفترة بعد. ستظهر هنا فور دفع أي ضيف.' })}</Text></Card>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
              <Kpi label={L({ en: 'Sales paid by phone', ar: 'المبيعات المدفوعة عبر الهاتف' })} minor={o.grossMinor} hint={L({ en: `${o.payments} payments`, ar: `${o.payments} عملية دفع` })} />
              <Kpi label={L({ en: 'Tips', ar: 'الإكراميات' })} minor={o.tipsMinor} hint={L({ en: `${(o.tipRateBp / 100).toFixed(1)}% of sales`, ar: `${(o.tipRateBp / 100).toFixed(1)}% من المبيعات` })} />
              <Kpi label={L({ en: 'Average payment', ar: 'متوسط الدفعة' })} minor={o.avgTicketMinor} />
              <Kpi label={L({ en: 'Refunds', ar: 'المبالغ المستردة' })} minor={o.refundsMinor} />
              <Kpi label={L({ en: 'Guest rating', ar: 'تقييم الضيوف' })} value={o.ratingAvg === null ? '–' : `${o.ratingAvg.toFixed(1)} / 5`} hint={L({ en: `${o.ratingCount} ratings`, ar: `${o.ratingCount} تقييم` })} />
              <Kpi label={L({ en: 'Open tables now', ar: 'الطاولات المفتوحة الآن' })} value={String(o.openTables)} />
            </View>
            <Bars label={L({ en: 'Sales by day', ar: 'المبيعات حسب اليوم' })} data={o.byDay.map((d) => ({ label: fmtDate(d.date, locale), value: d.grossMinor, display: money(d.grossMinor) }))} />
            <Card>
              <Stack gap={2}>
                <Text variant="h3">{L({ en: 'How guests paid', ar: 'طرق دفع الضيوف' })}</Text>
                {o.byMethod.map((m) => {
                  const name = METHOD[m.method as keyof typeof METHOD];
                  return (
                    <Row key={m.method} style={{ justifyContent: 'space-between' }}>
                      <Text variant="body">{typeof name === 'string' ? name : name ? L(name) : m.method}</Text>
                      <Text variant="body" weight="semibold">{`${m.count} · ${Math.round((m.count / Math.max(1, o.payments)) * 100)}%`}</Text>
                    </Row>
                  );
                })}
              </Stack>
            </Card>
          </Stack>
        ) : null}
      </LoadState>
    </DashShell>
  );
}
