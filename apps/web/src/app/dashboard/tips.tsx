import { useState } from 'react';
import { can } from '@app/core';
import { dashboard, type Range, type TipRow } from '@app/api';
import { AmountText, Banner, Stack, Text } from '@app/ui';
import { DashShell, DataTable, LoadState, RangePicker, useL, useLoad, useSession } from '@/features/dashboard/kit';

/** S59 tips per staff member (waiters see only their own row). */
export default function Tips() {
  const L = useL();
  const { session } = useSession();
  const [range, setRange] = useState<Range>('7d');
  const s = useLoad(() => dashboard.tips(range), [range]);
  const total = (s.data ?? []).reduce((x, r) => x + r.tipsMinor, 0);

  return (
    <DashShell title={{ en: 'Tips', ar: 'الإكراميات' }} requires="tips.view_own" action={<RangePicker value={range} onChange={setRange} />}>
      <Stack gap={3}>
        {!can(session?.role, 'tips.view_all') ? <Banner tone="info" body={L({ en: 'You are seeing your own tips only.', ar: 'تظهر لك إكرامياتك فقط.' })} /> : null}
        <Text variant="body" tone="text-muted">{L({ en: 'Staff receive 100% of their tips: nothing is deducted, and card fees on tips are paid by the venue. Tips go to the server assigned to the table when the guest paid. Refunded payments are left out.', ar: 'يحصل الموظفون على 100% من إكرامياتهم: لا يُخصم أي شيء، وتتحمل المنشأة رسوم البطاقات على الإكراميات. تذهب الإكرامية إلى النادل المسؤول عن الطاولة وقت الدفع. لا تُحتسب المدفوعات المستردة.' })}</Text>
        <LoadState state={s}>
          <DataTable<TipRow>
            caption={L({ en: 'Tips by staff', ar: 'الإكراميات حسب الموظف' })}
            rows={s.data ?? []}
            rowKey={(r) => r.staffId ?? 'pool'}
            empty={L({ en: 'No tips in this period yet.', ar: 'لا توجد إكراميات في هذه الفترة بعد.' })}
            columns={[
              { key: 'name', label: L({ en: 'Staff', ar: 'الموظف' }), width: 160, render: (r) => <Text variant="label" weight="semibold">{r.name}</Text> },
              { key: 'n', label: L({ en: 'Payments', ar: 'العمليات' }), width: 140, end: true, render: (r) => <Text variant="label">{String(r.payments)}</Text> },
              { key: 'rate', label: L({ en: 'Tip rate', ar: 'نسبة الإكرامية' }), width: 110, end: true, render: (r) => <Text variant="label">{`${(r.tipRateBp / 100).toFixed(1)}%`}</Text> },
              { key: 'tips', label: L({ en: 'Tips', ar: 'الإكراميات' }), width: 140, end: true, render: (r) => <AmountText minor={r.tipsMinor} variant="label" weight="semibold" /> },
            ]}
          />
        </LoadState>
        {s.data?.length ? <Text variant="label" align="center">{L({ en: 'Total', ar: 'الإجمالي' })}: <AmountText minor={total} variant="label" weight="semibold" /></Text> : null}
      </Stack>
    </DashShell>
  );
}
