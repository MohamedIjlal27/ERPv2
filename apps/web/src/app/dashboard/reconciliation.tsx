import { useState } from 'react';
import { dashboard, type Range, type ReconDay } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Pill, Stack, Text } from '@app/ui';
import { DashShell, DataTable, LoadState, RangePicker, fmtDate, useL, useLoad } from '@/features/dashboard/kit';

/** S58 reconciliation: phone payments vs POS end-of-day vs PSP payout, per business day (Asia/Dubai). */
export default function Reconciliation() {
  const L = useL();
  const { locale } = useI18n();
  const [range, setRange] = useState<Range>('7d');
  const s = useLoad(() => dashboard.reconciliation(range), [range]);
  const mismatches = (s.data ?? []).filter((d) => d.status === 'mismatch').length;
  const amt = (m: number | null) => (m === null ? <Text variant="label" tone="text-muted">–</Text> : <AmountText minor={m} variant="label" weight="regular" />);

  return (
    <DashShell title={{ en: 'Reconciliation', ar: 'التسوية' }} requires="recon.view" action={<RangePicker value={range} onChange={setRange} />}>
      <Stack gap={3}>
        <Banner tone="info" body={L({ en: 'Fees use a placeholder rate (2.5%) until your payment provider contract sets the real one. Days stay "open" until the payout arrives.', ar: 'تُحسب الرسوم بنسبة مؤقتة (2.5%) إلى أن يحدد عقد مزود الدفع النسبة الفعلية. تبقى الأيام "مفتوحة" حتى وصول الدفعة.' })} />
        {mismatches ? <Banner tone="warning" body={L({ en: `${mismatches} day(s) don't match the POS total. Open the payments for that day to find the difference.`, ar: `${mismatches} يوم/أيام لا تطابق إجمالي نظام نقاط البيع. افتح مدفوعات ذلك اليوم لمعرفة الفرق.` })} /> : null}
        <LoadState state={s} rows={6}>
          <DataTable<ReconDay>
            caption={L({ en: 'Reconciliation by day', ar: 'التسوية حسب اليوم' })}
            rows={s.data ?? []}
            rowKey={(r) => r.date}
            empty={L({ en: 'Nothing to reconcile in this period.', ar: 'لا يوجد ما يجب تسويته في هذه الفترة.' })}
            columns={[
              { key: 'date', label: L({ en: 'Business day', ar: 'يوم العمل' }), width: 110, render: (r) => <Text variant="label" weight="semibold">{fmtDate(r.date, locale)}</Text> },
              { key: 'n', label: L({ en: 'Payments', ar: 'العمليات' }), width: 90, end: true, render: (r) => <Text variant="label">{String(r.payments)}</Text> },
              { key: 'gross', label: L({ en: 'Sales', ar: 'المبيعات' }), width: 120, end: true, render: (r) => amt(r.grossMinor) },
              { key: 'pos', label: L({ en: 'POS total', ar: 'إجمالي نقاط البيع' }), width: 120, end: true, render: (r) => amt(r.posTotalMinor) },
              { key: 'tips', label: L({ en: 'Tips', ar: 'الإكراميات' }), width: 110, end: true, render: (r) => amt(r.tipsMinor) },
              { key: 'ref', label: L({ en: 'Refunds', ar: 'المستردات' }), width: 110, end: true, render: (r) => amt(r.refundsMinor ? -r.refundsMinor : 0) },
              { key: 'fees', label: L({ en: 'Fees', ar: 'الرسوم' }), width: 100, end: true, render: (r) => amt(-r.feesMinor) },
              { key: 'net', label: L({ en: 'Net', ar: 'الصافي' }), width: 120, end: true, render: (r) => <AmountText minor={r.netMinor} variant="label" weight="semibold" /> },
              { key: 'payout', label: L({ en: 'Payout', ar: 'الدفعة' }), width: 120, end: true, render: (r) => amt(r.payoutMinor) },
              { key: 'status', label: L({ en: 'Status', ar: 'الحالة' }), width: 130, render: (r) => r.status === 'matched' ? <Pill tone="success" label={L({ en: '✓ Matched', ar: '✓ مطابق' })} /> : r.status === 'mismatch' ? <Pill tone="danger" label={L({ en: '! Mismatch', ar: '! غير مطابق' })} /> : <Pill tone="neutral" label={L({ en: '◷ Open', ar: '◷ مفتوح' })} /> },
            ]}
          />
        </LoadState>
      </Stack>
    </DashShell>
  );
}
