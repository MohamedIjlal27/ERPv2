import { dashboard, type AuditRow } from '@app/api';
import { useI18n } from '@app/i18n';
import { Text } from '@app/ui';
import { DashShell, DataTable, LoadState, fmtDateTime, useL, useLoad } from '@/features/dashboard/kit';

/** S68 audit log (append-only): refunds, roles, menu, links, tables, settings. */
export default function Audit() {
  const L = useL();
  const { locale } = useI18n();
  const s = useLoad(() => dashboard.audit(), []);
  return (
    <DashShell title={{ en: 'Audit log', ar: 'سجل التدقيق' }} requires="audit.view">
      <Text variant="body" tone="text-muted">{L({ en: 'Every sensitive change is recorded here and cannot be edited or deleted.', ar: 'يُسجَّل هنا كل تغيير حساس ولا يمكن تعديله أو حذفه.' })}</Text>
      <LoadState state={s} rows={8}>
        <DataTable<AuditRow>
          caption={L({ en: 'Audit log', ar: 'سجل التدقيق' })}
          rows={s.data ?? []}
          rowKey={(r) => r.id}
          empty={L({ en: 'Nothing recorded yet.', ar: 'لا توجد سجلات بعد.' })}
          columns={[
            { key: 'at', label: L({ en: 'When', ar: 'الوقت' }), width: 170, render: (r) => <Text variant="label" weight="regular">{fmtDateTime(r.at, locale)}</Text> },
            { key: 'actor', label: L({ en: 'Who', ar: 'من' }), width: 110, render: (r) => <Text variant="label" weight="semibold">{r.actor}</Text> },
            { key: 'action', label: L({ en: 'Action', ar: 'الإجراء' }), width: 170, render: (r) => <Text variant="label" weight="regular">{r.action}</Text> },
            { key: 'detail', label: L({ en: 'Details', ar: 'التفاصيل' }), width: 360, render: (r) => <Text variant="label" weight="regular">{r.detail}</Text> },
          ]}
        />
      </LoadState>
    </DashShell>
  );
}
