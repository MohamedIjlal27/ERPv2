import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { can, EMIRATES, normalizeReceiptTarget, type ReceiptChannel, isTrn, newIdempotencyKey, parseAmountToMinor, PayError, refundableMinor, vatIncluded, activeCurrency, type EInvoiceParty, type Emirate } from '@app/core';
import { dashboard, type PaymentRow, type Range, type PaymentDetail } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, ChoiceGrid, Divider, Pill, Row, Segmented, Stack, Text, TextField, space, useTheme } from '@app/ui';
import { DashShell, DataTable, LoadState, RangePicker, downloadText, fmtDateTime, useL, useLoad, useSession } from '@/features/dashboard/kit';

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
            {p.status !== 'failed' && p.status !== 'pending' ? <ReceiptCard p={p} /> : null}
            {can(session?.role, 'payments.refund') && p.status !== 'failed' ? <BusinessInvoiceCard paymentId={p.id} refundedMinor={p.refundedMinor} /> : null}
          </View>
        ) : null}
      </LoadState>
    </DashShell>
  );
}

/** UAE e-invoice for a business customer (B2B is in the mandate; guest receipts are not, for now). */
function BusinessInvoiceCard({ paymentId, refundedMinor }: { paymentId: string; refundedMinor: number }) {
  const L = useL();
  const list = useLoad(() => dashboard.businessInvoices(), []);
  const existing = list.data?.find((x) => x.paymentId === paymentId && x.status !== 'rejected') ?? null;
  const notes = useLoad(() => dashboard.creditNotes(), []);
  const mine = (notes.data ?? []).filter((n) => n.invoiceNumber === existing?.number);
  const creditable = Math.max(0, refundedMinor - mine.reduce((x, n) => x + n.totalMinor, 0));
  const [open, setOpen] = useState(false);
  const [buyer, setBuyer] = useState<EInvoiceParty>({ legalName: '', trn: '', street: '', city: '', emirate: 'DXB' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const trnOk = isTrn(buyer.trn);
  const issue = async () => {
    setBusy(true); setErr(null);
    try { await dashboard.issueBusinessInvoice(paymentId, buyer); setOpen(false); list.reload(); }
    catch (e) { setErr(e instanceof PayError && e.code === 'INVALID_INPUT' ? L({ en: 'Check the company name, 15-digit TRN and address.', ar: 'تحقق من اسم الشركة ورقم التسجيل الضريبي (15 رقمًا) والعنوان.' }) : `${L({ en: 'Could not issue', ar: 'تعذّر الإصدار' })}${e instanceof PayError ? ` (${e.code})` : ''}`); }
    finally { setBusy(false); }
  };
  return (
    <Card>
      <Stack gap={3}>
        <Text variant="h3">{L({ en: 'Business invoice (UAE e-invoice)', ar: 'فاتورة لشركة (فاتورة إلكترونية)' })}</Text>
        {existing ? (
          <Stack gap={2}>
            <Row gap={2} style={{ flexWrap: 'wrap' }}>
              <Text variant="label" weight="semibold">{existing.number}</Text>
              <Pill tone={existing.status === 'accepted' ? 'success' : existing.status === 'submitted' ? 'info' : 'danger'} label={existing.status} />
            </Row>
            <Text variant="caption" tone="text-muted">{`${existing.buyer.legalName} · TRN ${existing.buyer.trn} · ${existing.aspMessage ?? ''}`}</Text>
            <View style={{ alignSelf: 'flex-start' }}>
              <Button size="sm" variant="secondary" label={L({ en: 'Download XML (PINT AE)', ar: 'تنزيل XML (PINT AE)' })} onPress={() => downloadText(`${existing.number}.xml`, existing.xml)} />
            </View>
            {mine.map((n) => (
              <Row key={n.number} gap={2} style={{ flexWrap: 'wrap' }}>
                <Text variant="caption" tone="text-muted">{`${n.number} · ${L({ en: 'credit note', ar: 'إشعار دائن' })} · ${n.reason}`}</Text>
                <Button size="sm" variant="ghost" label={L({ en: 'Download', ar: 'تنزيل' })} accessibilityLabel={`${L({ en: 'Download', ar: 'تنزيل' })} ${n.number}`} onPress={() => downloadText(`${n.number}.xml`, n.xml)} />
              </Row>
            ))}
            <CreditNoteForm invoiceNumber={existing.number} creditableMinor={creditable} onDone={notes.reload} />
          </Stack>
        ) : !open ? (
          <Stack gap={2}>
            <Text variant="caption" tone="text-muted">{L({ en: 'For a company that needs a tax invoice with its TRN (catering, events, corporate dinners). Sent through your Accredited Service Provider. Guest receipts are not in the mandate for now.', ar: 'لشركة تحتاج فاتورة ضريبية برقم تسجيلها (تموين، فعاليات، عشاء عمل). تُرسل عبر مزوّد الخدمة المعتمد. إيصالات الضيوف ليست ضمن الإلزام حاليًا.' })}</Text>
            <View style={{ alignSelf: 'flex-start' }}><Button size="sm" variant="secondary" label={L({ en: 'Issue a business invoice', ar: 'إصدار فاتورة لشركة' })} onPress={() => setOpen(true)} /></View>
          </Stack>
        ) : (
          <Stack gap={3}>
            <TextField label={L({ en: 'Company legal name', ar: 'الاسم القانوني للشركة' })} value={buyer.legalName} onChangeText={(legalName) => setBuyer({ ...buyer, legalName })} />
            <TextField ltr inputMode="tel" label={L({ en: 'Company TRN (15 digits)', ar: 'رقم التسجيل الضريبي (15 رقمًا)' })} value={buyer.trn} onChangeText={(trn) => setBuyer({ ...buyer, trn: trn.replace(/\D/g, '').slice(0, 15) })} error={buyer.trn && !trnOk ? L({ en: 'A TRN has 15 digits.', ar: 'رقم التسجيل 15 رقمًا.' }) : null} />
            <TextField label={L({ en: 'Street and building', ar: 'الشارع والمبنى' })} value={buyer.street} onChangeText={(street) => setBuyer({ ...buyer, street })} />
            <TextField label={L({ en: 'City', ar: 'المدينة' })} value={buyer.city} onChangeText={(city) => setBuyer({ ...buyer, city })} />
            <ChoiceGrid label={L({ en: 'Emirate', ar: 'الإمارة' })} columns={4} value={buyer.emirate} onChange={(emirate) => setBuyer({ ...buyer, emirate })}
              options={(Object.keys(EMIRATES) as Emirate[]).map((k) => ({ value: k, label: k, sublabel: EMIRATES[k] }))} />
            {err ? <Banner tone="danger" body={err} /> : null}
            <Row gap={2}>
              <Button label={L({ en: 'Issue and send', ar: 'إصدار وإرسال' })} loading={busy} disabled={!trnOk || buyer.legalName.trim().length < 2 || buyer.street.trim().length < 2 || buyer.city.trim().length < 2} onPress={() => void issue()} />
              <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setOpen(false)} />
            </Row>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

/** Send the guest their receipt again, or print it / save it as a PDF from the browser's print dialog. */
function ReceiptCard({ p }: { p: PaymentDetail }) {
  const L = useL();
  const { locale, money } = useI18n();
  const list = useLoad(() => dashboard.receiptDeliveries(p.id), [p.id]);
  const [channel, setChannel] = useState<ReceiptChannel>('email');
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ok = normalizeReceiptTarget(channel, to) !== null;
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await dashboard.sendPaymentReceipt(p.id, channel, to);
      setMsg({ tone: 'success', text: L({ en: `Receipt queued for ${r.to}.`, ar: `تم وضع الإيصال في قائمة الإرسال إلى ${r.to}.` }) });
      setTo(''); list.reload();
    } catch { setMsg({ tone: 'danger', text: L({ en: 'That address does not look right.', ar: 'هذا العنوان غير صحيح.' }) }); }
    finally { setBusy(false); }
  };
  const printIt = () => {
    if (typeof window === 'undefined') return;
    const w = window.open('', '_blank', 'width=420,height=640');
    if (!w) return;
    const row = (k: string, v: string) => `<tr><td>${k}</td><td style="text-align:end">${v}</td></tr>`;
    w.document.write(`<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${p.receiptNo ?? 'Receipt'}</title><style>body{font:14px system-ui,sans-serif;margin:24px;max-width:320px}table{width:100%;border-collapse:collapse}td{padding:4px 0}hr{border:0;border-top:1px dashed #999;margin:10px 0}h1{font-size:16px;margin:0 0 4px}small{color:#555}</style></head><body><h1>${esc(p.receiptNo ?? p.id)}</h1><small>${esc(fmtDateTime(p.at, locale))}</small><hr><table>${row(L({ en: 'Share of bill', ar: 'الحصة من الفاتورة' }), esc(money(p.shareMinor)))}${p.tipMinor ? row(L({ en: 'Tip', ar: 'الإكرامية' }), esc(money(p.tipMinor))) : ''}<tr><td colspan="2"><hr></td></tr>${row(`<b>${L({ en: 'Total', ar: 'الإجمالي' })}</b>`, `<b>${esc(money(p.amountMinor))}</b>`)}${p.refundedMinor ? row(L({ en: 'Refunded', ar: 'مسترد' }), esc(`-${money(p.refundedMinor)}`)) : ''}</table><hr><small>${esc(METHOD[p.method ?? ''] ?? '')}${p.cardLast4 ? ` ••${esc(p.cardLast4)}` : ''}</small><script>window.onload=function(){window.print()}</script></body></html>`);
    w.document.close();
  };
  return (
    <Card style={{ flexGrow: 1, flexBasis: 320 }}>
      <Stack gap={3}>
        <Text variant="h3">{L({ en: 'Receipt', ar: 'الإيصال' })}</Text>
        {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
        <Segmented<ReceiptChannel> label={L({ en: 'Send by', ar: 'إرسال عبر' })} value={channel} onChange={(c) => { setChannel(c); setTo(''); setMsg(null); }} columns={2}
          options={[{ value: 'email', label: L({ en: 'Email', ar: 'البريد' }) }, { value: 'sms', label: L({ en: 'SMS', ar: 'رسالة نصية' }) }]} />
        <TextField ltr inputMode={channel === 'email' ? 'email' : 'tel'} label={channel === 'email' ? L({ en: 'Guest email', ar: 'بريد الضيف' }) : L({ en: 'Guest mobile', ar: 'جوال الضيف' })} value={to} onChangeText={setTo} error={to && !ok ? '!' : null} />
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          <Button label={L({ en: 'Send receipt', ar: 'إرسال الإيصال' })} disabled={!ok} loading={busy} onPress={() => void send()} />
          <Button variant="secondary" label={L({ en: 'Print or save as PDF', ar: 'طباعة أو حفظ PDF' })} onPress={printIt} />
        </Row>
        {(list.data ?? []).length ? (
          <Stack gap={1}>
            <Divider />
            {(list.data ?? []).map((d) => <Text key={d.id} variant="caption" tone="text-muted">{`${fmtDateTime(d.at, locale)} · ${d.channel === 'email' ? 'Email' : 'SMS'} → ${d.to} · ${d.by} · ${d.status === 'queued' ? L({ en: 'queued (no email/SMS provider connected yet)', ar: 'في قائمة الإرسال (لا يوجد مزوّد بريد/رسائل متصل بعد)' }) : L({ en: 'sent', ar: 'أُرسل' })}`}</Text>)}
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}

const esc = (x: string) => x.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** A refund on a business invoice needs a matching credit note (type 381), never for more than was refunded. */
function CreditNoteForm({ invoiceNumber, creditableMinor, onDone }: { invoiceNumber: string; creditableMinor: number; onDone: () => void }) {
  const L = useL();
  const { money } = useI18n();
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (creditableMinor <= 0) return <Text variant="caption" tone="text-muted">{L({ en: 'Refund the payment first, then issue a credit note for the refunded amount.', ar: 'استرد المبلغ أولًا ثم أصدر إشعارًا دائنًا بالمبلغ المسترد.' })}</Text>;
  const issue = async () => {
    setBusy(true); setMsg(null);
    try { await dashboard.issueCreditNote(invoiceNumber, creditableMinor, reason); setReason(''); onDone(); }
    catch { setMsg(L({ en: 'Could not issue the credit note. Check the reason.', ar: 'تعذّر إصدار الإشعار الدائن. تحقق من السبب.' })); }
    finally { setBusy(false); }
  };
  return (
    <Stack gap={2}>
      <Divider />
      <Text variant="label" weight="semibold">{L({ en: `Credit note for the refund (${money(creditableMinor)})`, ar: `إشعار دائن للمبلغ المسترد (${money(creditableMinor)})` })}</Text>
      {msg ? <Banner tone="danger" body={msg} /> : null}
      <TextField label={L({ en: 'Reason on the credit note', ar: 'السبب في الإشعار الدائن' })} value={reason} onChangeText={setReason} />
      <View style={{ alignSelf: 'flex-start' }}><Button size="sm" variant="secondary" label={L({ en: 'Issue credit note', ar: 'إصدار إشعار دائن' })} disabled={reason.trim().length < 3} loading={busy} onPress={() => void issue()} /></View>
    </Stack>
  );
}
