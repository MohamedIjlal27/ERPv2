import { useState } from 'react';
import { View } from 'react-native';
import { dashboard, staff, type Range } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Card, Row, Segmented, Stack, Text, radius, useTheme } from '@app/ui';
import { ErrorBox, Loading, Screen, useL, useLoad, useSession } from '@/features/kit';

/** S41 my tips + S42 missions. */
export default function MyTips() {
  const L = useL();
  const { c } = useTheme();
  const { locale } = useI18n();
  const { session } = useSession();
  const [range, setRange] = useState<Range>('today');
  const tips = useLoad(() => dashboard.tips(range), [range]);
  const missions = useLoad(() => staff.missions(), []);
  const mine = (tips.data ?? []).find((t) => t.staffId === session?.staffId);

  return (
    <Screen title={L({ en: 'My tips', ar: 'إكرامياتي' })} onRefresh={() => { tips.reload(); missions.reload(); }}>
      <Segmented label={L({ en: 'Period', ar: 'الفترة' })} value={range} onChange={setRange}
        options={[{ value: 'today', label: L({ en: 'Today', ar: 'اليوم' }) }, { value: '7d', label: L({ en: '7 days', ar: '7 أيام' }) }, { value: '30d', label: L({ en: '30 days', ar: '30 يومًا' }) }]} />
      {tips.error ? <ErrorBox code={tips.error} onRetry={tips.reload} /> : !tips.data ? <Loading rows={2} /> : (
        <Card>
          <Stack gap={1} style={{ alignItems: 'center' }}>
            <Text variant="label" tone="text-muted">{L({ en: 'Your tips', ar: 'إكرامياتك' })}</Text>
            <AmountText minor={mine?.tipsMinor ?? 0} variant="display" />
            <Text variant="label" tone="text-muted">{mine ? L({ en: `${mine.payments} payments · ${(mine.tipRateBp / 100).toFixed(1)}% average`, ar: `${mine.payments} عملية · متوسط ${(mine.tipRateBp / 100).toFixed(1)}%` }) : L({ en: 'No tips in this period yet.', ar: 'لا توجد إكراميات في هذه الفترة بعد.' })}</Text>
          </Stack>
        </Card>
      )}
      <Text variant="caption" tone="text-muted">{L({ en: 'You receive 100% of your tips. Nothing is deducted; card fees on tips are paid by the venue.', ar: 'تحصل على 100% من إكرامياتك. لا يُخصم أي شيء؛ وتتحمل المنشأة رسوم البطاقات على الإكراميات.' })}</Text>
      <Text variant="h2">{L({ en: 'Missions', ar: 'المهام' })}</Text>
      {missions.error ? <ErrorBox code={missions.error} onRetry={missions.reload} /> : !missions.data ? <Loading rows={2} /> : missions.data.map((m) => {
        const pct = Math.min(100, Math.round((m.current / m.target) * 100));
        const days = Math.max(0, Math.ceil((Date.parse(m.endsAt) - Date.now()) / 86_400_000));
        return (
          <Card key={m.id}>
            <Stack gap={2}>
              <Text variant="body" weight="semibold">{locale === 'ar' && m.title.ar ? m.title.ar : m.title.en}</Text>
              <View role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ height: 8, borderRadius: radius.pill, backgroundColor: c['surface-2'], overflow: 'hidden' }}>
                <View style={{ width: `${pct}%`, height: '100%', backgroundColor: pct >= 100 ? c.success : c.accent }} />
              </View>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="label">{`${m.current} / ${m.target}`}</Text>
                <Text variant="caption" tone="text-muted">{L({ en: `${days} days left`, ar: `متبقٍ ${days} أيام` })}</Text>
              </Row>
            </Stack>
          </Card>
        );
      })}
    </Screen>
  );
}
