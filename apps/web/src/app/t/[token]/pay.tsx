import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, CreditCard, Lock } from 'lucide-react-native';
import {
  customShare,
  equalShare,
  fullShare,
  itemsShare,
  newIdempotencyKey,
  parseAmountToMinor,
  PayError,
  remainingMinor,
  tipOptions,
  type ItemClaim,
  type SplitMode,
  type SplitResult,
} from '@app/core';
import { activeCurrency } from '@app/core';
import { api, orders, rewards, type MemberDiscount, type PayMethod } from '@app/api';
import { useI18n, type MessageKey } from '@app/i18n';
import {
  AmountText,
  Banner,
  Button,
  Card,
  ChoiceGrid,
  Divider,
  Row,
  Segmented,
  Skeleton,
  Stack,
  Stepper,
  Text,
  TextField,
  radius,
  space,
  useTheme,
} from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { useGuest } from '@/features/guest/GuestContext';

type Step = 'split' | 'tip' | 'checkout';
type TipChoice = 'none' | 'custom' | `${number}`;
type Portion = number;

/** S03 split chooser, S04 equal, S05 items, S06 custom, S07 tip, S08 checkout, S14 bill changed. */
export default function PayScreen() {
  const g = useGuest();
  const { t, money, locale, isRTL } = useI18n();
  const { c } = useTheme();
  const router = useRouter();

  const [step, setStep] = useState<Step>('split');
  const [mode, setMode] = useState<SplitMode>('full');
  const [people, setPeople] = useState(2);
  const [shares, setShares] = useState(1);
  const [claims, setClaims] = useState<Record<string, Portion>>({});
  const [customText, setCustomText] = useState('');
  const [tipChoice, setTipChoice] = useState<TipChoice>('none');
  const [customTipText, setCustomTipText] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<PayMethod | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [idemKey, setIdemKey] = useState(newIdempotencyKey);
  const { order: orderId } = useLocalSearchParams<{ order?: string }>();
  const [orderLines, setOrderLines] = useState<string[] | null>(null);

  // Pay-now orders: preselect exactly the order's bill lines as an item split.
  useEffect(() => {
    if (!orderId) return;
    orders.getOrder(String(orderId)).then((o) => setOrderLines(o.billLineIds)).catch(() => setOrderLines([]));
  }, [orderId]);
  useEffect(() => {
    if (!orderLines || !g.bill) return;
    const open = g.bill.items.filter((i) => orderLines.includes(i.id) && !i.voided && i.claimedQty < i.qty - 1e-9);
    if (!open.length) return;
    setMode('items');
    setClaims(Object.fromEntries(open.map((i) => [i.id, (i.qty - i.claimedQty) / i.qty])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderLines, g.bill?.id]);

  const bill = g.bill;
  const venue = g.ctx?.venue;
  const startVersion = useRef<number | null>(null);

  // S14: the bill changed under us (POS edit) while paying
  useEffect(() => {
    if (!bill) return;
    if (startVersion.current === null) startVersion.current = bill.version;
    else if (bill.version !== startVersion.current) setChanged(true);
  }, [bill]);

  // new checkout visit = new idempotency key (amount may have changed)
  useEffect(() => {
    if (step === 'checkout') setIdemKey(newIdempotencyKey());
  }, [step]);

  const remaining = bill ? remainingMinor(bill) : 0;

  const split: { result: SplitResult; lines: (ItemClaim & { amountMinor: number })[] } = useMemo(() => {
    if (!bill || !venue) return { result: { ok: false, error: { code: 'NOTHING_TO_PAY' } }, lines: [] };
    switch (mode) {
      case 'full':
        return { result: fullShare(remaining), lines: [] };
      case 'equal':
        return { result: equalShare(bill.totalMinor, remaining, people, Math.min(shares, people)), lines: [] };
      case 'items': {
        const list = Object.entries(claims).map(([itemId, qty]) => {
          const item = bill.items.find((i) => i.id === itemId);
          return { itemId, qty: item ? qty * item.qty : qty };
        });
        return itemsShare(bill, remaining, list);
      }
      case 'custom': {
        const minor = parseAmountToMinor(customText);
        if (minor === null) return { result: { ok: false, error: { code: 'NOTHING_TO_PAY' } }, lines: [] };
        return { result: customShare(minor, remaining, venue.minPaymentMinor), lines: [] };
      }
    }
  }, [bill, venue, mode, remaining, people, shares, claims, customText]);

  const share = split.result.ok ? split.result.shareMinor : 0;

  // F05/S14: the share is locked once the guest leaves the split step. If it moves afterwards
  // (another guest holds part of the bill, or the POS edits it) the guest re-confirms; we never re-price silently.
  const lockedShare = useRef<number | null>(null);
  useEffect(() => {
    if (step === 'split') { lockedShare.current = null; return; }
    if (lockedShare.current === null) lockedShare.current = share;
    else if (share !== lockedShare.current) setChanged(true);
  }, [step, share]);

  const tips = venue ? tipOptions(share, venue.tipPresetsBp) : [];
  const tipMinor = (() => {
    if (tipChoice === 'none') return 0;
    if (tipChoice === 'custom') return parseAmountToMinor(customTipText) ?? 0;
    return tips.find((x) => String(x.bp) === tipChoice)?.amountMinor ?? 0;
  })();
  const [member, setMember] = useState<MemberDiscount | null>(null);
  const [applyMember, setApplyMember] = useState(true);
  const [memberTick, setMemberTick] = useState(0);
  useEffect(() => {
    if (step !== 'checkout' || !venue || !share) return;
    rewards.memberDiscount(venue.id, share).then(setMember).catch(() => setMember(null));
  }, [step, venue, share, memberTick]);
  const [usePoints, setUsePoints] = useState(false);
  const discountMinor = member?.eligible && applyMember ? member.discountMinor : 0;
  // F4: points (1 point = 1 fil) capped so the share stays payable; the server re-checks the balance
  const pointsMinor = usePoints && member ? Math.max(0, Math.min(member.pointsBalance, share - discountMinor - 100)) : 0;
  const total = share + tipMinor - discountMinor - pointsMinor;

  // ---------- loading / not payable ----------
  if (!bill || !venue || g.billPhase !== 'ready') {
    return (
      <GuestShell title={t('split.title')}>
        <Stack gap={3} aria-busy>
          <Skeleton height={44} />
          <Skeleton height={120} />
        </Stack>
      </GuestShell>
    );
  }

  const back = () => {
    setPayError(null);
    if (step === 'split') router.back();
    else setStep(step === 'checkout' ? 'tip' : 'split');
  };

  const BackButton = (
    <Pressable role="button" aria-label={t('common.back')} onPress={back} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center' }}>
      <ArrowLeft color={c.text} size={22} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} />
    </Pressable>
  );

  const splitErrorText = (): string | null => {
    if (split.result.ok) return null;
    const e = split.result.error;
    if (mode === 'custom' && customText.trim() === '') return null;
    if (mode === 'custom' && parseAmountToMinor(customText) === null) return t('split.err.INVALID_AMOUNT');
    if (mode === 'items' && e.code === 'NO_ITEMS') return null;
    const key = `split.err.${e.code}` as MessageKey;
    const amount = 'maxMinor' in e ? money(e.maxMinor) : 'minMinor' in e ? money(e.minMinor) : '';
    return t(key, { amount });
  };

  // ---------- pay ----------
  const pay = async (method: PayMethod) => {
    if (!g.online) { setPayError(t('checkout.offline')); return; }
    if (!split.result.ok) { setChanged(true); return; }
    setBusy(method);
    setPayError(null);
    try {
      const attempt = await api.reserve({
        billId: bill.id,
        billVersion: startVersion.current ?? bill.version,
        mode,
        shareMinor: share,
        tipMinor,
        applyMemberDiscount: !!member?.eligible && applyMember,
        redeemPoints: pointsMinor || undefined,
        items: split.lines,
        idempotencyKey: idemKey,
      });
      const { redirectUrl } = await api.startPayment(attempt.id, method, `/t/${g.token}/return`);
      if (redirectUrl.startsWith('/')) router.push(redirectUrl as never);
      else if (Platform.OS === 'web') window.location.assign(redirectUrl); // real PSP hosted checkout
    } catch (e) {
      const code = e instanceof PayError ? e.code : 'PSP_ERROR';
      if (code === 'BILL_CHANGED') setChanged(true);
      else if (code === 'EXCEEDS_REMAINING' || code === 'ITEM_UNAVAILABLE') {
        setPayError(t(code === 'ITEM_UNAVAILABLE' ? 'split.err.ITEM_UNAVAILABLE' : 'split.err.EXCEEDS_REMAINING', { amount: money(remainingMinor(bill)) }));
        setStep('split');
      } else if (code === 'OFFLINE') setPayError(t('checkout.offline'));
      else setPayError(t('error.generic.body'));
      setIdemKey(newIdempotencyKey());
    } finally {
      setBusy(null);
    }
  };

  // ---------- S14 bill changed ----------
  const changedSheet = changed ? (
    <Card style={{ borderColor: c.warning, borderWidth: 2 }}>
      <Stack gap={3}>
        {bill.reservedMinor > 0 && remaining < (lockedShare.current ?? 0) ? (
          <Banner tone="warning" title={t('bill.held.title')} body={t('bill.held.body')} />
        ) : (
          <Banner tone="warning" title={t('bill.changed.title')} body={t('bill.changed.body')} />
        )}
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="body">{t('bill.left')}</Text>
          <AmountText minor={remaining} variant="h2" />
        </Row>
        <Button
          label={t('bill.changed.cta')}
          onPress={() => {
            startVersion.current = bill.version;
            lockedShare.current = null;
            setChanged(false);
            setClaims({});
            setStep('split');
          }}
        />
      </Stack>
    </Card>
  ) : null;

  // ---------- step content ----------
  const modes: { value: SplitMode; label: string }[] = [
    { value: 'full', label: t('split.full') },
    { value: 'equal', label: t('split.equal') },
    { value: 'items', label: t('split.items') },
    { value: 'custom', label: t('split.custom') },
  ];

  const portions: { value: string; label: string; q: Portion }[] = [
    { value: '1', label: t('split.whole'), q: 1 },
    { value: '0.5', label: t('split.half'), q: 0.5 },
    { value: '0.333', label: t('split.third'), q: 1 / 3 },
    { value: '0.25', label: t('split.quarter'), q: 0.25 },
  ];

  const splitStep = (
    <Stack gap={4}>
      <Segmented columns={2} label={t('split.title')} options={modes} value={mode} onChange={(m) => { setMode(m); setPayError(null); }} />
      {mode === 'full' ? (
        <Card><Row style={{ justifyContent: 'space-between' }}><Text variant="body">{t('bill.left')}</Text><AmountText minor={remaining} variant="h2" /></Row></Card>
      ) : null}
      {mode === 'equal' ? (
        <Card>
          <Stack gap={3}>
            <Stepper label={t('split.people')} value={people} min={2} max={30} onChange={(n) => { setPeople(n); if (shares > n) setShares(n); }} />
            <Stepper label={t('split.myShares')} value={shares} min={1} max={people} onChange={setShares} />
            <Text variant="caption" tone="text-muted">{t('split.roundingNote')}</Text>
          </Stack>
        </Card>
      ) : null}
      {mode === 'items' ? (
        <Stack gap={2}>
          <Text variant="label" tone="text-muted">{t('split.selectItems')}</Text>
          {bill.items.filter((i) => !i.voided).map((i) => {
            const left = i.qty - i.claimedQty;
            const disabled = left <= 1e-9;
            const selected = claims[i.id];
            const name = locale === 'ar' && i.nameAr ? i.nameAr : i.name;
            return (
              <Card key={i.id} style={selected ? { borderColor: c.accent, borderWidth: 2 } : disabled ? { opacity: 0.55 } : undefined}>
                <Pressable
                  role="checkbox"
                  aria-checked={!!selected}
                  aria-disabled={disabled || undefined}
                  disabled={disabled}
                  onPress={() => setClaims((prev) => {
                    const next = { ...prev };
                    if (next[i.id]) delete next[i.id];
                    else next[i.id] = left >= i.qty - 1e-9 ? 1 : (left / i.qty) as Portion;
                    return next;
                  })}
                  style={{ minHeight: 44 }}
                >
                  <Row style={{ justifyContent: 'space-between' }}>
                    <View style={{ flex: 1 }}>
                      <Text variant="body" weight={selected ? 'semibold' : 'regular'}>{`${i.qty} × ${name}`}</Text>
                      {disabled ? <Text variant="caption" tone="success">{t('bill.paidPill')}</Text> : null}
                    </View>
                    <AmountText minor={i.lineTotalMinor} />
                  </Row>
                </Pressable>
                {selected && !disabled ? (
                  <View style={{ marginTop: space[3] }}>
                    <ChoiceGrid
                      label={t('split.portion')}
                      columns={4}
                      value={portions.find((p) => Math.abs(p.q - selected) < 1e-6)?.value ?? null}
                      onChange={(v) => {
                        const p = portions.find((x) => x.value === v);
                        if (p && p.q * i.qty <= left + 1e-9) setClaims((prev) => ({ ...prev, [i.id]: p.q }));
                      }}
                      options={portions.filter((p) => p.q * i.qty <= left + 1e-9).map((p) => ({ value: p.value, label: p.label }))}
                    />
                  </View>
                ) : null}
              </Card>
            );
          })}
        </Stack>
      ) : null}
      {mode === 'custom' ? (
        <TextField
          testID="custom-amount"
          big
          ltr
          inputMode="decimal"
          label={t('split.amountLabel', { currency: activeCurrency() })}
          value={customText}
          onChangeText={setCustomText}
          hint={t('split.upTo', { amount: money(remaining) })}
          error={splitErrorText()}
        />
      ) : null}
      {mode !== 'custom' && splitErrorText() ? <Text variant="label" tone="danger" live>{splitErrorText()}</Text> : null}
    </Stack>
  );

  const staffName = g.ctx?.table.serverFirstName;
  const tipStep = (
    <Stack gap={4}>
      <ChoiceGrid<TipChoice>
        label={t('tip.title')}
        value={tipChoice}
        onChange={setTipChoice}
        options={[
          ...tips.map((x) => ({ value: String(x.bp) as TipChoice, label: `${x.bp / 100}%`, sublabel: money(x.amountMinor) })),
          { value: 'custom' as TipChoice, label: t('tip.custom') },
          { value: 'none' as TipChoice, label: t('tip.none') },
        ]}
      />
      {tipChoice === 'custom' ? (
        <TextField big ltr inputMode="decimal" label={t('split.amountLabel', { currency: activeCurrency() })} value={customTipText} onChangeText={setCustomTipText}
          error={customTipText && parseAmountToMinor(customTipText) === null ? t('split.err.INVALID_AMOUNT') : null} />
      ) : null}
      <Text variant="caption" tone="text-muted">
        {venue.tipMode === 'pooled' || !staffName ? t('tip.pooled') : t('tip.forStaff', { name: staffName })}
      </Text>
    </Stack>
  );

  const summaryRow = (label: string, minor: number, strong = false) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'h3' : 'body'} tone={strong ? 'text' : 'text-muted'}>{label}</Text>
      <AmountText minor={minor} variant={strong ? 'h2' : 'body'} />
    </Row>
  );

  const checkoutStep = (
    <Stack gap={4}>
      <Card>
        <Stack gap={2}>
          {summaryRow(t('checkout.share'), share)}
          {summaryRow(t('checkout.tip'), tipMinor)}
          {discountMinor ? summaryRow(t('checkout.memberDiscount'), -discountMinor) : null}
          {pointsMinor ? summaryRow(t('checkout.points'), -pointsMinor) : null}
          <Divider />
          {summaryRow(t('checkout.total'), total, true)}
        </Stack>
      </Card>
      <MemberBox member={member} apply={applyMember} onToggle={setApplyMember} onSignedIn={() => setMemberTick((n) => n + 1)} />
      {member && member.pointsBalance >= 100 && share - discountMinor > 200 ? (
        <Card>
          <Pressable role="switch" aria-checked={usePoints} testID="use-points" onPress={() => setUsePoints(!usePoints)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <View style={{ width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: usePoints ? c.accent : c['border-input'], backgroundColor: usePoints ? c.accent : 'transparent' }} />
            <View style={{ flex: 1 }}>
              <Text variant="body" weight="semibold">{t('checkout.usePoints', { points: Math.min(member.pointsBalance, share - discountMinor - 100), amount: money(Math.min(member.pointsBalance, share - discountMinor - 100)) })}</Text>
              <Text variant="caption" tone="text-muted">{t('checkout.pointsHelp')}</Text>
            </View>
          </Pressable>
        </Card>
      ) : null}
      <TextField label={t('checkout.receiptEmail')} value={email} onChangeText={setEmail} inputMode="email" autoComplete="email" ltr />
      {!g.online ? <Banner tone="offline" body={t('checkout.offline')} /> : null}
      <Stack gap={2}>
        {/* Wallet buttons: real ones are rendered by the PSP SDK following Apple/Google brand rules. */}
        <Button testID="pay-apple" size="lg" full variant="secondary" label={t('checkout.applePay')} loading={busy === 'apple_pay'} disabled={!g.online || !!busy} onPress={() => void pay('apple_pay')} />
        <Button testID="pay-google" size="lg" full variant="secondary" label={t('checkout.googlePay')} loading={busy === 'google_pay'} disabled={!g.online || !!busy} onPress={() => void pay('google_pay')} />
        <Button testID="pay-card" size="lg" full label={t('checkout.payCard')} icon={<CreditCard color={c['on-accent']} size={20} />} loading={busy === 'card'} disabled={!g.online || !!busy} onPress={() => void pay('card')} />
      </Stack>
      <Row gap={2} style={{ alignItems: 'flex-start' }}>
        <Lock color={c['text-muted']} size={16} />
        <Text variant="caption" tone="text-muted" style={{ flex: 1 }}>{`${t('checkout.noFee')} ${t('checkout.secureNote')}`}</Text>
      </Row>
    </Stack>
  );

  const footer =
    step === 'checkout' || changed ? undefined : (
      <Button
        testID="continue"
        size="lg"
        full
        label={step === 'split' ? (share ? t('split.youPay', { amount: money(share) }) : t('common.continue')) : `${t('common.continue')} · ${money(total)}`}
        disabled={!split.result.ok || (step === 'tip' && tipChoice === 'custom' && parseAmountToMinor(customTipText) === null)}
        onPress={() => setStep(step === 'split' ? 'tip' : 'checkout')}
      />
    );

  const titles: Record<Step, string> = { split: t('split.title'), tip: t('tip.title'), checkout: t('checkout.title') };

  return (
    <GuestShell showLang={false} footer={footer}>
      <Row gap={2}>
        {BackButton}
        <Text variant="h1" style={{ flex: 1 }}>{titles[step]}</Text>
      </Row>
      {payError ? <Banner tone="danger" body={payError} /> : null}
      {changedSheet ?? (step === 'split' ? splitStep : step === 'tip' ? tipStep : checkoutStep)}
      <View style={{ height: 1, borderRadius: radius.sm }} />
    </GuestShell>
  );
}

/** Member discount on the guest page. Demo sign-in here; the real one is phone OTP on the same auth as the diner app. */
function MemberBox({ member, apply, onToggle, onSignedIn }: { member: MemberDiscount | null; apply: boolean; onToggle: (v: boolean) => void; onSignedIn: () => void }) {
  const { t, money, locale } = useI18n();
  const { c } = useTheme();
  const [picking, setPicking] = useState(false);
  if (!member) return null;
  if (member.eligible) {
    return (
      <Card style={{ borderColor: c.highlight, borderWidth: 2 }}>
        <Pressable role="switch" aria-checked={apply} onPress={() => onToggle(!apply)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <View style={{ width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: apply ? c.accent : c['border-input'], backgroundColor: apply ? c.accent : 'transparent' }} />
          <View style={{ flex: 1 }}>
            <Text variant="body" weight="semibold">{`${t('checkout.memberDiscount')} · −${money(member.discountMinor)}`}</Text>
            {member.offerTitle ? <Text variant="caption" tone="text-muted">{locale === 'ar' && member.offerTitle.ar ? member.offerTitle.ar : member.offerTitle.en}</Text> : null}
          </View>
        </Pressable>
      </Card>
    );
  }
  if (member.reason === 'no_offer') return null;
  if (member.reason === 'not_now') {
    return <Text variant="caption" tone="text-muted">{t('checkout.memberNotNow', { offer: member.offerTitle ? (locale === 'ar' && member.offerTitle.ar ? member.offerTitle.ar : member.offerTitle.en) : '' })}</Text>;
  }
  if (member.reason === 'not_member') {
    return <Text variant="caption" tone="text-muted">{locale === 'ar' ? 'لست عضوًا بعد. ابدأ شهرك المجاني من تطبيق المكافآت لتحصل على خصم هنا.' : 'Not a member yet. Start your free month in the rewards app to save here.'}</Text>;
  }
  return (
    <Card>
      <Stack gap={2}>
        <Text variant="label">{locale === 'ar' ? 'هل أنت عضو؟ سجّل الدخول لتطبيق خصمك.' : 'Are you a member? Sign in to apply your discount.'}</Text>
        {picking ? (
          rewards.demoDiners().map((d) => (
            <Button key={d.id} size="sm" variant="secondary" label={`${d.name}${d.member ? ' ★' : ''} (demo)`} onPress={() => void rewards.signIn(d.id).then(onSignedIn)} />
          ))
        ) : (
          <Button size="sm" variant="secondary" label={locale === 'ar' ? 'تسجيل دخول العضو' : 'Member sign-in'} onPress={() => setPicking(true)} />
        )}
      </Stack>
    </Card>
  );
}
