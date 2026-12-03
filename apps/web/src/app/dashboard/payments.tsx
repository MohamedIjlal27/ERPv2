import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { can, newIdempotencyKey, parseAmountToMinor, PayError, refundableMinor, vatIncluded, activeCurrency } from '@app/core';
import { dashboard, type PaymentRow, type Range } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Divider, Pill, Row, Segmented, Stack, Text, TextField, space, useTheme } from '@app/ui';
import { DashShell, DataTable, LoadState, RangePicker, fmtDateTime, useL, useLoad, useSession } from '@/features/dashboard/kit';

const METHOD: Record<string, string> = { apple_pay: 'Apple Pay', google_pay: 'Google Pay', card: 'Card', cash: 'Cash' };

export function StatusPill({ status }: { status: PaymentRow['status'] }) {
  const L = useL();
  const map: Record<string, [{ en: string; ar: string }, 'success' | 'warning' | 'danger' | 'info' | 'neutral']> = {
    captured: [{ en: '✓ Paid', ar: '✓ مدفوع' }, 'success'],
    refunded: [{ en: '↺ Refunded', ar: '↺ مسترد' }, 'info'],
    part_refunded: [{ en: '↺ Part refunded', ar: '↺ مسترد جزئيًا' }, 'info'],
    failed: [{ en: '✕ Failed', ar: '✕ فشل' }, 'danger'],
    pending: [{ en: '◷ Pending', ar: '◷ قيد المعالجة' }, 'warning'],
    unknown: [{ en: '◷ Checking', ar: '◷ قيد التحقق' }, 'warning'],
  };
  const [label, tone] = map[status] ?? [{ en: status, ar: status }, 'neutral'];
  return <Pill tone={tone} label={L(label)} />;
}

/** S56 payments list + S57 transaction detail (?id=) with refunds */
export default function Payments() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return id ? <Detail id={String(id)} /> : <List />;
}

function List() {
  const L = useL();
  const { locale } = useI18n();
  const router = useRouter();
  const [range, setRange] = useState<Range>('7d');
  const [status, setStatus] = useState<'all' | 'captured' | 'refunded' | 'failed'>('all');
  const [q, setQ] = useState('');
  const s = useLoad(() => dashboard.listPayments({ range, status: status === 'all' ? undefined : status, q: q.trim() || undefined }), [range, status, q]);

  return (
    <DashShell title={{ en: 'Payments', ar: 'المدفوعات' }} requires="payments.view" action={<RangePicker value={range} onChange={setRange} />}>
      <Row gap={3} style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <View style={{ flexGrow: 1, minWidth: 240 }}>
          <TextField label={L({ en: 'Search receipt, table, staff or card ending', ar: 'ابحث برقم الإيصال أو الطاولة أو الموظف أو آخر أرقام البطاقة' })} value={q} onChangeText={setQ} />
        </View>
        <View style={{ minWidth: 320 }}>
          <Segmented label={L({ en: 'Status', ar: 'الحالة' })} value={status} onChange={setStatus}
            options={[{ value: 'all', label: L({ en: 'All', ar: 'الكل' }) }, { value: 'captured', label: L({ en: 'Paid', ar: 'مدفوع' }) }, { value: 'refunded', label: L({ en: 'Refunded', ar: 'مسترد' }) }, { value: 'failed', label: L({ en: 'Failed', ar: 'فشل' }) }]} />
        </View>
      </Row>
      <LoadState state={s} rows={8}>
        <DataTable<PaymentRow>
          caption={L({ en: 'Payments', ar: 'المدفوعات' })}
          rows={s.data ?? []}
          rowKey={(r) => r.id}
          onRowPress={(r) => router.push(`/dashboard/payments?id=${r.id}`)}
          empty={L({ en: 'No payments match these filters.', ar: 'لا توجد مدفوعات تطابق هذه الفلاتر.' })}
          columns={[
            { key: 'at', label: L({ en: 'Date', ar: 'التاريخ' }), width: 170, render: (r) => <Text variant="label" weight="regular">{fmtDateTime(r.at, locale)}</Text> },
            { key: 'where', label: L({ en: 'Table / link', ar: 'الطاولة / الرابط' }), width: 120, render: (r) => <Text variant="label" weight="regular">{r.tableLabel ? `${L({ en: 'Table', ar: 'طاولة' })} ${r.tableLabel}` : r.linkCode ?? '–'}</Text> },
            { key: 'staff', label: L({ en: 'Staff', ar: 'الموظف' }), width: 100, render: (r) => <Text variant="label" weight="regular">{r.staffName ?? '–'}</Text> },
            { key: 'method', label: L({ en: 'Method', ar: 'الطريقة' }), width: 140, render: (r) => <Text variant="label" weight="regular">{`${METHOD[r.method ?? ''] ?? '–'}${r.cardLast4 ? ` ••${r.cardLast4}` : ''}`}</Text> },
            { key: 'status', label: L({ en: 'Status', ar: 'الحالة' }), width: 150, render: (r) => <StatusPill status={r.status} /> },
            { key: 'tip', label: L({ en: 'Tip', ar: 'الإكرامية' }), width: 110, end: true, render: (r) => <AmountText minor={r.tipMinor} currency={r.currency} variant="label" weight="regular" /> },
            { key: 'total', label: L({ en: 'Total', ar: 'الإجمالي' }), width: 130, end: true, render: (r) => <AmountText minor={r.amountMinor} currency={r.currency} variant="label" weight="semibold" /> },
          ]}
        />
      </LoadState>
    </DashShell>
  );
}

function Detail({ id }: { id: string }) {
  const L = useL();
  const { money, locale } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const s = useLoad(() => dashboard.getPayment(id), [id]);
  const [amountText, setAmountText] = useState('');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [idem, setIdem] = useState(newIdempotencyKey);

  const p = s.data;
  const refundable = p ? refundableMinor(p.amountMinor, p.refundedMinor) : 0;
  const amount = amountText ? parseAmountToMinor(amountText) : refundable;
  const amountErr = amountText && amount === null ? L({ en: 'Enter an amount like 45 or 45.50.', ar: 'أدخل مبلغًا مثل 45 أو 45.50.' })
    : amount !== null && amount > refundable ? L({ en: `At most ${money(refundable)} can be refunded.`, ar: `يمكن استرداد ${money(refundable)} كحد أقصى.` })
    : amount === 0 ? L({ en: 'Nothing left to refund.', ar: 'لا يوجد مبلغ متبقٍ للاسترداد.' }) : null;

  const doRefund = async () => {
    if (!p || amount === null || amountErr) return;
    setBusy(true);
    setMsg(null);
    try {
      await dashboard.refund(p.id, amount, reason, idem);
      setMsg({ tone: 'success', text: L({ en: `Refunded ${money(amount)}.`, ar: `تم استرداد ${money(amount)}.` }) });
      setAmountText('');
      setReason('');
      setConfirm(false);
      setIdem(newIdempotencyKey());
      s.reload();
    } catch (e) {
      const code = e instanceof PayError ? e.code : 'UNKNOWN';
      setMsg({ tone: 'danger', text: code === 'FORBIDDEN' ? L({ en: 'Your role cannot issue refunds.', ar: 'لا يسمح دورك بإجراء عمليات الاسترداد.' }) : `${L({ en: 'Refund failed', ar: 'فشل الاسترداد' })} (${code})` });
    } finally {
      setBusy(false);
    }
  };

  const line = (label: string, minor: number, strong = false) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'body' : 'label'} weight={strong ? 'semibold' : 'regular'} tone={strong ? 'text' : 'text-muted'}>{label}</Text>
      <AmountText minor={minor} variant={strong ? 'body' : 'label'} weight={strong ? 'semibold' : 'regular'} />
    </Row>
  );

  return (
    <DashShell title={{ en: 'Payment', ar: 'عملية الدفع' }} requires="payments.view"
      action={<Button variant="ghost" label={L({ en: 'All payments', ar: 'كل المدفوعات' })} icon={<ArrowLeft size={18} color={c.accent} />} onPress={() => router.replace('/dashboard/payments')} />}>
      <LoadState state={s}>
        {p ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
            <Card style={{ flexGrow: 1, flexBasis: 320 }}>
              <Stack gap={2}>
                <Row style={{ justifyContent: 'space-between' }}><Text variant="h3">{p.receiptNo ?? p.id}</Text><StatusPill status={p.status} /></Row>
                <Text variant="caption" tone="text-muted">{`${fmtDateTime(p.at, locale)} · ${p.tableLabel ? `${L({ en: 'Table', ar: 'طاولة' })} ${p.tableLabel}` : p.linkCode ?? ''} · ${p.staffName ?? ''}`}</Text>
                <Divider />
                {line(L({ en: 'Share of bill', ar: 'الحصة من الفاتورة' }), p.shareMinor)}
                {line(L({ en: 'Includes VAT 5%', ar: 'شامل ضريبة القيمة المضافة 5%' }), vatIncluded(p.shareMinor, 500))}
                {line(L({ en: 'Tip', ar: 'الإكرامية' }), p.tipMinor)}
                <Divider />
                {line(L({ en: 'Total charged', ar: 'إجمالي المبلغ المدفوع' }), p.amountMinor, true)}
                {p.refundedMinor ? line(L({ en: 'Refunded', ar: 'تم استرداده' }), -p.refundedMinor) : null}
                <Text variant="caption" tone="text-muted">{`${METHOD[p.method ?? ''] ?? ''}${p.cardLast4 ? ` ••${p.cardLast4}` : ''} · ${L({ en: 'split', ar: 'التقسيم' })}: ${p.splitMode}`}</Text>
                {p.rating !== null ? <Text variant="label">{`${'★'.repeat(p.rating)}${'☆'.repeat(5 - p.rating)}${p.comment ? ` · “${p.comment}”` : ''}`}</Text> : null}
                {p.refunds.length ? (
                  <Stack gap={1}>
                    <Divider />
                    <Text variant="label" weight="semibold">{L({ en: 'Refunds', ar: 'المبالغ المستردة' })}</Text>
                    {p.refunds.map((r) => (
                      <Text key={r.id} variant="caption" tone="text-muted">{`${fmtDateTime(r.at, locale)} · ${money(r.amountMinor)} · ${r.reason} · ${r.byName}`}</Text>
                    ))}
                  </Stack>
                ) : null}
              </Stack>
            </Card>
            <Card style={{ flexGrow: 1, flexBasis: 320 }}>
              {can(session?.role, 'payments.refund') ? (
                p.status === 'captured' || p.status === 'part_refunded' ? (
                  <Stack gap={3}>
                    <Text variant="h3">{L({ en: 'Refund', ar: 'استرداد' })}</Text>
                    {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
                    <TextField ltr inputMode="decimal" label={`${L({ en: 'Amount', ar: 'المبلغ' })} (${activeCurrency()})`} value={amountText} onChangeText={(v) => { setAmountText(v); setConfirm(false); }}
                      hint={L({ en: `Leave empty to refund everything left (${money(refundable)}).`, ar: `اتركه فارغًا لاسترداد كامل المتبقي (${money(refundable)}).` })} error={amountErr} />
                    <TextField label={L({ en: 'Reason (shown in the audit log)', ar: 'السبب (يظهر في سجل التدقيق)' })} value={reason} onChangeText={setReason} />
                    {!confirm ? (
                      <Button variant="danger" label={L({ en: 'Review refund', ar: 'مراجعة الاسترداد' })} disabled={!!amountErr || amount === null || !reason.trim()} onPress={() => setConfirm(true)} />
                    ) : (
                      <Stack gap={2}>
                        <Banner tone="warning" body={L({ en: `Refund ${money(amount ?? 0)} to the guest's ${METHOD[p.method ?? ''] ?? 'card'}? This can't be undone.`, ar: `استرداد ${money(amount ?? 0)} إلى ${METHOD[p.method ?? ''] ?? 'بطاقة'} الضيف؟ لا يمكن التراجع عن ذلك.` })} />
                        <Row gap={2}>
                          <Button testID="confirm-refund" variant="danger" loading={busy} label={L({ en: `Refund ${money(amount ?? 0)}`, ar: `استرداد ${money(amount ?? 0)}` })} onPress={() => void doRefund()} />
                          <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setConfirm(false)} />
                        </Row>
                      </Stack>
                    )}
                  </Stack>
                ) : (
                  <Text variant="body" tone="text-muted">{L({ en: 'This payment has nothing left to refund.', ar: 'لا يوجد مبلغ متبقٍ للاسترداد في هذه العملية.' })}</Text>
                )
              ) : (
                <Text variant="body" tone="text-muted">{L({ en: 'Only owners and managers can issue refunds.', ar: 'يمكن للمالك والمدير فقط إجراء عمليات الاسترداد.' })}</Text>
              )}
            </Card>
          </View>
        ) : null}
      </LoadState>
    </DashShell>
  );
}
