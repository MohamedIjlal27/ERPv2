import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarX2, CheckCircle2, Link2Off } from 'lucide-react-native';
import { newIdempotencyKey, parseAmountToMinor, PayError } from '@app/core';
import { activeCurrency } from '@app/core';
import { api, type PaymentLinkPublic, type PayMethod } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Skeleton, StateView, Stack, Text, TextField, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { useOnline } from '@/features/useOnline';

export async function generateStaticParams(): Promise<{ code: string }[]> {
  return ['cater-0412', 'deposit-terrace', 'event-old', 'paid-done'].map((code) => ({ code }));
}

/** S21 payment link (fixed or open amount) with expired / paid / cancelled / not found states. */
export default function PaymentLinkScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { t, money, locale } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const online = useOnline();
  const [link, setLink] = useState<PaymentLinkPublic | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [amountText, setAmountText] = useState('');
  const [busy, setBusy] = useState<PayMethod | null>(null);
  const [payErr, setPayErr] = useState<string | null>(null);
  const [idem] = useState(newIdempotencyKey);

  useEffect(() => {
    api.getLink(String(code)).then(setLink).catch((e: unknown) => setErr(e instanceof PayError ? e.code : 'UNKNOWN'));
  }, [code]);

  if (err) {
    return <GuestShell><StateView tone="danger" icon={<Link2Off color={c.danger} size={24} />} title={t('link.notFound.title')} code={err} /></GuestShell>;
  }
  if (!link) {
    return <GuestShell><Stack gap={3} aria-busy><Skeleton height={28} width="60%" /><Skeleton height={120} /></Stack></GuestShell>;
  }
  const venueName = locale === 'ar' && link.venue.name.ar ? link.venue.name.ar : link.venue.name.en;
  if (link.status === 'expired') {
    return <GuestShell><StateView tone="danger" icon={<CalendarX2 color={c.danger} size={24} />} title={t('link.expired.title')} body={t('link.expired.body', { venue: venueName })} /></GuestShell>;
  }
  if (link.status === 'paid') {
    return <GuestShell><StateView tone="success" icon={<CheckCircle2 color={c.success} size={24} />} title={t('link.paid.title')} /></GuestShell>;
  }
  if (link.status === 'cancelled') {
    return <GuestShell><StateView tone="danger" icon={<Link2Off color={c.danger} size={24} />} title={t('link.cancelled.title')} body={t('link.expired.body', { venue: venueName })} /></GuestShell>;
  }

  const open = link.amountMinor === null;
  const amount = open ? parseAmountToMinor(amountText) : link.amountMinor;
  const amountErr = open && amountText && amount === null ? t('split.err.INVALID_AMOUNT')
    : open && amount !== null && link.minAmountMinor !== null && amount < link.minAmountMinor ? t('split.err.BELOW_MINIMUM', { amount: money(link.minAmountMinor) }) : null;
  const ready = online && amount !== null && !amountErr && name.trim().length > 1 && phone.replace(/\D/g, '').length >= 7;
  const expires = new Intl.DateTimeFormat(`${locale}-AE`, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dubai' }).format(new Date(link.expiresAt));

  const pay = async (method: PayMethod) => {
    if (!ready || amount === null) return;
    setBusy(method);
    setPayErr(null);
    try {
      const a = await api.reserveLink(link.code, amount, { name, phone }, idem);
      const { redirectUrl } = await api.startPayment(a.id, method, `/l/${link.code}/done`);
      if (redirectUrl.startsWith('/')) router.push(redirectUrl as never);
      else if (Platform.OS === 'web') window.location.assign(redirectUrl);
    } catch (e) {
      const code2 = e instanceof PayError ? e.code : 'PSP_ERROR';
      setPayErr(code2 === 'LINK_EXPIRED' ? t('link.expired.title') : code2 === 'LINK_PAID' ? t('link.paid.title') : t('error.generic.body'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <GuestShell title={t('link.title')} subtitle={t('link.from', { venue: venueName })}>
      <Card>
        <Stack gap={2}>
          <Text variant="h2">{link.title}</Text>
          {link.description ? <Text variant="body" tone="text-muted">{link.description}</Text> : null}
          {open ? <Text variant="label" tone="text-muted">{t('link.youChoose')}</Text> : <AmountText minor={link.amountMinor ?? 0} variant="display" />}
          <Text variant="caption" tone="text-muted">{t('link.due', { date: expires })}</Text>
        </Stack>
      </Card>
      {open ? (
        <TextField big ltr inputMode="decimal" label={t('split.amountLabel', { currency: activeCurrency() })} value={amountText} onChangeText={setAmountText} error={amountErr}
          hint={link.minAmountMinor ? t('split.err.BELOW_MINIMUM', { amount: money(link.minAmountMinor) }) : undefined} />
      ) : null}
      <TextField label={t('link.name')} value={name} onChangeText={setName} autoComplete="name" />
      <TextField label={t('link.phone')} value={phone} onChangeText={setPhone} inputMode="tel" autoComplete="tel" ltr />
      {payErr ? <Banner tone="danger" body={payErr} /> : null}
      {!online ? <Banner tone="offline" body={t('checkout.offline')} /> : null}
      <Stack gap={2}>
        <Button size="lg" full variant="secondary" label={t('checkout.applePay')} disabled={!ready || !!busy} loading={busy === 'apple_pay'} onPress={() => void pay('apple_pay')} />
        <Button size="lg" full label={amount ? `${t('checkout.payCard')} · ${money(amount)}` : t('checkout.payCard')} disabled={!ready || !!busy} loading={busy === 'card'} onPress={() => void pay('card')} />
      </Stack>
      <Text variant="caption" tone="text-muted">{t('checkout.secureNote')}</Text>
    </GuestShell>
  );
}
