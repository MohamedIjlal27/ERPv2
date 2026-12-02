import { useState } from 'react';
import { useRouter } from 'expo-router';
import { can } from '@app/core';
import { dashboard, type CaseRow } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Stack, Text, TextField } from '@app/ui';
import { DashShell, LoadState, fmtDateTime, useL, useLoad, useSession } from '@/features/dashboard/kit';

const REASON: Record<CaseRow['reason'], { en: string; ar: string }> = {
  charged_wrong: { en: 'Wrong amount', ar: 'مبلغ غير صحيح' }, charged_twice: { en: 'Charged twice', ar: 'تم الخصم مرتين' },
  discount_missing: { en: 'Discount missing', ar: 'الخصم غير مطبّق' }, other: { en: 'Something else', ar: 'شيء آخر' },
};

/** Guest-reported payment problems (entrepreneur fix F6). */
export default function Cases() {
  const L = useL();
  const { locale } = useI18n();
  const router = useRouter();
  const { session } = useSession();
  const s = useLoad(() => dashboard.cases(), []);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const canResolve = can(session?.role, 'payments.refund');
  const open = (s.data ?? []).filter((c) => c.status === 'open').length;

  return (
    <DashShell title={{ en: 'Guest cases', ar: 'بلاغات الضيوف' }} requires="payments.view">
      <Text variant="body" tone="text-muted">{L({ en: 'Problems guests reported from their receipt. Each has a reference the guest can quote.', ar: 'مشاكل أبلغ عنها الضيوف من الإيصال. لكل بلاغ رقم مرجعي يمكن للضيف ذكره.' })}</Text>
      {open ? <Banner tone="warning" body={L({ en: `${open} open case(s).`, ar: `${open} بلاغ مفتوح.` })} /> : null}
      <LoadState state={s}>
        <Stack gap={3}>
          {(s.data ?? []).length === 0 ? <Card><Text variant="body" tone="text-muted">{L({ en: 'No cases. When a guest reports a problem it appears here and managers get an alert.', ar: 'لا توجد بلاغات. عند إبلاغ أي ضيف عن مشكلة تظهر هنا ويتلقى المديرون تنبيهًا.' })}</Text></Card> : null}
          {(s.data ?? []).map((c) => (
            <Card key={c.ref}>
              <Stack gap={2}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="h3">{c.ref}</Text>
                  <Pill tone={c.status === 'open' ? 'warning' : 'success'} label={c.status === 'open' ? L({ en: 'Open', ar: 'مفتوح' }) : L({ en: 'Resolved', ar: 'تم الحل' })} />
                </Row>
                <Text variant="caption" tone="text-muted">{`${fmtDateTime(c.at, locale)} · ${c.receiptNo ?? ''} · ${c.tableLabel ? `${L({ en: 'Table', ar: 'طاولة' })} ${c.tableLabel}` : ''}`}</Text>
                <Row gap={2}><Pill tone="info" label={L(REASON[c.reason])} /><AmountText minor={c.amountMinor} variant="label" /></Row>
                {c.text ? <Text variant="body">{`“${c.text}”`}</Text> : null}
                {c.resolution ? <Text variant="label" tone="success">{c.resolution}</Text> : null}
                <Row gap={2} style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <Button size="sm" variant="secondary" label={L({ en: 'Open payment', ar: 'فتح الدفعة' })} onPress={() => router.push(`/dashboard/payments?id=${c.attemptId}`)} />
                  {c.status === 'open' && canResolve ? (
                    <>
                      <TextField label={L({ en: 'What did you do?', ar: 'ماذا فعلت؟' })} value={notes[c.ref] ?? ''} onChangeText={(v) => setNotes({ ...notes, [c.ref]: v })} />
                      <Button size="sm" label={L({ en: 'Mark resolved', ar: 'تم الحل' })} onPress={() => void dashboard.resolveCase(c.ref, notes[c.ref] ?? '')} />
                    </>
                  ) : null}
                </Row>
              </Stack>
            </Card>
          ))}
        </Stack>
      </LoadState>
    </DashShell>
  );
}
