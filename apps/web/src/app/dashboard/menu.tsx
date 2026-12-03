import { useState } from 'react';
import { Switch, View } from 'react-native';
import { can, minorToInput, parseAmountToMinor, activeCurrency } from '@app/core';
import { api, dashboard, type MenuItem } from '@app/api';
import { AmountText, Banner, Button, Card, Row, Stack, Text, TextField, useTheme } from '@app/ui';
import { DashShell, LoadState, useL, useLoad, useSession } from '@/features/dashboard/kit';

/** S54 menu manager: availability (86) for waiters+, price edits for managers+. Changes reach guests live. */
export default function MenuManager() {
  const L = useL();
  const { session } = useSession();
  const s = useLoad(() => api.getMenu(session?.venueId ?? ''), []);
  const canPrice = can(session?.role, 'menu.manage');

  return (
    <DashShell title={{ en: 'Menu', ar: 'القائمة' }} requires="menu.toggle_availability">
      <Stack gap={3}>
        <Banner tone="info" body={L({ en: 'Turning an item off shows it as sold out to guests within seconds. Full menu editing (new items, modifiers, schedules, photos) comes in the next milestone.', ar: 'عند إيقاف عنصر يظهر للضيوف كنفد خلال ثوانٍ. التحرير الكامل للقائمة (عناصر جديدة، إضافات، جداول، صور) في المرحلة القادمة.' })} />
        <LoadState state={s} rows={8}>
          <Stack gap={4}>
            {(s.data?.categories ?? []).map((cat) => (
              <Stack key={cat.id} gap={2}>
                <Text variant="h2">{L({ en: cat.name.en, ar: cat.name.ar ?? cat.name.en })}</Text>
                {cat.items.map((i) => <ItemRow key={i.id} item={i} canPrice={canPrice} />)}
              </Stack>
            ))}
          </Stack>
        </LoadState>
      </Stack>
    </DashShell>
  );
}

function ItemRow({ item, canPrice }: { item: MenuItem; canPrice: boolean }) {
  const L = useL();
  const { c } = useTheme();
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(minorToInput(item.priceMinor));
  const parsed = parseAmountToMinor(price);
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Text variant="body" weight="semibold">{L({ en: item.name.en, ar: item.name.ar ?? item.name.en })}</Text>
          {editing ? (
            <Row gap={2} style={{ alignItems: 'flex-end', marginTop: 8 }}>
              <View style={{ width: 140 }}><TextField ltr inputMode="decimal" label={`${L({ en: 'Price', ar: 'السعر' })} (${activeCurrency()})`} value={price} onChangeText={setPrice} error={parsed === null ? '!' : null} /></View>
              <Button size="sm" label={L({ en: 'Save', ar: 'حفظ' })} disabled={parsed === null} onPress={() => { if (parsed !== null) void dashboard.setItemPrice(item.id, parsed).then(() => setEditing(false)); }} />
              <Button size="sm" variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => { setPrice(minorToInput(item.priceMinor)); setEditing(false); }} />
            </Row>
          ) : (
            <Row gap={2}>
              <AmountText minor={item.priceMinor} variant="label" tone="text-muted" />
              {canPrice ? <Button size="sm" variant="ghost" label={L({ en: 'Edit price', ar: 'تعديل السعر' })} onPress={() => setEditing(true)} /> : null}
            </Row>
          )}
        </View>
        <Row gap={2}>
          <Text variant="label" tone={item.available ? 'success' : 'text-muted'}>{item.available ? L({ en: 'Available', ar: 'متوفر' }) : L({ en: 'Sold out', ar: 'نفد' })}</Text>
          <Switch
            value={item.available}
            onValueChange={(v) => void dashboard.setItemAvailable(item.id, v)}
            trackColor={{ true: c.accent, false: c['border-input'] }}
            accessibilityLabel={L({ en: `${item.name.en} available`, ar: `${item.name.ar ?? item.name.en} متوفر` })}
          />
        </Row>
      </Row>
    </Card>
  );
}
