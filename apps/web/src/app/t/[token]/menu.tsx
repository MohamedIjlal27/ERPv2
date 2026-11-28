import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { BookOpen, X } from 'lucide-react-native';
import { PayError } from '@app/core';
import { api, type I18nText, type Menu, type MenuItem } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Skeleton, StateView, Stack, Text, TextField, radius, space, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { useGuest } from '@/features/guest/GuestContext';

const ALLERGEN: Record<string, I18nText> = {
  gluten: { en: 'Gluten', ar: 'غلوتين' }, milk: { en: 'Milk', ar: 'حليب' }, eggs: { en: 'Eggs', ar: 'بيض' },
  nuts: { en: 'Nuts', ar: 'مكسرات' }, sesame: { en: 'Sesame', ar: 'سمسم' }, fish: { en: 'Fish', ar: 'سمك' },
};
const TAG: Record<string, I18nText> = { vegan: { en: 'Vegan', ar: 'نباتي صرف' }, vegetarian: { en: 'Vegetarian', ar: 'نباتي' } };

/** S16 menu home + S17 item detail (read-only). Ordering (S18/S19) arrives in milestone M5. */
export default function MenuScreen() {
  const g = useGuest();
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [open, setOpen] = useState<MenuItem | null>(null);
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
      .map((cat) => ({ ...cat, items: cat.items.filter((i) => !needle || [i.name.en, i.name.ar ?? '', i.description.en, i.description.ar ?? ''].some((s) => s.toLowerCase().includes(needle))) }))
      .filter((cat) => cat.items.length);
  }, [menu, q, active]);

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

  if (open) {
    return (
      <GuestShell showLang={false}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="h1" style={{ flex: 1 }}>{tx(open.name)}</Text>
          <Pressable role="button" aria-label={t('common.close')} onPress={() => setOpen(null)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <X color={c.text} size={24} />
          </Pressable>
        </Row>
        <AmountText minor={open.priceMinor} variant="h2" />
        {!open.available ? <Pill tone="neutral" label={t('menu.soldOut')} /> : null}
        <Text variant="body" tone="text-muted">{tx(open.description)}</Text>
        {open.allergens.length ? (
          <Row gap={2} style={{ flexWrap: 'wrap' }}>{open.allergens.map((a) => <Pill key={a} tone="warning" label={tx(ALLERGEN[a] ?? { en: a })} />)}</Row>
        ) : null}
        <Banner tone="info" body={t('menu.allergensNote')} />
        {open.groups.map((gr) => (
          <Card key={gr.id}>
            <Stack gap={2}>
              <Text variant="h3">{tx(gr.name)}</Text>
              <Text variant="caption" tone="text-muted">{gr.min > 0 ? t('menu.required', { n: gr.max }) : t('menu.upTo', { n: gr.max })}</Text>
              {gr.modifiers.map((m) => (
                <Row key={m.id} style={{ justifyContent: 'space-between', opacity: m.available ? 1 : 0.5 }}>
                  <Text variant="body">{tx(m.name)}</Text>
                  {!m.available ? <Pill tone="neutral" label={t('menu.soldOut')} /> : m.priceDeltaMinor ? <AmountText minor={m.priceDeltaMinor} variant="label" tone="text-muted" /> : null}
                </Row>
              ))}
            </Stack>
          </Card>
        ))}
        <Button variant="secondary" label={t('common.back')} onPress={() => setOpen(null)} />
      </GuestShell>
    );
  }

  return (
    <GuestShell title={t('menu.title')} subtitle={g.ctx ? tx(g.ctx.venue.name) : undefined}>
      <TextField label={t('menu.search')} value={q} onChangeText={setQ} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
        {[{ id: '', name: { en: 'All', ar: 'الكل' } }, ...menu.categories].map((cat) => {
          const selected = (active ?? '') === cat.id;
          return (
            <Pressable key={cat.id || 'all'} role="tab" aria-selected={selected} onPress={() => setActive(cat.id || null)}
              style={{ minHeight: 44, paddingHorizontal: space[4], borderRadius: radius.pill, justifyContent: 'center', backgroundColor: selected ? c.accent : c['surface-2'] }}>
              <Text variant="label" weight="semibold" tone={selected ? 'on-accent' : 'text'}>{tx(cat.name)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {filtered.length === 0 ? <Text variant="body" tone="text-muted">{t('menu.noResults', { q })}</Text> : null}
      {filtered.map((cat) => (
        <Stack key={cat.id} gap={2}>
          <Text variant="h2">{tx(cat.name)}</Text>
          {cat.items.map((i) => (
            <Pressable key={i.id} role="button" aria-label={tx(i.name)} onPress={() => setOpen(i)}>
              <Card style={!i.available ? { opacity: 0.6 } : undefined}>
                <Row style={{ alignItems: 'flex-start' }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="h3">{tx(i.name)}</Text>
                    <Text variant="label" weight="regular" tone="text-muted" numberOfLines={2}>{tx(i.description)}</Text>
                    <Row gap={2} style={{ flexWrap: 'wrap', marginTop: 4 }}>
                      {i.tags.map((tg) => <Pill key={tg} tone="success" label={tx(TAG[tg] ?? { en: tg })} />)}
                      {!i.available ? <Pill tone="neutral" label={t('menu.soldOut')} /> : null}
                    </Row>
                  </View>
                  <AmountText minor={i.priceMinor} weight="semibold" />
                </Row>
              </Card>
            </Pressable>
          ))}
        </Stack>
      ))}
      <Text variant="caption" tone="text-muted">{t('menu.allergensNote')}</Text>
    </GuestShell>
  );
}
