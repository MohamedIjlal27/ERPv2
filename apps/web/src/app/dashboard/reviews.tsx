import { useState } from 'react';
import { dashboard, type Range, type ReviewRow } from '@app/api';
import { useI18n } from '@app/i18n';
import { Card, Pill, Row, Stack, Text } from '@app/ui';
import { DashShell, LoadState, RangePicker, fmtDateTime, useL, useLoad } from '@/features/dashboard/kit';

/** S60 ratings and private feedback from the post-payment prompt. */
export default function Reviews() {
  const L = useL();
  const { locale } = useI18n();
  const [range, setRange] = useState<Range>('30d');
  const s = useLoad(() => dashboard.reviews(range), [range]);
  const rows = s.data ?? [];
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: rows.filter((r) => r.rating === n).length }));

  return (
    <DashShell title={{ en: 'Reviews', ar: 'التقييمات' }} requires="overview.view" action={<RangePicker value={range} onChange={setRange} />}>
      <LoadState state={s}>
        <Stack gap={3}>
          <Card>
            <Stack gap={1}>
              {dist.map((d) => (
                <Row key={d.n} style={{ justifyContent: 'space-between' }}>
                  <Text variant="label">{'★'.repeat(d.n)}</Text>
                  <Text variant="label" weight="semibold">{String(d.count)}</Text>
                </Row>
              ))}
            </Stack>
          </Card>
          {rows.length === 0 ? <Text variant="body" tone="text-muted">{L({ en: 'No ratings yet in this period.', ar: 'لا توجد تقييمات في هذه الفترة بعد.' })}</Text> : null}
          {rows.slice(0, 50).map((r: ReviewRow) => (
            <Card key={r.id}>
              <Stack gap={1}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="label" weight="semibold">{`${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}`}</Text>
                  {r.rating <= 3 ? <Pill tone="warning" label={L({ en: 'Private feedback', ar: 'ملاحظة خاصة' })} /> : <Pill tone="success" label={L({ en: 'Sent to public review', ar: 'أُرسل إلى تقييم عام' })} />}
                </Row>
                {r.comment ? <Text variant="body">{r.comment}</Text> : null}
                <Text variant="caption" tone="text-muted">{`${fmtDateTime(r.at, locale)} · ${r.tableLabel ? `${L({ en: 'Table', ar: 'طاولة' })} ${r.tableLabel}` : ''} · ${r.staffName ?? ''}`}</Text>
              </Stack>
            </Card>
          ))}
        </Stack>
      </LoadState>
    </DashShell>
  );
}
