import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ShoppingBag } from 'lucide-react-native';
import { newIdempotencyKey, PayError, priceLine } from '@app/core';
import { api, orders, type I18nText } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Divider, Row, StateView, Stack, Stepper, Text, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { useCart } from '@/features/guest/Cart';
import { useGuest } from '@/features/guest/GuestContext';

/** S18 cart: edit, revalidate against the live menu, then order and pay now / pay later. */
export default function CartScreen() {
  const g = useGuest();
  const cart = useCart();
  const router = useRouter();
  const { t, locale, money } = useI18n();
  const { c } = useTheme();
  const tx = (x: I18nText) => (locale === 'ar' && x.ar ? x.ar : x.en);
  const [removed, setRemoved] = useState<string[]>([]);
  const [busy, setBusy] = useState<'now' | 'later' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [idem, setIdem] = useState(newIdempotencyKey);

  // Revalidate against the live menu: drop lines that sold out, refresh prices.
  const revalidate = async () => {
    if (!g.ctx || !cart.lines.length) return true;
    const menu = await api.getMenu(g.ctx.venue.id);
    const items = menu.categories.flatMap((x) => x.items);
    const gone: string[] = [];
    const next = cart.lines.flatMap((l) => {
      const item = items.find((i) => i.id === l.menuItemId);
      const r = item ? priceLine(item, l.modifierIds, l.qty) : null;
      if (!item || !r || !r.ok) { gone.push(tx(l.name)); return []; }
      return [{ ...l, unitMinor: r.unitMinor }];
    });
    if (gone.length || next.some((l, i) => l.unitMinor !== cart.lines[i]?.unitMinor)) cart.replace(next);
    setRemoved(gone);
    return gone.length === 0;
  };
  useEffect(() => { void revalidate(); /* on open */ }, [g.ctx]); // eslint-disable-line react-hooks/exhaustive-deps

  const place = async (payMode: 'now' | 'later') => {
    if (!g.ctx) return;
    setBusy(payMode);
    setErr(null);
    try {
      if (!(await revalidate())) return;
      const order = await orders.placeOrder(g.ctx.table.id, cart.lines.map((l) => ({ menuItemId: l.menuItemId, qty: l.qty, modifierIds: l.modifierIds, note: l.note })), payMode, idem);
      cart.clear();
      setIdem(newIdempotencyKey());
      router.replace(payMode === 'now' ? `/t/${g.token}/pay?order=${order.id}` : `/t/${g.token}/order?id=${order.id}`);
    } catch (e) {
      const code = e instanceof PayError ? e.code : 'UNKNOWN';
      setErr(code === 'OFFLINE' ? t('checkout.offline') : code === 'ITEM_UNAVAILABLE' ? t('cart.unavailable') : t('error.generic.body'));
      if (code === 'ITEM_UNAVAILABLE') void revalidate();
    } finally {
      setBusy(null);
    }
  };

  if (!cart.lines.length) {
    return (
      <GuestShell title={t('cart.title')}>
        {removed.map((n) => <Banner key={n} tone="warning" body={t('cart.itemGone', { name: n })} />)}
        <StateView icon={<ShoppingBag color={c.accent} size={24} />} title={t('cart.empty')} action={<Button variant="secondary" label={t('landing.viewMenu')} onPress={() => router.replace(`/t/${g.token}/menu`)} />} />
      </GuestShell>
    );
  }

  return (
    <GuestShell
      title={t('cart.title')}
      subtitle={g.ctx ? t('landing.table', { label: g.ctx.table.label }) : undefined}
      footer={
        <Stack gap={2}>
          <Button size="lg" full testID="order-pay-now" label={`${t('cart.payNow')} · ${money(cart.totalMinor)}`} loading={busy === 'now'} disabled={!!busy || !g.online} onPress={() => void place('now')} />
          <Button size="lg" full variant="secondary" testID="order-pay-later" label={t('cart.payLater')} loading={busy === 'later'} disabled={!!busy || !g.online} onPress={() => void place('later')} />
        </Stack>
      }
    >
      {removed.map((n) => <Banner key={n} tone="warning" body={t('cart.itemGone', { name: n })} />)}
      {err ? <Banner tone="danger" body={err} /> : null}
      <Card>
        <Stack gap={3}>
          {cart.lines.map((l) => (
            <Stack key={l.key} gap={2}>
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="body" weight="semibold">{tx(l.name)}</Text>
                  {l.modifierNames.length ? <Text variant="caption" tone="text-muted">{l.modifierNames.map(tx).join(', ')}</Text> : null}
                  {l.note ? <Text variant="caption" tone="text-muted">{`“${l.note}”`}</Text> : null}
                </View>
                <AmountText minor={l.unitMinor * l.qty} weight="semibold" />
              </Row>
              <Stepper label={t('menu.qty')} value={l.qty} min={0} max={20} onChange={(n) => cart.setQty(l.key, n)} />
              <Divider />
            </Stack>
          ))}
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="h3">{t('bill.subtotal')}</Text>
            <AmountText minor={cart.totalMinor} variant="h2" />
          </Row>
          <Text variant="caption" tone="text-muted">{t('cart.chargesNote')}</Text>
        </Stack>
      </Card>
      <Text variant="caption" tone="text-muted">{`${t('cart.payNowHint')} ${t('cart.payLaterHint')}`}</Text>
    </GuestShell>
  );
}
