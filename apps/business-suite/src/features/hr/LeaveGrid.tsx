import { useState } from 'react';
import { View } from 'react-native';
import { cellFor, monthDays, peopleAway, shiftMonth } from '@/core/leaveGrid';
import type { LeaveRequest } from '@/core/hr';
import { useI18n } from '@/i18n';
import { Button, Card, Row as HRow, Text, useTheme } from '@/ui';

/** A month grid of who is away (approved in solid, waiting in outline). Shown to everyone who may see the requests. */
export function LeaveGrid({ requests, name, typeName, weekend }: { requests: LeaveRequest[]; name: (id: string) => string; typeName: (id: string) => string; weekend?: number[] }) {
  const { L, locale } = useI18n(); const { c } = useTheme(); const [month, setMonth] = useState(new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 7));
  const days = monthDays(month, weekend); const people = peopleAway(requests, month); const label = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-AE' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
  const W = 28;
  return (
    <Card style={{ gap: 8 }}>
      <HRow gap={2} wrap align="center"><Text variant="h3" level={2} style={{ flex: 1 }}>{L({ en: 'Leave calendar', ar: 'تقويم الإجازات' })} · {label}</Text>
        <Button size="sm" variant="secondary" label={L({ en: 'Previous month', ar: 'الشهر السابق' })} onPress={() => setMonth(shiftMonth(month, -1))} /><Button size="sm" variant="secondary" label={L({ en: 'Next month', ar: 'الشهر التالي' })} onPress={() => setMonth(shiftMonth(month, 1))} /></HRow>
      {people.length === 0 ? <Text tone="text-muted">{L({ en: 'No one is away this month.', ar: 'لا أحد في إجازة هذا الشهر.' })}</Text> : (
        <View role="region" aria-label={L({ en: 'Leave calendar, scroll sideways', ar: 'تقويم الإجازات، مرّر جانبيًا' })} focusable style={{ overflow: 'scroll' as never }}>
          <View role="table" aria-label={label}>
            <View role="row" style={{ flexDirection: 'row' }}><View role="columnheader" style={{ width: 130 }}><Text variant="caption" tone="text-muted">{L({ en: 'Person', ar: 'الشخص' })}</Text></View>{days.map((d) => <View key={d.iso} role="columnheader" style={{ width: W, alignItems: 'center', backgroundColor: d.weekend ? c['surface-2'] : undefined }}><Text variant="caption" tone="text-muted">{d.day}</Text></View>)}</View>
            {people.map((id) => <View key={id} role="row" style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 2 }}><View role="rowheader" style={{ width: 130 }}><Text numberOfLines={1}>{name(id)}</Text></View>
              {days.map((d) => { const cell = cellFor(requests, id, d.iso); const t = cell.state ? `${name(id)}, ${d.iso}, ${typeName(cell.typeId ?? '')}, ${cell.state === 'approved' ? L({ en: 'approved', ar: 'معتمدة' }) : L({ en: 'waiting for approval', ar: 'بانتظار الموافقة' })}` : '';
                return <View key={d.iso} role="cell" aria-label={t || undefined} style={{ width: W, height: 22, borderWidth: cell.state ? 1.5 : 0, borderColor: c.accent, backgroundColor: cell.state === 'approved' ? c.accent : d.weekend ? c['surface-2'] : undefined, borderRadius: 4 }} />; })}</View>)}
          </View>
        </View>)}
      <HRow gap={3} wrap><HRow gap={1} align="center"><View style={{ width: 14, height: 14, borderRadius: 3, backgroundColor: c.accent }} /><Text variant="caption">{L({ en: 'Approved', ar: 'معتمدة' })}</Text></HRow><HRow gap={1} align="center"><View style={{ width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: c.accent }} /><Text variant="caption">{L({ en: 'Waiting for approval', ar: 'بانتظار الموافقة' })}</Text></HRow></HRow>
    </Card>
  );
}
