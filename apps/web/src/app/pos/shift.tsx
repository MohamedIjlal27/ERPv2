import { useState } from 'react';
import { View } from 'react-native';
import { denominations, minorPerMajor, countTotal, parseAmountToMinor, PayError, activeCurrency } from '@app/core';
import { pos, type PosShift } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Row, Segmented, Stack, Text, TextField, space } from '@app/ui';
import { PosShell, errText, useApproval, useL, usePosLoad } from '@/features/pos/kit';
import { kickDrawer } from '@/features/pos/printing';

/** Shift & cash drawer: open with a float, paid in/out, no-sale, blind count to close, shift report. */
export default function Shift() {
  const L = useL();
  const { money } = useI18n();
  const s = usePosLoad(() => pos.currentShift(), []);
  const { guarded, prompt } = useApproval();
  const [float, setFloat] = useState('500');
  const [moveKind, setMoveKind] = useState<'paid_in' | 'paid_out'>('paid_out');
  const [moveAmt, setMoveAmt] = useState('');
  const [moveWhy, setMoveWhy] = useState('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [closed, setClosed] = useState<PosShift | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const fail = (e: unknown) => setMsg({ tone: 'danger', text: errText(L, e instanceof PayError ? e.code : 'UNKNOWN') ?? '' });
  const counted = countTotal(Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number(v) || 0])));
  const sh = s.data;

  const report = (x: PosShift) => (
    <Card>
      <Stack gap={2}>
        <Text variant="h3">{x.closedAt ? L({ en: 'Shift report (Z)', ar: 'تقرير الوردية (Z)' }) : L({ en: 'So far this shift (X)', ar: 'حتى الآن في هذه الوردية (X)' })}</Text>
        {([
          [L({ en: 'Payments', ar: 'المدفوعات' }), null, String(x.sales.count)],
          [L({ en: 'Cash', ar: 'نقدًا' }), x.sales.cashMinor],
          [L({ en: 'Card (POS and terminal)', ar: 'بطاقة (نقطة البيع والجهاز)' }), x.sales.cardMinor],
          [L({ en: 'Guest QR', ar: 'QR الضيف' }), x.sales.qrMinor],
          [L({ en: 'Tips', ar: 'الإكراميات' }), x.sales.tipsMinor],
          [L({ en: 'Discounts given', ar: 'الخصومات' }), x.sales.discountsMinor],
          [L({ en: 'Voids', ar: 'الإلغاءات' }), null, String(x.sales.voids)],
          [L({ en: 'Cash expected in drawer', ar: 'النقد المتوقع في الدرج' }), x.expectedCashMinor],
        ] as [string, number | null, string?][]).map(([k, v, txt]) => (
          <Row key={k} style={{ justifyContent: 'space-between' }}><Text variant="body">{k}</Text>{v === null ? <Text variant="body" weight="semibold">{txt}</Text> : <AmountText minor={v} variant="body" weight="semibold" />}</Row>
        ))}
        {x.countedMinor !== null ? (
          <>
            <Row style={{ justifyContent: 'space-between' }}><Text variant="body">{L({ en: 'Counted', ar: 'المعدود' })}</Text><AmountText minor={x.countedMinor} variant="body" weight="semibold" /></Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="h3">{(x.varianceMinor ?? 0) === 0 ? L({ en: 'Drawer balances', ar: 'الدرج متوازن' }) : (x.varianceMinor ?? 0) > 0 ? L({ en: 'Over', ar: 'زيادة' }) : L({ en: 'Short', ar: 'عجز' })}</Text>
              <AmountText minor={Math.abs(x.varianceMinor ?? 0)} variant="h3" tone={(x.varianceMinor ?? 0) === 0 ? 'success' : 'danger'} />
            </Row>
          </>
        ) : null}
        <Text variant="label" weight="semibold">{L({ en: 'Drawer log', ar: 'سجل الدرج' })}</Text>
        {x.moves.slice().reverse().slice(0, 12).map((m, i) => (
          <Row key={i} style={{ justifyContent: 'space-between' }}>
            <Text variant="caption" style={{ flex: 1 }}>{`${new Date(m.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' })} · ${m.kind.replace('_', ' ')} · ${m.by}${m.reason ? ` · ${m.reason}` : ''}`}</Text>
            {m.kind !== 'no_sale' ? <AmountText minor={m.kind === 'paid_out' || m.kind === 'refund' ? -m.amountMinor : m.amountMinor} variant="caption" /> : null}
          </Row>
        ))}
      </Stack>
    </Card>
  );

  return (
    <PosShell title={L({ en: 'Shift & cash', ar: 'الوردية والنقد' })}>
      <Stack gap={4} style={{ maxWidth: 760 }}>
        {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
        {closed ? report(closed) : null}
        {s.data === null && !s.error ? (
          <Card>
            <Stack gap={3}>
              <Text variant="h2">{L({ en: 'Open a shift', ar: 'افتح وردية' })}</Text>
              <Text variant="body" tone="text-muted">{L({ en: 'Count the cash you start with (the float). Cash payments need an open shift.', ar: 'عدّ النقد الذي تبدأ به. تتطلب المدفوعات النقدية وردية مفتوحة.' })}</Text>
              <TextField ltr inputMode="decimal" label={`${L({ en: 'Opening float', ar: 'النقد الافتتاحي' })} (${activeCurrency()})`} value={float} onChangeText={setFloat} />
              <Button label={L({ en: 'Open shift', ar: 'فتح الوردية' })} disabled={parseAmountToMinor(float) === null}
                onPress={() => void pos.openShift(parseAmountToMinor(float)!).then(() => { setClosed(null); setMsg({ tone: 'success', text: L({ en: 'Shift open.', ar: 'تم فتح الوردية.' }) }); s.reload(); }).catch(fail)} />
            </Stack>
          </Card>
        ) : null}
        {sh ? (
          <>
            <Card>
              <Stack gap={3}>
                <Text variant="h2">{L({ en: 'Cash in or out', ar: 'إدخال أو إخراج نقد' })}</Text>
                <Segmented label={L({ en: 'Direction', ar: 'الاتجاه' })} value={moveKind} onChange={setMoveKind}
                  options={[{ value: 'paid_out', label: L({ en: 'Paid out', ar: 'صرف' }) }, { value: 'paid_in', label: L({ en: 'Paid in', ar: 'إيداع' }) }]} />
                <Row gap={2} style={{ flexWrap: 'wrap' }}>
                  <View style={{ flexBasis: 160, flexGrow: 1 }}><TextField ltr inputMode="decimal" label={`${L({ en: 'Amount', ar: 'المبلغ' })} (${activeCurrency()})`} value={moveAmt} onChangeText={setMoveAmt} /></View>
                  <View style={{ flexBasis: 240, flexGrow: 2 }}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={moveWhy} onChangeText={setMoveWhy} /></View>
                </Row>
                <Row gap={2} style={{ flexWrap: 'wrap' }}>
                  <Button label={L({ en: 'Record', ar: 'تسجيل' })} disabled={!parseAmountToMinor(moveAmt) || moveWhy.trim().length < 3}
                    onPress={() => void guarded(L({ en: `Approve paying out ${money(parseAmountToMinor(moveAmt) ?? 0)} (${moveWhy.trim()})`, ar: 'الموافقة على صرف نقد' }), 'cash.paid_out',
                      (pin) => pos.cashMove(moveKind, parseAmountToMinor(moveAmt)!, moveWhy, pin)).then((ok) => { if (ok) { setMoveAmt(''); setMoveWhy(''); s.reload(); } }).catch(fail)} />
                  <Button variant="secondary" label={L({ en: 'Open drawer (no sale)', ar: 'فتح الدرج (بدون بيع)' })} disabled={moveWhy.trim().length < 3}
                    onPress={() => void guarded(L({ en: `Approve opening the drawer (${moveWhy.trim()})`, ar: 'الموافقة على فتح الدرج' }), 'drawer.no_sale', (pin) => pos.noSale(moveWhy, pin).then(async (r) => { await kickDrawer(await pos.printers()); return r; })).then((ok) => ok && s.reload()).catch(fail)} />
                </Row>
              </Stack>
            </Card>
            {report(sh)}
            <Card>
              <Stack gap={3}>
                <Text variant="h2">{L({ en: 'Close the shift', ar: 'إغلاق الوردية' })}</Text>
                <Text variant="body" tone="text-muted">{L({ en: 'Count the drawer without looking at the expected figure. We compare after you close.', ar: 'عدّ الدرج دون النظر للمبلغ المتوقع. نقارن بعد الإغلاق.' })}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                  {denominations().map((d) => (
                    <View key={d} style={{ flexBasis: 140, flexGrow: 1 }}>
                      <TextField ltr inputMode="tel" label={d >= minorPerMajor(activeCurrency()) ? `${activeCurrency()} ${d / minorPerMajor(activeCurrency())}` : `${activeCurrency()} 0.${String(d).padStart(String(minorPerMajor(activeCurrency())).length - 1, '0')}`} value={counts[String(d)] ?? ''} onChangeText={(v) => setCounts((x) => ({ ...x, [String(d)]: v.replace(/\D/g, '') }))} />
                    </View>
                  ))}
                </View>
                <Row style={{ justifyContent: 'space-between' }}><Text variant="h3">{L({ en: 'Counted', ar: 'المعدود' })}</Text><AmountText minor={counted} variant="h3" /></Row>
                <Button variant="danger" label={L({ en: 'Close shift', ar: 'إغلاق الوردية' })}
                  onPress={() => void pos.closeShift(counted).then((x) => { setClosed(x); setCounts({}); s.reload(); }).catch(fail)} />
              </Stack>
            </Card>
          </>
        ) : null}
      </Stack>
      {prompt}
    </PosShell>
  );
}
