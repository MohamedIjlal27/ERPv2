import { useMemo, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { Check, X } from 'lucide-react-native';
import { nextOpening, orderableNow, priceLine } from '@app/core';
import type { I18nText, MenuItem } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Stack, Stepper, Text, TextField, radius, space, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { useCart } from '@/features/guest/Cart';

const ALLERGEN: Record<string, I18nText> = {
  gluten: { en: 'Gluten', ar: 'غلوتين' }, milk: { en: 'Milk', ar: 'حليب' }, eggs: { en: 'Eggs', ar: 'بيض' },
  nuts: { en: 'Nuts', ar: 'مكسرات' }, sesame: { en: 'Sesame', ar: 'سمسم' }, fish: { en: 'Fish', ar: 'سمك' },
};

/** S17 item detail with modifier selection, quantity, kitchen note and live price. */
export function ItemPicker({ item, onClose }: { item: MenuItem; onClose: () => void }) {
  const { t, locale, money } = useI18n();
  const { c } = useTheme();
  const cart = useCart();
  const tx = (x: I18nText) => (locale === 'ar' && x.ar ? x.ar : x.en);
  // preselect the first available option in required single-choice groups
  const [picked, setPicked] = useState<string[]>(() =>
    item.groups.filter((g) => g.min === 1 && g.max === 1).map((g) => g.modifiers.find((m) => m.available)?.id).filter((x): x is string => !!x));
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const priced = useMemo(() => priceLine(item, picked, qty), [item, picked, qty]);
  const orderable = orderableNow(item);
  const opens = !orderable && item.available ? nextOpening(item.schedule) : null;
  const groupErr = (gid: string) => {
    if (!tried || priced.ok) return null;
    const e = priced.errors.find((x) => 'groupId' in x && x.groupId === gid);
    if (!e) return null;
    return e.code === 'GROUP_MIN' ? t('menu.err.GROUP_MIN', { n: e.min }) : e.code === 'GROUP_MAX' ? t('menu.err.GROUP_MAX', { n: e.max }) : null;
  };

  const toggle = (gid: string, mid: string) => {
    const g = item.groups.find((x) => x.id === gid)!;
    setPicked((prev) => {
      if (g.max === 1) return [...prev.filter((id) => !g.modifiers.some((m) => m.id === id)), mid];
      if (prev.includes(mid)) return prev.filter((x) => x !== mid);
      const inGroup = prev.filter((id) => g.modifiers.some((m) => m.id === id)).length;
      return inGroup >= g.max ? prev : [...prev, mid];
    });
  };

  const add = () => {
    setTried(true);
    if (!priced.ok) return;
    const mods = item.groups.flatMap((g) => g.modifiers).filter((m) => picked.includes(m.id));
    cart.add({ menuItemId: item.id, name: item.name, modifierIds: picked, modifierNames: mods.map((m) => m.name), qty, unitMinor: priced.unitMinor, note });
    onClose();
  };

  return (
    <GuestShell
      showLang={false}
      footer={orderable ? (
        <Button size="lg" full testID="add-to-order" label={priced.ok ? t('menu.add', { amount: money(priced.totalMinor) }) : t('menu.addToOrder')} onPress={add} />
      ) : undefined}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="h1" style={{ flex: 1 }}>{tx(item.name)}</Text>
        <Pressable role="button" aria-label={t('common.close')} onPress={onClose} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <X color={c.text} size={24} />
        </Pressable>
      </Row>
      <AmountText minor={item.priceMinor} variant="h2" />
      {!item.available ? <Pill tone="neutral" label={t('menu.soldOut')} /> : null}
      {opens ? <Banner tone="info" body={t('menu.availableFrom', { when: whenText(opens, t, locale) })} /> : null}
      {item.photoUrl ? <Image source={{ uri: item.photoUrl }} accessibilityLabel={t('menu.photoAlt', { name: tx(item.name) })} resizeMode="cover" style={{ width: '100%', height: 200, borderRadius: radius.lg, backgroundColor: c['surface-2'] }} /> : null}
      <Text variant="body" tone="text-muted">{tx(item.description)}</Text>
      {item.allergens.length ? <Row gap={2} style={{ flexWrap: 'wrap' }}>{item.allergens.map((a) => <Pill key={a} tone="warning" label={tx(ALLERGEN[a] ?? { en: a })} />)}</Row> : null}
      <Banner tone="info" body={t('menu.allergensNote')} />
      {item.groups.map((g) => {
        const err = groupErr(g.id);
        return (
          <Card key={g.id} style={err ? { borderColor: c.danger, borderWidth: 2 } : undefined}>
            <Stack gap={2}>
              <Text variant="h3">{tx(g.name)}</Text>
              <Text variant="caption" tone={err ? 'danger' : 'text-muted'}>{err ?? (g.min > 0 ? t('menu.required', { n: g.max }) : t('menu.upTo', { n: g.max }))}</Text>
              <View role={g.max === 1 ? 'radiogroup' : 'group'} aria-label={tx(g.name)} style={{ gap: space[1] }}>
                {g.modifiers.map((m) => {
                  const on = picked.includes(m.id);
                  return (
                    <Pressable key={m.id} role={g.max === 1 ? 'radio' : 'checkbox'} aria-checked={on} aria-disabled={!m.available || undefined} disabled={!m.available || !orderable}
                      onPress={() => toggle(g.id, m.id)}
                      style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[2], borderRadius: radius.md, backgroundColor: on ? c['accent-soft'] : 'transparent', opacity: m.available ? 1 : 0.5 }}>
                      <View style={{ width: 22, height: 22, borderRadius: g.max === 1 ? 11 : 4, borderWidth: 2, borderColor: on ? c.accent : c['border-input'], backgroundColor: on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                        {on ? <Check size={14} color={c['on-accent']} /> : null}
                      </View>
                      <Text variant="body" style={{ flex: 1 }}>{tx(m.name)}</Text>
                      {!m.available ? <Pill tone="neutral" label={t('menu.soldOut')} /> : m.priceDeltaMinor ? <Text variant="label" tone="text-muted">{`+${money(m.priceDeltaMinor)}`}</Text> : null}
                    </Pressable>
                  );
                })}
              </View>
            </Stack>
          </Card>
        );
      })}
      {orderable ? (
        <>
          <Card><Stepper label={t('menu.qty')} value={qty} min={1} max={20} onChange={setQty} /></Card>
          <TextField label={t('menu.note')} value={note} onChangeText={setNote} multiline />
        </>
      ) : null}
      {cart.count ? <Text variant="caption" tone="text-muted" align="center">{t('menu.viewOrder', { count: cart.count })}</Text> : null}
    </GuestShell>
  );
}

const DAYS = [{ en: 'Sun', ar: 'الأحد' }, { en: 'Mon', ar: 'الاثنين' }, { en: 'Tue', ar: 'الثلاثاء' }, { en: 'Wed', ar: 'الأربعاء' }, { en: 'Thu', ar: 'الخميس' }, { en: 'Fri', ar: 'الجمعة' }, { en: 'Sat', ar: 'السبت' }];
/** "from 07:00 today" / "Fri from 09:00" for an item that opens later. */
export function whenText(o: { day: number; from: string; today: boolean }, t: (k: never, p?: never) => string, locale: 'en' | 'ar'): string {
  const tt = t as unknown as (k: string, p?: Record<string, string>) => string;
  return o.today ? tt('menu.availableToday', { time: o.from }) : tt('menu.availableDay', { day: DAYS[o.day]![locale], time: o.from });
}
