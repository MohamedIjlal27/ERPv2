import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { BookOpen, X } from 'lucide-react-native';
import { DIET_ALLERGENS, DIET_TAGS, matchesDiet, nextOpening, orderableNow, PayError } from '@app/core';
import { api, type I18nText, type Menu, type MenuItem } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Skeleton, StateView, Stack, Text, TextField, radius, space, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { ItemPicker, whenText } from '@/components/ItemPicker';
import { useCart } from '@/features/guest/Cart';
import { useRouter } from 'expo-router';
import { useGuest } from '@/features/guest/GuestContext';

const ALLERGEN: Record<string, I18nText> = {
  gluten: { en: 'Gluten', ar: 'غلوتين' }, milk: { en: 'Milk', ar: 'حليب' }, eggs: { en: 'Eggs', ar: 'بيض' },
  nuts: { en: 'Nuts', ar: 'مكسرات' }, sesame: { en: 'Sesame', ar: 'سمسم' }, fish: { en: 'Fish', ar: 'سمك' },
};
const TAG: Record<string, I18nText> = { vegan: { en: 'Vegan', ar: 'نباتي صرف' }, vegetarian: { en: 'Vegetarian', ar: 'نباتي' } };

/** S16 menu home + S17 item detail (read-only). Ordering (S18/S19) arrives in milestone M5. */
export default function MenuScreen() {
  const g = useGuest();
  const { t, locale, money } = useI18n();
  const { c } = useTheme();
  const cart = useCart();
  const router = useRouter();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [open, setOpen] = useState<MenuItem | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [avoid, setAvoid] = useState<string[]>([]);
  const tx = (x: I18nText) => (locale === 'ar' && x.ar ? x.ar : x.en);

  const load = () => {
    if (!g.ctx) return;
    setErr(null);
    api.getMenu(g.ctx.venue.id).then(setMenu).catch((e: unknown) => setErr(e instanceof PayError ? e.code : 'UNKNOWN'));
  };
  useEffect(load, [g.ctx]);
  // live: sold-out / price changes from the dashboard reach open menus (Realtime in Supabase)
  useEffect(() => {
    if (!g.ctx) return;
    return api.subscribeTable(g.ctx.table.id, () => {
      if (g.ctx) api.getMenu(g.ctx.venue.id).then(setMenu).catch(() => undefined);
    });
  }, [g.ctx]);

  const filtered = useMemo(() => {
    if (!menu) return [];
    const needle = q.trim().toLowerCase();
    return menu.categories
      .filter((cat) => !active || cat.id === active || needle)
      .map((cat) => ({ ...cat, items: cat.items.filter((i) => matchesDiet(i, { tags, avoid }) && (!needle || [i.name.en, i.name.ar ?? '', i.description.en, i.description.ar ?? ''].some((s) => s.toLowerCase().includes(needle)))) }))
      .filter((cat) => cat.items.length);
  }, [menu, q, active, tags, avoid]);

  if (err) {
    return (
      <GuestShell title={t('menu.title')}>
        <StateView tone="danger" icon={<BookOpen color={c.danger} size={24} />} title={t('error.generic.title')} body={t('bill.error.body')} code={err}
          action={<Button variant="secondary" label={t('common.retry')} onPress={load} />} />
      </GuestShell>
    );
  }
  if (!menu) {
    return (
      <GuestShell title={t('menu.title')}>
        <Stack gap={3} aria-busy>{[0, 1, 2, 3, 4].map((k) => <Skeleton key={k} height={72} />)}</Stack>
      </GuestShell>
    );
  }
  if (!menu.categories.length) {
    return <GuestShell title={t('menu.title')}><StateView icon={<BookOpen color={c.accent} size={24} />} title={t('menu.empty.title')} body={t('menu.empty.body')} /></GuestShell>;
  }

  if (open) return <ItemPicker item={open} onClose={() => setOpen(null)} />;

  return (
    <GuestShell
      title={t('menu.title')}
      subtitle={g.ctx ? tx(g.ctx.venue.name) : undefined}
      hero={g.ctx?.venue.branding ? { tagline: g.ctx.venue.branding.tagline ? tx(g.ctx.venue.branding.tagline) : null, coverUrl: g.ctx.venue.branding.coverUrl, logoUrl: g.ctx.venue.branding.logoUrl, name: tx(g.ctx.venue.name) } : undefined}
      footer={cart.count ? (
        <Button size="lg" full testID="view-order" label={`${t('menu.viewOrder', { count: cart.count })} · ${money(cart.totalMinor)}`} onPress={() => router.push(`/t/${g.token}/cart`)} />
      ) : undefined}
    >
      <TextField label={t('menu.search')} value={q} onChangeText={setQ} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
        <View role="tablist" aria-label={t('menu.categories')} style={{ flexDirection: 'row', gap: space[2] }}>
        {[{ id: '', name: { en: 'All', ar: 'الكل' } }, ...menu.categories].map((cat) => {
          const selected = (active ?? '') === cat.id;
          return (
            <Pressable key={cat.id || 'all'} role="tab" aria-selected={selected} onPress={() => setActive(cat.id || null)}
              style={{ minHeight: 44, paddingHorizontal: space[4], borderRadius: radius.pill, justifyContent: 'center', backgroundColor: selected ? c.accent : c['surface-2'] }}>
              <Text variant="label" weight="semibold" tone={selected ? 'on-accent' : 'text'}>{tx(cat.name)}</Text>
            </Pressable>
          );
        })}
        </View>
      </ScrollView>
      <View role="group" aria-label={t('menu.filter')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {DIET_TAGS.map((tg) => {
          const on = tags.includes(tg);
          return (
            <Pressable key={tg} role="button" aria-pressed={on} onPress={() => setTags((x) => (on ? x.filter((y) => y !== tg) : [...x, tg]))}
              style={{ minHeight: 44, paddingHorizontal: space[3], borderRadius: radius.pill, justifyContent: 'center', borderWidth: 1, borderColor: on ? c.accent : c['border-input'], backgroundColor: on ? c['accent-soft'] : c.surface }}>
              <Text variant="label" weight="semibold" tone={on ? 'on-accent-soft' : 'text'}>{tx(TAG[tg]!)}</Text>
            </Pressable>
          );
        })}
        {DIET_ALLERGENS.map((a) => {
          const on = avoid.includes(a);
          return (
            <Pressable key={a} role="button" aria-pressed={on} onPress={() => setAvoid((x) => (on ? x.filter((y) => y !== a) : [...x, a]))}
              style={{ minHeight: 44, paddingHorizontal: space[3], borderRadius: radius.pill, justifyContent: 'center', borderWidth: 1, borderColor: on ? c.accent : c['border-input'], backgroundColor: on ? c['accent-soft'] : c.surface }}>
              <Text variant="label" weight="semibold" tone={on ? 'on-accent-soft' : 'text'}>{t('menu.filter.avoid', { name: tx(ALLERGEN[a]!) })}</Text>
            </Pressable>
          );
        })}
        {tags.length || avoid.length ? <Button size="sm" variant="ghost" label={t('menu.filter.clear')} onPress={() => { setTags([]); setAvoid([]); }} /> : null}
      </View>
      {tags.length || avoid.length ? <Text variant="caption" tone="text-muted">{t('menu.filter.note')}</Text> : null}
      {filtered.length === 0 ? <Text variant="body" tone="text-muted">{t('menu.noResults', { q })}</Text> : null}
      {filtered.map((cat) => (
        <Stack key={cat.id} gap={2}>
          <Text variant="h2">{tx(cat.name)}</Text>
          {cat.items.map((i) => {
            const now = orderableNow(i);
            const opens = !now && i.available ? nextOpening(i.schedule) : null;
            return (
              <Pressable key={i.id} role="button" onPress={() => setOpen(i)}>
                <Card style={!now ? { backgroundColor: c['surface-2'] } : undefined}>
                  <Row style={{ alignItems: 'flex-start' }}>
                    {i.photoUrl ? <Image source={{ uri: i.photoUrl }} accessibilityLabel={t('menu.photoAlt', { name: tx(i.name) })} resizeMode="cover" style={{ width: 72, height: 72, borderRadius: radius.md, backgroundColor: c['surface-2'] }} /> : null}
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="h3">{tx(i.name)}</Text>
                      <Text variant="label" weight="regular" tone="text-muted" numberOfLines={2}>{tx(i.description)}</Text>
                      <Row gap={2} style={{ flexWrap: 'wrap', marginTop: 4 }}>
                        {i.tags.map((tg) => <Pill key={tg} tone="success" label={tx(TAG[tg] ?? { en: tg })} />)}
                        {!i.available ? <Pill tone="neutral" label={t('menu.soldOut')} /> : null}
                        {opens ? <Pill tone="neutral" label={t('menu.availableFrom', { when: whenText(opens, t as never, locale) })} /> : null}
                      </Row>
                    </View>
                    <AmountText minor={i.priceMinor} weight="semibold" />
                  </Row>
                </Card>
              </Pressable>
            );
          })}
        </Stack>
      ))}
      <Text variant="caption" tone="text-muted">{t('menu.allergensNote')}</Text>
    </GuestShell>
  );
}
