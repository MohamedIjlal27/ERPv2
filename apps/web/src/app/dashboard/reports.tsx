import { useState } from 'react';
import { FileDown } from 'lucide-react-native';
import { dashboard, type Range } from '@app/api';
import { Banner, Button, Card, Row, Stack, Text, useTheme } from '@app/ui';
import { DashShell, RangePicker, downloadText, useL } from '@/features/dashboard/kit';

/** S67 CSV exports (UTF-8 with BOM so Excel shows Arabic correctly). */
export default function Reports() {
  const L = useL();
  const { c } = useTheme();
  const [range, setRange] = useState<Range>('30d');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const run = async (kind: 'payments' | 'tips' | 'recon') => {
    setBusy(kind);
    setErr(false);
    try {
      const text = await dashboard.exportCsv(kind, range);
      downloadText(`${kind}-${range}-${new Date().toISOString().slice(0, 10)}.csv`, text);
    } catch {
      setErr(true);
    } finally {
      setBusy(null);
    }
  };
  const item = (kind: 'payments' | 'tips' | 'recon', title: { en: string; ar: string }, body: { en: string; ar: string }) => (
    <Card key={kind}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <Stack gap={1} style={{ flex: 1, minWidth: 220 }}>
          <Text variant="h3">{L(title)}</Text>
          <Text variant="label" weight="regular" tone="text-muted">{L(body)}</Text>
        </Stack>
        <Button variant="secondary" testID={`export-${kind}`} loading={busy === kind} icon={<FileDown size={18} color={c.text} />} label={L({ en: 'Download CSV', ar: 'تنزيل CSV' })} onPress={() => void run(kind)} />
      </Row>
    </Card>
  );
  return (
    <DashShell title={{ en: 'Reports', ar: 'التقارير' }} requires="reports.export" action={<RangePicker value={range} onChange={setRange} />}>
      <Stack gap={3}>
        {err ? <Banner tone="danger" body={L({ en: "The export didn't work. Try again.", ar: 'تعذّر التصدير. حاول مرة أخرى.' })} /> : null}
        {item('payments', { en: 'Payments and VAT', ar: 'المدفوعات وضريبة القيمة المضافة' }, { en: 'Every payment with receipt number, VAT included, tip, refunds and staff.', ar: 'كل عملية دفع مع رقم الإيصال والضريبة والإكرامية والمستردات والموظف.' })}
        {item('tips', { en: 'Tips by staff', ar: 'الإكراميات حسب الموظف' }, { en: 'For payroll or tip pooling.', ar: 'لأغراض الرواتب أو توزيع الإكراميات.' })}
        {item('recon', { en: 'Reconciliation', ar: 'التسوية' }, { en: 'Daily sales, POS total, fees, net and payout.', ar: 'المبيعات اليومية وإجمالي نقاط البيع والرسوم والصافي والدفعة.' })}
      </Stack>
    </DashShell>
  );
}
