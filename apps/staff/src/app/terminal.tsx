import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, CheckCircle2, Nfc, XCircle } from 'lucide-react-native';
import { equalShare, fullShare, mulBp, newIdempotencyKey, normalizeReceiptTarget, parseAmountToMinor, type ReceiptChannel, PayError, remainingMinor, type SplitMode, activeCurrency } from '@app/core';
import { createTerminal, staff, type Attempt } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, ChoiceGrid, Row, Segmented, Stack, Stepper, Text, TextField, space, useTheme } from '@app/ui';
import { Screen, useL, useLoad } from '@/features/kit';

type Step = 'amount' | 'tip' | 'tap' | 'result';

/** S36 start (table bill or typed amount) · S37 split · S38 guest tip · S39 tap · S40 result. FAKE terminal adapter. */
export default function Terminal() {
  const { table } = useLocalSearchParams<{ table?: string }>();
  const L = useL();
  const { c } = useTheme();
  const { money, isRTL } = useI18n();
  const router = useRouter();
  const terminal = useMemo(() => createTerminal(), []);
  const venue = useLoad(() => staff.tipPresets(), []);
  const tb = useLoad(() => (table ? staff.tableBill(String(table)) : Promise.resolve(null)), [table]);
  const bill = tb.data?.bill ?? null;

  const [step, setStep] = useState<Step>('amount');
  const [mode, setMode] = useState<SplitMode>('full');
  const [people, setPeople] = useState(2);
  const [typed, setTyped] = useState('');
  const [tipBp, setTipBp] = useState<string>('0');
  const [simulate, setSimulate] = useState<'approved' | 'declined' | 'timeout'>('approved');
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [outcome, setOutcome] = useState<'approved' | 'declined' | 'cancelled' | 'timeout' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const idem = useRef(newIdempotencyKey());
  const pulse = useRef(new Animated.Value(0)).current;

  const remaining = bill ? remainingMinor(bill) : 0;
  const share = useMemo(() => {
    if (!table) return parseAmountToMinor(typed) ?? 0;
    if (!bill) return 0;
    if (mode === 'equal') { const r = equalShare(bill.totalMinor, remaining, people, 1); return r.ok ? r.shareMinor : 0; }
    if (mode === 'custom') { const m = parseAmountToMinor(typed); return m !== null && m <= remaining ? m : 0; }
    const r = fullShare(remaining); return r.ok ? r.shareMinor : 0;
  }, [table, bill, mode, people, typed, remaining]);
  const presets: number[] = venue.data ?? [1000, 1500, 2000];
  const tip = mulBp(share, Number(tipBp));

  useEffect(() => {
    if (step !== 'tap') return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [step, pulse]);

  const startTap = async () => {
    setErr(null);
    try {
      const a = await staff.terminalStart({ tableId: table ? String(table) : null, billVersion: bill?.version ?? null, mode: table ? mode : 'standalone', shareMinor: share, tipMinor: tip, idempotencyKey: idem.current });
      setAttempt(a);
      setStep('tap');
      const r = await terminal.collect({ attemptId: a.id, amountMinor: a.amountMinor, currency: activeCurrency() as 'AED' }, { simulate });
      const done = await staff.terminalResult(a.id, r.result);
      setAttempt(done);
      setOutcome(r.result);
      setStep('result');
      void Haptics.notificationAsync(r.result === 'approved' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => undefined);
    } catch (e) {
      const code = e instanceof PayError ? e.code : 'UNKNOWN';
      setErr(code === 'BILL_CHANGED' ? L({ en: 'The bill changed. Check the new amount.', ar: 'تغيرت الفاتورة. تحقق من المبلغ الجديد.' })
        : code === 'EXCEEDS_REMAINING' ? L({ en: 'A guest is paying part of this bill right now. Check what is left.', ar: 'يدفع أحد الضيوف جزءًا من الفاتورة الآن. تحقق من المتبقي.' })
        : `${L({ en: 'Could not start the payment', ar: 'تعذّر بدء الدفع' })} (${code})`);
      idem.current = newIdempotencyKey();
      tb.reload();
      setStep('amount');
    }
  };

  const back = () => (step === 'tip' ? setStep('amount') : step === 'tap' ? terminal.cancel() : router.back());

  const demoBanner = <Banner tone="warning" title={L({ en: 'Demo terminal', ar: 'جهاز تجريبي' })} body={L({ en: 'No card is read and no real payment is taken. Real tap-to-pay needs a certified payment provider SDK.', ar: 'لا تتم قراءة أي بطاقة ولا يتم تحصيل أي مبلغ فعلي. يتطلب الدفع باللمس الفعلي حزمة برمجية معتمدة من مزود الدفع.' })} />;

  return (
    <Screen
      title={step === 'tap' ? L({ en: 'Tap to pay', ar: 'ادفع باللمس' }) : step === 'result' ? L({ en: 'Payment', ar: 'الدفع' }) : table && tb.data ? `${L({ en: 'Table', ar: 'طاولة' })} ${tb.data.table.label}` : L({ en: 'Take a payment', ar: 'استلام دفعة' })}
      right={step !== 'result' ? <Pressable role="button" aria-label={L({ en: 'Back', ar: 'رجوع' })} onPress={back} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><ArrowLeft color={c.text} size={22} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} /></Pressable> : undefined}
      footer={step === 'amount' ? (
        <Button full size="lg" testID="terminal-next" disabled={share <= 0} label={share ? `${L({ en: 'Next', ar: 'التالي' })} · ${money(share)}` : L({ en: 'Next', ar: 'التالي' })} onPress={() => setStep('tip')} />
      ) : step === 'tip' ? (
        <Button full size="lg" testID="terminal-charge" label={`${L({ en: 'Charge', ar: 'تحصيل' })} ${money(share + tip)}`} onPress={() => void startTap()} />
      ) : undefined}
    >
      {demoBanner}
      {err ? <Banner tone="danger" body={err} /> : null}

      {step === 'amount' ? (
        table ? (
          !bill ? <Text variant="body" tone="text-muted">{tb.data === null && !tb.error ? '…' : L({ en: 'No open bill on this table.', ar: 'لا توجد فاتورة مفتوحة على هذه الطاولة.' })}</Text> : (
            <Stack gap={3}>
              <Card><Row style={{ justifyContent: 'space-between' }}><Text variant="body">{L({ en: 'Left to pay', ar: 'المتبقي' })}</Text><AmountText minor={remaining} variant="h2" /></Row></Card>
              <Segmented label={L({ en: 'Split', ar: 'التقسيم' })} value={mode} onChange={setMode}
                options={[{ value: 'full', label: L({ en: 'All', ar: 'الكل' }) }, { value: 'equal', label: L({ en: 'Evenly', ar: 'بالتساوي' }) }, { value: 'custom', label: L({ en: 'Amount', ar: 'مبلغ' }) }]} />
              {mode === 'equal' ? <Card><Stepper label={L({ en: 'People splitting', ar: 'عدد الأشخاص' })} value={people} min={2} max={30} onChange={setPeople} /></Card> : null}
              {mode === 'custom' ? <TextField big ltr inputMode="decimal" label={`${L({ en: 'Amount', ar: 'المبلغ' })} (${activeCurrency()})`} value={typed} onChangeText={setTyped} hint={`${L({ en: 'Up to', ar: 'حتى' })} ${money(remaining)}`} /> : null}
              <Text variant="caption" tone="text-muted">{L({ en: 'Split by item is on the guest page; the terminal covers all, evenly or an amount.', ar: 'التقسيم حسب العناصر متاح في صفحة الضيف؛ يدعم الجهاز الكل أو بالتساوي أو مبلغًا محددًا.' })}</Text>
            </Stack>
          )
        ) : (
          <TextField big ltr inputMode="decimal" testID="terminal-amount" label={`${L({ en: 'Amount', ar: 'المبلغ' })} (${activeCurrency()})`} value={typed} onChangeText={setTyped} hint={L({ en: 'For the counter, events or anything without a table.', ar: 'للكاونتر أو الفعاليات أو أي دفع بدون طاولة.' })} />
        )
      ) : null}

      {step === 'tip' ? (
        <Stack gap={3}>
          <Text variant="h2" align="center">{L({ en: 'Hand the phone to the guest', ar: 'سلّم الهاتف للضيف' })}</Text>
          <AmountText minor={share} variant="display" style={{ textAlign: 'center' }} />
          <Text variant="h3">{L({ en: 'Add a tip?', ar: 'هل تود إضافة إكرامية؟' })}</Text>
          <ChoiceGrid label={L({ en: 'Tip', ar: 'الإكرامية' })} value={tipBp} onChange={setTipBp}
            options={[...presets.map((bp) => ({ value: String(bp), label: `${bp / 100}%`, sublabel: money(mulBp(share, bp)) })), { value: '0', label: L({ en: 'Not this time', ar: 'ليس هذه المرة' }) }]} />
          <Card>
            <Stack gap={2}>
              <Text variant="label" tone="text-muted">{L({ en: 'Demo outcome (testing only)', ar: 'نتيجة تجريبية (للاختبار فقط)' })}</Text>
              <Segmented label="outcome" value={simulate} onChange={setSimulate}
                options={[{ value: 'approved', label: L({ en: 'Approve', ar: 'موافقة' }) }, { value: 'declined', label: L({ en: 'Decline', ar: 'رفض' }) }, { value: 'timeout', label: L({ en: 'Time out', ar: 'انتهاء المهلة' }) }]} />
            </Stack>
          </Card>
        </Stack>
      ) : null}

      {step === 'tap' && attempt ? (
        <Stack gap={4} style={{ alignItems: 'center', paddingVertical: space[8] }}>
          <AmountText minor={attempt.amountMinor} variant="display" />
          <View style={{ width: 160, height: 160, alignItems: 'center', justifyContent: 'center' }}>
            <Animated.View aria-hidden style={{ position: 'absolute', width: 160, height: 160, borderRadius: 80, borderWidth: 3, borderColor: c.accent, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.1] }) }] }} />
            <Nfc size={72} color={c.accent} />
          </View>
          <Text variant="h3" align="center" live>{L({ en: 'Hold the card or phone near the top of this device', ar: 'قرّب البطاقة أو الهاتف من أعلى هذا الجهاز' })}</Text>
          <Button variant="secondary" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => terminal.cancel()} />
        </Stack>
      ) : null}

      {step === 'result' && attempt ? (
        <Stack gap={3} style={{ alignItems: 'center', paddingVertical: space[6] }}>
          {outcome === 'approved' ? <CheckCircle2 size={64} color={c.success} /> : <XCircle size={64} color={c.danger} />}
          <Text variant="h1" align="center" live>
            {outcome === 'approved' ? L({ en: 'Paid', ar: 'تم الدفع' }) : outcome === 'declined' ? L({ en: 'Card declined', ar: 'تم رفض البطاقة' }) : outcome === 'timeout' ? L({ en: 'No answer from the card network', ar: 'لا يوجد رد من شبكة البطاقات' }) : L({ en: 'Cancelled', ar: 'تم الإلغاء' })}
          </Text>
          <AmountText minor={attempt.amountMinor} variant="display" />
          {outcome === 'approved' ? <Text variant="label" tone="text-muted">{`${attempt.receiptNo ?? ''} · ${L({ en: 'table updated', ar: 'تم تحديث الطاولة' })}`}</Text> : null}
          {outcome === 'timeout' ? <Text variant="body" tone="text-muted" align="center">{L({ en: "Don't charge again yet. The payment will confirm or fail by itself in a moment.", ar: 'لا تكرر التحصيل الآن. سيتأكد الدفع أو يفشل تلقائيًا بعد لحظات.' })}</Text> : null}
          {outcome === 'approved' ? <SendReceipt attemptId={attempt.id} /> : null}
          <Stack gap={2} style={{ alignSelf: 'stretch' }}>
            {outcome !== 'approved' && outcome !== 'timeout' ? <Button full label={L({ en: 'Try again', ar: 'حاول مرة أخرى' })} onPress={() => { idem.current = newIdempotencyKey(); setAttempt(null); setOutcome(null); tb.reload(); setStep('amount'); }} /> : null}
            <Button full variant="secondary" testID="terminal-done" label={L({ en: 'Done', ar: 'تم' })} onPress={() => router.back()} />
          </Stack>
        </Stack>
      ) : null}
    </Screen>
  );
}

/** S40: give the guest their receipt without paper. Delivery needs a connected email/SMS provider; until then it is queued. */
function SendReceipt({ attemptId }: { attemptId: string }) {
  const L = useL();
  const [channel, setChannel] = useState<ReceiptChannel>('sms');
  const [to, setTo] = useState('');
  const [state, setState] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ok = normalizeReceiptTarget(channel, to) !== null;
  const send = async () => {
    setBusy(true); setState(null);
    try {
      const r = await staff.sendReceipt(attemptId, channel, to);
      setState({ tone: 'success', text: L({ en: `Receipt queued for ${r.to}`, ar: `تم وضع الإيصال في قائمة الإرسال إلى ${r.to}` }) });
      setTo('');
    } catch { setState({ tone: 'danger', text: L({ en: 'That address does not look right.', ar: 'هذا العنوان غير صحيح.' }) }); }
    finally { setBusy(false); }
  };
  return (
    <Card style={{ alignSelf: 'stretch' }}>
      <Stack gap={2}>
        <Text variant="label" weight="semibold">{L({ en: 'Send the receipt', ar: 'إرسال الإيصال' })}</Text>
        <Segmented<ReceiptChannel> label={L({ en: 'Send by', ar: 'إرسال عبر' })} value={channel} onChange={(v) => { setChannel(v); setTo(''); setState(null); }} columns={2}
          options={[{ value: 'sms', label: L({ en: 'SMS', ar: 'رسالة نصية' }) }, { value: 'email', label: L({ en: 'Email', ar: 'البريد' }) }]} />
        <TextField ltr inputMode={channel === 'email' ? 'email' : 'tel'} label={channel === 'email' ? L({ en: 'Guest email', ar: 'بريد الضيف' }) : L({ en: 'Guest mobile', ar: 'جوال الضيف' })} value={to} onChangeText={setTo} />
        {state ? <Banner tone={state.tone} body={state.text} /> : null}
        <Button variant="secondary" label={L({ en: 'Send receipt', ar: 'إرسال الإيصال' })} disabled={!ok} loading={busy} onPress={() => void send()} />
      </Stack>
    </Card>
  );
}
