import { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Clock, Star, XCircle } from 'lucide-react-native';
import { vatIncluded } from '@app/core';
import { api, type Attempt } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, ChoiceGrid, Divider, Row, Skeleton, StateView, Stack, Text, TextField, space, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { useGuest } from '@/features/guest/GuestContext';

const METHOD_LABEL: Record<string, string> = { apple_pay: 'Apple Pay', google_pay: 'Google Pay', card: 'Card' };

/** S09 processing, S10 success + receipt, S13 failed, "unknown" (PSP slow), S11 review */
export default function ReturnScreen() {
  const g = useGuest();
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const { attempt: attemptId } = useLocalSearchParams<{ attempt?: string }>();
  const [a, setA] = useState<Attempt | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!attemptId) {
      setNotFound(true);
      return;
    }
    let alive = true;
    let tries = 0;
    const tick = async () => {
      try {
        const next = await api.getAttempt(String(attemptId));
        if (!alive) return;
        setA(next);
        // keep polling while the PSP hasn't answered (webhook may arrive late)
        if ((next.status === 'pending' || next.status === 'unknown' || next.status === 'authorized') && tries++ < 40) setTimeout(tick, 1500);
      } catch {
        if (alive) setNotFound(true);
      }
    };
    void tick();
    return () => {
      alive = false;
    };
  }, [attemptId]);

  const venue = g.ctx?.venue;
  const backToBill = <Button variant="secondary" label={t('result.backToBill')} onPress={() => router.replace(`/t/${g.token}/bill`)} />;

  if (notFound) {
    return <GuestShell><StateView tone="danger" icon={<XCircle color={c.danger} size={24} />} title={t('error.generic.title')} body={t('error.generic.body')} action={backToBill} /></GuestShell>;
  }
  if (!a || !venue) {
    return (
      <GuestShell>
        <Stack gap={3} aria-busy style={{ alignItems: 'center', paddingVertical: space[8] }}>
          <Skeleton height={56} width={56} style={{ borderRadius: 28 }} />
          <Text variant="h2" align="center">{t('checkout.processing')}</Text>
          <Text variant="body" tone="text-muted" align="center">{t('checkout.dontClose')}</Text>
        </Stack>
      </GuestShell>
    );
  }

  if (a.status === 'pending' || a.status === 'unknown' || a.status === 'authorized' || a.status === 'reserved') {
    return (
      <GuestShell>
        <StateView icon={<Clock color={c.accent} size={24} />} title={t('result.unknown.title')} body={t('result.unknown.body')} action={backToBill} />
      </GuestShell>
    );
  }

  if (a.status !== 'captured') {
    const changed = a.failureCode === 'BILL_CHANGED';
    return (
      <GuestShell>
        <StateView
          tone="danger"
          icon={<XCircle color={c.danger} size={24} />}
          title={changed ? t('bill.changed.title') : t('result.failed.title')}
          body={changed ? t('bill.changed.body') : t('result.failed.body')}
          code={a.failureCode ?? undefined}
          action={
            <Stack gap={2} style={{ alignSelf: 'stretch' }}>
              <Button full label={t('common.retry')} onPress={() => router.replace(`/t/${g.token}/pay`)} />
              {backToBill}
            </Stack>
          }
        />
      </GuestShell>
    );
  }

  return (
    <GuestShell>
      <StateView tone="success" icon={<CheckCircle2 color={c.success} size={24} />} title={t('result.success.title')} body={t('result.success.body')} />
      <AmountText minor={a.amountMinor} variant="display" style={{ textAlign: 'center' }} />
      <Receipt attempt={a} venueName={locale === 'ar' && venue.name.ar ? venue.name.ar : venue.name.en} legalName={venue.legalName} trn={venue.trn} vatRateBp={venue.vatRateBp} />
      <Review attempt={a} />
      <ReportProblem attemptId={a.id} />
      {backToBill}
    </GuestShell>
  );
}

function Receipt({ attempt: a, venueName, legalName, trn, vatRateBp }: { attempt: Attempt; venueName: string; legalName: string; trn: string; vatRateBp: number }) {
  const { t, locale } = useI18n();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const row = (label: string, minor: number, strong = false) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'body' : 'label'} weight={strong ? 'semibold' : 'regular'} tone={strong ? 'text' : 'text-muted'}>{label}</Text>
      <AmountText minor={minor} variant={strong ? 'body' : 'label'} weight={strong ? 'semibold' : 'regular'} />
    </Row>
  );
  const when = a.capturedAt ? new Intl.DateTimeFormat(`${locale}-AE`, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dubai' }).format(new Date(a.capturedAt)) : '';
  return (
    <Card>
      <Stack gap={2}>
        <Text variant="h3">{t('result.receipt')}</Text>
        <Text variant="label" weight="regular" tone="text-muted">{`${venueName} · ${legalName}`}</Text>
        <Text variant="caption" tone="text-muted">{`${t('result.trn', { trn })} · ${t('result.receiptNo', { no: a.receiptNo ?? '' })} · ${when}`}</Text>
        <Divider />
        {row(t('checkout.share'), a.shareMinor)}
        {/* share is VAT-inclusive; VAT shown is the share's VAT content */}
        {row(t('bill.vatIncluded', { rate: vatRateBp / 100 }), vatIncluded(a.shareMinor, vatRateBp))}
        {a.tipMinor ? row(t('checkout.tip'), a.tipMinor) : null}
        {a.discountMinor ? row(`${t('checkout.memberDiscount')} / ${t('checkout.points')}`, -a.discountMinor) : null}
        <Divider />
        {row(t('checkout.total'), a.amountMinor, true)}
        <Text variant="caption" tone="text-muted">{t('result.method', { method: `${METHOD_LABEL[a.method ?? 'card'] ?? ''}${a.cardLast4 ? ` ••${a.cardLast4}` : ''}` })}</Text>
        <Divider />
        {sent ? (
          <Banner tone="success" body={t('result.sent')} />
        ) : (
          <Stack gap={2}>
            <TextField label={t('checkout.receiptEmail')} value={email} onChangeText={setEmail} inputMode="email" autoComplete="email" ltr />
            <Button variant="secondary" label={t('result.sendReceipt')} loading={sending} disabled={!/^\S+@\S+\.\S+$/.test(email)}
              onPress={async () => { setSending(true); try { await api.sendReceipt(a.id, email); setSent(true); } finally { setSending(false); } }} />
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

function Review({ attempt }: { attempt: Attempt }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [done, setDone] = useState<null | { externalUrl: string | null }>(null);
  const [skipped, setSkipped] = useState(false);
  if (skipped) return null;
  if (done) {
    return (
      <Card>
        <Stack gap={3}>
          {done.externalUrl ? (
            <>
              <Text variant="body">{t('review.publicAsk')}</Text>
              <Button variant="secondary" label={t('review.publicCta')} onPress={() => void Linking.openURL(done.externalUrl!)} />
            </>
          ) : (
            <Text variant="body">{t('review.thanks')}</Text>
          )}
        </Stack>
      </Card>
    );
  }
  return (
    <Card>
      <Stack gap={3}>
        <Text variant="h3">{t('review.title')}</Text>
        <View role="radiogroup" aria-label={t('review.title')} style={{ flexDirection: 'row', gap: space[1] }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable key={n} role="radio" aria-checked={rating === n} aria-label={t('review.star', { n })} onPress={() => setRating(n)}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Star size={28} color={n <= rating ? c.highlight : c['border-input']} fill={n <= rating ? c.highlight : 'transparent'} />
            </Pressable>
          ))}
        </View>
        {rating > 0 && rating < 4 ? <TextField multiline label={t('review.commentLabel')} value={comment} onChangeText={setComment} /> : null}
        <Row gap={2}>
          <Button label={t('review.submit')} disabled={!rating} onPress={async () => setDone(await api.submitReview(attempt.id, rating, comment))} />
          <Button variant="ghost" label={t('review.skip')} onPress={() => setSkipped(true)} />
        </Row>
      </Stack>
    </Card>
  );
}

/** F6: a payment problem becomes a case with a reference the guest can quote. */
function ReportProblem({ attemptId }: { attemptId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<'charged_wrong' | 'charged_twice' | 'discount_missing' | 'other' | null>(null);
  const [text, setText] = useState('');
  const [ref, setRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (ref) return <Banner tone="success" body={t('report.sent', { ref })} />;
  if (!open) return <Button variant="ghost" testID="report-problem" label={t('report.title')} onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Stack gap={3}>
        <Text variant="h3">{t('report.title')}</Text>
        <ChoiceGrid label={t('report.title')} columns={2} value={reason} onChange={setReason}
          options={(['charged_wrong', 'charged_twice', 'discount_missing', 'other'] as const).map((r) => ({ value: r, label: t(`report.${r}`) }))} />
        <TextField multiline label={t('report.details')} value={text} onChangeText={setText} />
        <Button label={t('report.send')} testID="report-send" disabled={!reason} loading={busy}
          onPress={async () => { if (!reason) return; setBusy(true); try { setRef((await api.reportProblem(attemptId, reason, text)).caseRef); } finally { setBusy(false); } }} />
      </Stack>
    </Card>
  );
}
