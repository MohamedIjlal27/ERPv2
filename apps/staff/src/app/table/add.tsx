import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { newIdempotencyKey, orderableNow, PayError, priceLine } from '@app/core';
import { api, orders, type MenuItem } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Stack, Text, space, useTheme } from '@app/ui';
import { ErrorBox, Loading, Screen, useL, useLoad, useSession } from '@/features/kit';

/**
 * Bill builder: staff tap menu items onto a table's bill (opens one if needed). Lets a venue
 * without a POS run on this app alone. Items with required options get the first available choice.
 */
export default function AddItems() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const L = useL();
  const { c } = useTheme();
  const { locale, money, isRTL } = useI18n();
  const router = useRouter();
  const { session } = useSession();
  const menu = useLoad(() => api.getMenu(session?.venueId ?? ''), []);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [idem] = useState(newIdempotencyKey);
  const tx = (x: { en: string; ar?: string }) => (locale === 'ar' && x.ar ? x.ar : x.en);

  const defaults = (i: MenuItem) => i.groups.filter((g) => g.min > 0).flatMap((g) => g.modifiers.filter((m) => m.available).slice(0, g.min).map((m) => m.id));
  const items = (menu.data?.categories ?? []).flatMap((cat) => cat.items);
  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([itemId, n]) => {
    const item = items.find((i) => i.id === itemId)!;
    const p = priceLine(item, defaults(item), n);
    return { item, n, total: p.ok ? p.totalMinor : 0 };
  });
  const total = lines.reduce((s, l) => s + l.total, 0);

  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const o = await orders.placeOrder(String(id), lines.map((l) => ({ menuItemId: l.item.id, qty: l.n, modifierIds: defaults(l.item) })), 'later', idem);
      await orders.setOrderStatus(o.id, 'accepted').catch(() => undefined); // entered by staff = already accepted
      router.back();
    } catch (e) {
      setErr(e instanceof PayError && e.code === 'ITEM_UNAVAILABLE' ? L({ en: 'One of these items just sold out. Check and try again.', ar: 'نفد أحد هذه العناصر للتو. تحقق وحاول مرة أخرى.' }) : L({ en: "Couldn't add the items.", ar: 'تعذّرت إضافة العناصر.' }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={L({ en: 'Add to bill', ar: 'إضافة إلى الفاتورة' })}
      right={<Pressable role="button" aria-label={L({ en: 'Back', ar: 'رجوع' })} onPress={() => router.back()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><ArrowLeft color={c.text} size={22} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} /></Pressable>}
      footer={<Button full size="lg" testID="add-to-bill" disabled={!lines.length} loading={busy} label={lines.length ? `${L({ en: 'Add to bill', ar: 'أضف إلى الفاتورة' })} · ${money(total)}` : L({ en: 'Pick items', ar: 'اختر العناصر' })} onPress={() => void send()} />}>
      {err ? <Banner tone="danger" body={err} /> : null}
      {menu.error ? <ErrorBox code={menu.error} onRetry={menu.reload} /> : !menu.data ? <Loading rows={6} /> : (menu.data.categories.map((cat) => (
        <Stack key={cat.id} gap={2}>
          <Text variant="h3">{tx(cat.name)}</Text>
          {cat.items.map((i) => {
            const n = qty[i.id] ?? 0;
            return (
              <Card key={i.id} style={!orderableNow(i) ? { opacity: 0.5 } : n ? { borderColor: c.accent, borderWidth: 2 } : undefined}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text variant="body" weight="semibold">{tx(i.name)}</Text>
                    <Row gap={2}>
                      <AmountText minor={i.priceMinor} variant="caption" tone="text-muted" />
                      {!i.available ? <Pill tone="neutral" label={L({ en: 'Sold out', ar: 'نفد' })} /> : !orderableNow(i) ? <Pill tone="neutral" label={L({ en: 'Not now', ar: 'ليس الآن' })} /> : i.groups.some((g) => g.min > 0) ? <Text variant="caption" tone="text-muted">{L({ en: 'default options', ar: 'خيارات افتراضية' })}</Text> : null}
                    </Row>
                  </View>
                  {orderableNow(i) ? (
                    <Row gap={2}>
                      <Pressable role="button" aria-label={`${tx(i.name)} −1`} disabled={!n} onPress={() => setQty({ ...qty, [i.id]: Math.max(0, n - 1) })}
                        style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c['border-input'], alignItems: 'center', justifyContent: 'center', opacity: n ? 1 : 0.4 }}><Text variant="h3">−</Text></Pressable>
                      <Text variant="h3" style={{ minWidth: 24, textAlign: 'center' }}>{String(n)}</Text>
                      <Pressable role="button" testID={`add-${i.id}`} aria-label={`${tx(i.name)} +1`} onPress={() => setQty({ ...qty, [i.id]: Math.min(20, n + 1) })}
                        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}><Text variant="h3" tone="on-accent">+</Text></Pressable>
                    </Row>
                  ) : null}
                </Row>
              </Card>
            );
          })}
        </Stack>
      )))}
      <View style={{ height: space[4] }} />
    </Screen>
  );
}
