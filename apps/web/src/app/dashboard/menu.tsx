import { useState } from 'react';
import { Switch, View } from 'react-native';
import { can, minorToInput, parseAmountToMinor, activeCurrency, validateMenuItem, validateSchedule, validAccent, type MenuSchedule, type MenuItemDraft } from '@app/core';
import { dashboard, type MenuCategory, type MenuItem } from '@app/api';
import { AmountText, Banner, Button, Card, Pill, Row, Stack, Text, TextField, useTheme } from '@app/ui';
import { DashShell, LoadState, useL, useLoad, useSession } from '@/features/dashboard/kit';
import { Overlay } from '@/features/pos/kit';

const DAY_NAMES = [{ en: 'Sun', ar: 'أحد' }, { en: 'Mon', ar: 'اثنين' }, { en: 'Tue', ar: 'ثلاثاء' }, { en: 'Wed', ar: 'أربعاء' }, { en: 'Thu', ar: 'خميس' }, { en: 'Fri', ar: 'جمعة' }, { en: 'Sat', ar: 'سبت' }];
const ERRORS: Record<string, { en: string; ar: string }> = {
  NAME: { en: 'Give it a name (2 characters or more).', ar: 'أدخل اسمًا (حرفان على الأقل).' },
  PRICE: { en: 'Enter a valid price.', ar: 'أدخل سعرًا صحيحًا.' },
  PHOTO_URL: { en: 'The photo link must start with https://', ar: 'يجب أن يبدأ رابط الصورة بـ https://' },
  SCHEDULE: { en: 'Check the times: pick days and a start that differs from the end.', ar: 'تحقق من الأوقات: اختر أيامًا ووقت بداية مختلفًا عن النهاية.' },
  GROUP_NAME: { en: 'Every option group needs a name.', ar: 'كل مجموعة خيارات تحتاج اسمًا.' },
  GROUP_RANGE: { en: 'Required picks cannot be more than the maximum, or the number of options.', ar: 'لا يمكن أن يتجاوز الحد الأدنى الحد الأقصى أو عدد الخيارات.' },
  MODIFIER_NAME: { en: 'Every option needs a name.', ar: 'كل خيار يحتاج اسمًا.' },
  MODIFIER_PRICE: { en: 'Option prices must be valid.', ar: 'أسعار الخيارات يجب أن تكون صحيحة.' },
  GROUP_EMPTY: { en: 'An option group needs at least one option.', ar: 'مجموعة الخيارات تحتاج خيارًا واحدًا على الأقل.' },
  CATEGORY_NOT_EMPTY: { en: 'Move or delete the items first.', ar: 'انقل العناصر أو احذفها أولًا.' },
};

/** S54 menu manager: items, option groups, photos, time windows, "goes well with" suggestions, venue look. Changes reach guests live. */
export default function MenuManager() {
  const L = useL();
  const { session } = useSession();
  const s = useLoad(() => dashboard.menuAdmin(), [session?.venueId]);
  const canEdit = can(session?.role, 'menu.manage');
  const [editing, setEditing] = useState<{ categoryId: string; item: MenuItem | null } | null>(null);
  const [catEdit, setCatEdit] = useState<MenuCategory | 'new' | null>(null);
  const [look, setLook] = useState(false);
  const all = (s.data?.categories ?? []).flatMap((c) => c.items);
  const done = () => { setEditing(null); setCatEdit(null); setLook(false); s.reload(); };

  return (
    <DashShell
      title={{ en: 'Menu', ar: 'القائمة' }}
      requires="menu.toggle_availability"
      action={canEdit ? (
        <Row gap={2}>
          <Button size="sm" variant="secondary" label={L({ en: 'Venue look', ar: 'مظهر المكان' })} onPress={() => setLook(true)} />
          <Button size="sm" variant="secondary" label={L({ en: 'New category', ar: 'قسم جديد' })} onPress={() => setCatEdit('new')} />
        </Row>
      ) : undefined}
    >
      <Stack gap={3}>
        <Banner tone="info" body={L({ en: 'Turning an item off shows it as sold out to guests within seconds. Items and categories can have time windows (breakfast until 11:30, brunch on Fridays).', ar: 'عند إيقاف عنصر يظهر للضيوف كنفد خلال ثوانٍ. يمكن أن يكون للعناصر والأقسام أوقات محددة (فطور حتى 11:30، برنش أيام الجمعة).' })} />
        <LoadState state={s} rows={8}>
          <Stack gap={4}>
            {(s.data?.categories ?? []).map((cat, ci, arr) => (
              <Stack key={cat.id} gap={2}>
                <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <Row gap={2}>
                    <Text variant="h2">{L({ en: cat.name.en, ar: cat.name.ar ?? cat.name.en })}</Text>
                    {cat.schedule?.length ? <Pill tone="highlight" label={describe(cat.schedule, L)} /> : null}
                  </Row>
                  {canEdit ? (
                    <Row gap={1}>
                      <Button size="sm" variant="ghost" label={L({ en: 'Up', ar: 'أعلى' })} disabled={ci === 0} accessibilityLabel={L({ en: `Move ${cat.name.en} up`, ar: `انقل ${cat.name.ar ?? cat.name.en} لأعلى` })} onPress={() => void dashboard.moveMenuEntry('category', cat.id, -1).then(s.reload)} />
                      <Button size="sm" variant="ghost" label={L({ en: 'Down', ar: 'أسفل' })} disabled={ci === arr.length - 1} accessibilityLabel={L({ en: `Move ${cat.name.en} down`, ar: `انقل ${cat.name.ar ?? cat.name.en} لأسفل` })} onPress={() => void dashboard.moveMenuEntry('category', cat.id, 1).then(s.reload)} />
                      <Button size="sm" variant="ghost" label={L({ en: 'Edit category', ar: 'تعديل القسم' })} accessibilityLabel={L({ en: `Edit category ${cat.name.en}`, ar: `تعديل القسم ${cat.name.ar ?? cat.name.en}` })} onPress={() => setCatEdit(cat)} />
                      <Button size="sm" variant="secondary" label={L({ en: 'Add item', ar: 'إضافة عنصر' })} accessibilityLabel={L({ en: `Add item to ${cat.name.en}`, ar: `إضافة عنصر إلى ${cat.name.ar ?? cat.name.en}` })} onPress={() => setEditing({ categoryId: cat.id, item: null })} />
                    </Row>
                  ) : null}
                </Row>
                {cat.items.length === 0 ? <Text variant="label" tone="text-muted">{L({ en: 'No items yet.', ar: 'لا توجد عناصر بعد.' })}</Text> : null}
                {cat.items.map((i, ii) => (
                  <ItemRow key={i.id} item={i} canEdit={canEdit} first={ii === 0} last={ii === cat.items.length - 1} onEdit={() => setEditing({ categoryId: cat.id, item: i })} onChange={s.reload} />
                ))}
              </Stack>
            ))}
          </Stack>
        </LoadState>
      </Stack>
      {editing ? <ItemForm categoryId={editing.categoryId} item={editing.item} categories={s.data?.categories ?? []} others={all.filter((x) => x.id !== editing.item?.id)} onClose={() => setEditing(null)} onSaved={done} /> : null}
      {catEdit ? <CategoryForm cat={catEdit === 'new' ? null : catEdit} onClose={() => setCatEdit(null)} onSaved={done} /> : null}
      {look ? <LookForm onClose={() => setLook(false)} onSaved={done} /> : null}
    </DashShell>
  );
}

function describe(s: NonNullable<MenuSchedule>, L: ReturnType<typeof useL>) {
  const w = s[0]!;
  const days = w.days.length === 7 ? L({ en: 'Daily', ar: 'يوميًا' }) : w.days.map((d) => L(DAY_NAMES[d]!)).join(' ');
  return `${days} ${w.from}–${w.to}${s.length > 1 ? ` +${s.length - 1}` : ''}`;
}

function ItemRow({ item, canEdit, first, last, onEdit, onChange }: { item: MenuItem; canEdit: boolean; first: boolean; last: boolean; onEdit: () => void; onChange: () => void }) {
  const L = useL();
  const { c } = useTheme();
  const name = L({ en: item.name.en, ar: item.name.ar ?? item.name.en });
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
          <Text variant="body" weight="semibold">{name}</Text>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <AmountText minor={item.priceMinor} variant="label" tone="text-muted" />
            {item.groups.length ? <Text variant="caption" tone="text-muted">{L({ en: `${item.groups.length} option group(s)`, ar: `${item.groups.length} مجموعة خيارات` })}</Text> : null}
            {item.schedule?.length ? <Pill tone="highlight" label={describe(item.schedule, L)} /> : null}
            {item.upsellIds?.length ? <Pill tone="info" label={L({ en: `${item.upsellIds.length} suggestion(s)`, ar: `${item.upsellIds.length} اقتراح` })} /> : null}
          </Row>
          {canEdit ? (
            <Row gap={1} style={{ flexWrap: 'wrap' }}>
              <Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={L({ en: `Edit ${item.name.en}`, ar: `تعديل ${name}` })} onPress={onEdit} />
              <Button size="sm" variant="ghost" label={L({ en: 'Up', ar: 'أعلى' })} disabled={first} accessibilityLabel={L({ en: `Move ${item.name.en} up`, ar: `انقل ${name} لأعلى` })} onPress={() => void dashboard.moveMenuEntry('item', item.id, -1).then(onChange)} />
              <Button size="sm" variant="ghost" label={L({ en: 'Down', ar: 'أسفل' })} disabled={last} accessibilityLabel={L({ en: `Move ${item.name.en} down`, ar: `انقل ${name} لأسفل` })} onPress={() => void dashboard.moveMenuEntry('item', item.id, 1).then(onChange)} />
            </Row>
          ) : null}
        </View>
        <Row gap={2}>
          <Text variant="label" tone={item.available ? 'success' : 'text-muted'}>{item.available ? L({ en: 'Available', ar: 'متوفر' }) : L({ en: 'Sold out', ar: 'نفد' })}</Text>
          <Switch
            value={item.available}
            onValueChange={(v) => void dashboard.setItemAvailable(item.id, v).then(onChange)}
            trackColor={{ true: c.accent, false: c['border-input'] }}
            accessibilityLabel={L({ en: `${item.name.en} available`, ar: `${name} متوفر` })}
          />
        </Row>
      </Row>
    </Card>
  );
}

type GroupDraft = { name: string; nameAr: string; min: string; max: string; mods: { name: string; nameAr: string; price: string }[] };

function ItemForm({ categoryId, item, categories, others, onClose, onSaved }: { categoryId: string; item: MenuItem | null; categories: MenuCategory[]; others: MenuItem[]; onClose: () => void; onSaved: () => void }) {
  const L = useL();
  const [cat, setCat] = useState(categoryId);
  const [name, setName] = useState(item?.name.en ?? '');
  const [nameAr, setNameAr] = useState(item?.name.ar ?? '');
  const [desc, setDesc] = useState(item?.description.en ?? '');
  const [descAr, setDescAr] = useState(item?.description.ar ?? '');
  const [price, setPrice] = useState(item ? minorToInput(item.priceMinor) : '');
  const [photo, setPhoto] = useState(item?.photoUrl ?? '');
  const [windows, setWindows] = useState<{ days: number[]; from: string; to: string }[]>(item?.schedule?.map((w) => ({ ...w })) ?? []);
  const [ups, setUps] = useState<string[]>(item?.upsellIds ?? []);
  const [groups, setGroups] = useState<GroupDraft[]>(item?.groups.map((g) => ({ name: g.name.en, nameAr: g.name.ar ?? '', min: String(g.min), max: String(g.max), mods: g.modifiers.map((m) => ({ name: m.name.en, nameAr: m.name.ar ?? '', price: minorToInput(m.priceDeltaMinor) })) })) ?? []);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const draft = (): MenuItemDraft | null => {
    const p = parseAmountToMinor(price);
    const gs = groups.map((g) => ({ name: { en: g.name, ar: g.nameAr || undefined }, min: Number(g.min), max: Number(g.max), modifiers: g.mods.map((m) => ({ name: { en: m.name, ar: m.nameAr || undefined }, priceDeltaMinor: parseAmountToMinor(m.price || '0') ?? NaN })) }));
    return { id: item?.id, name: { en: name, ar: nameAr || undefined }, description: { en: desc, ar: descAr || undefined }, priceMinor: p ?? Number.NaN, photoUrl: photo.trim() || null, schedule: windows.length ? windows : null, upsellIds: ups, groups: gs };
  };
  const save = async () => {
    const d = draft();
    if (!d) return;
    const errs = validateMenuItem(d);
    if (errs.length) { setErrors(errs); return; }
    setBusy(true);
    try { await dashboard.saveMenuItem(cat, d); onSaved(); } catch (e) { setErrors(((e as { detail?: unknown }).detail as { errors?: string[] } | undefined)?.errors ?? ['NAME']); } finally { setBusy(false); }
  };
  const setG = (i: number, patch: Partial<GroupDraft>) => setGroups((gs) => gs.map((g, k) => (k === i ? { ...g, ...patch } : g)));

  return (
    <Overlay wide title={item ? L({ en: `Edit ${item.name.en}`, ar: `تعديل ${item.name.ar ?? item.name.en}` }) : L({ en: 'New item', ar: 'عنصر جديد' })} onClose={onClose}>
      <Stack gap={3}>
        {errors.length ? <Banner tone="danger" body={[...new Set(errors)].map((e) => L(ERRORS[e] ?? ERRORS.NAME!)).join(' ')} /> : null}
        <Row gap={3} style={{ flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 200 }}><TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={name} onChangeText={setName} /></View>
          <View style={{ flex: 1, minWidth: 200 }}><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={nameAr} onChangeText={setNameAr} /></View>
        </Row>
        <Row gap={3} style={{ flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 200 }}><TextField label={L({ en: 'Description (English)', ar: 'الوصف (إنجليزي)' })} value={desc} onChangeText={setDesc} multiline /></View>
          <View style={{ flex: 1, minWidth: 200 }}><TextField label={L({ en: 'Description (Arabic)', ar: 'الوصف (عربي)' })} value={descAr} onChangeText={setDescAr} multiline /></View>
        </Row>
        <Row gap={3} style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <View style={{ width: 160 }}><TextField ltr inputMode="decimal" label={`${L({ en: 'Price', ar: 'السعر' })} (${activeCurrency()})`} value={price} onChangeText={setPrice} /></View>
          <View style={{ flex: 1, minWidth: 220 }}><TextField ltr label={L({ en: 'Photo link (https)', ar: 'رابط الصورة (https)' })} value={photo} onChangeText={setPhoto} hint={L({ en: 'Shown on the guest menu. Uploads come with storage on Supabase.', ar: 'تظهر في قائمة الضيف. الرفع متاح مع تخزين Supabase.' })} /></View>
        </Row>
        {categories.length > 1 ? (
          <Stack gap={1}>
            <Text variant="label" weight="semibold">{L({ en: 'Category', ar: 'القسم' })}</Text>
            <Row gap={2} style={{ flexWrap: 'wrap' }}>
              {categories.map((x) => <Button key={x.id} size="sm" variant={cat === x.id ? 'primary' : 'secondary'} label={L({ en: x.name.en, ar: x.name.ar ?? x.name.en })} onPress={() => setCat(x.id)} />)}
            </Row>
          </Stack>
        ) : null}

        <Stack gap={2}>
          <Text variant="h3">{L({ en: 'Available only at these times', ar: 'متوفر في هذه الأوقات فقط' })}</Text>
          <Text variant="caption" tone="text-muted">{L({ en: 'Leave empty to follow the category. Times are venue time.', ar: 'اتركه فارغًا ليتبع القسم. الأوقات بتوقيت المكان.' })}</Text>
          <ScheduleEditor value={windows} onChange={setWindows} />
        </Stack>

        <Stack gap={2}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="h3">{L({ en: 'Options', ar: 'الخيارات' })}</Text>
            <Button size="sm" variant="secondary" label={L({ en: 'Add option group', ar: 'إضافة مجموعة خيارات' })} onPress={() => setGroups((g) => [...g, { name: '', nameAr: '', min: '0', max: '1', mods: [{ name: '', nameAr: '', price: '0' }] }])} />
          </Row>
          {groups.map((g, gi) => (
            <Card key={gi}>
              <Stack gap={2}>
                <Row gap={2} style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <View style={{ flex: 1, minWidth: 160 }}><TextField label={L({ en: `Group ${gi + 1} name`, ar: `اسم المجموعة ${gi + 1}` })} value={g.name} onChangeText={(v) => setG(gi, { name: v })} /></View>
                  <View style={{ flex: 1, minWidth: 160 }}><TextField label={L({ en: 'Arabic name', ar: 'الاسم بالعربي' })} value={g.nameAr} onChangeText={(v) => setG(gi, { nameAr: v })} /></View>
                  <View style={{ width: 90 }}><TextField ltr inputMode="tel" label={L({ en: 'Pick at least', ar: 'الحد الأدنى' })} value={g.min} onChangeText={(v) => setG(gi, { min: v })} /></View>
                  <View style={{ width: 90 }}><TextField ltr inputMode="tel" label={L({ en: 'Pick at most', ar: 'الحد الأقصى' })} value={g.max} onChangeText={(v) => setG(gi, { max: v })} /></View>
                  <Button size="sm" variant="ghost" label={L({ en: 'Remove group', ar: 'حذف المجموعة' })} onPress={() => setGroups((gs) => gs.filter((_, k) => k !== gi))} />
                </Row>
                {g.mods.map((m, mi) => (
                  <Row key={mi} gap={2} style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'Option', ar: 'خيار' })} value={m.name} onChangeText={(v) => setG(gi, { mods: g.mods.map((x, k) => (k === mi ? { ...x, name: v } : x)) })} /></View>
                    <View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'Arabic', ar: 'بالعربي' })} value={m.nameAr} onChangeText={(v) => setG(gi, { mods: g.mods.map((x, k) => (k === mi ? { ...x, nameAr: v } : x)) })} /></View>
                    <View style={{ width: 110 }}><TextField ltr inputMode="decimal" label={L({ en: 'Extra cost', ar: 'تكلفة إضافية' })} value={m.price} onChangeText={(v) => setG(gi, { mods: g.mods.map((x, k) => (k === mi ? { ...x, price: v } : x)) })} /></View>
                    <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={L({ en: `Remove option ${mi + 1} of group ${gi + 1}`, ar: `حذف الخيار ${mi + 1} من المجموعة ${gi + 1}` })} onPress={() => setG(gi, { mods: g.mods.filter((_, k) => k !== mi) })} />
                  </Row>
                ))}
                <Row><Button size="sm" variant="secondary" label={L({ en: 'Add option', ar: 'إضافة خيار' })} accessibilityLabel={L({ en: `Add option to group ${gi + 1}`, ar: `إضافة خيار للمجموعة ${gi + 1}` })} onPress={() => setG(gi, { mods: [...g.mods, { name: '', nameAr: '', price: '0' }] })} /></Row>
              </Stack>
            </Card>
          ))}
        </Stack>

        <Stack gap={2}>
          <Text variant="h3">{L({ en: 'Goes well with (shown in the guest cart, up to 3)', ar: 'يتناسب مع (يظهر في سلة الضيف، حتى 3)' })}</Text>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {others.map((o) => {
              const on = ups.includes(o.id);
              return <Button key={o.id} size="sm" variant={on ? 'primary' : 'secondary'} label={L({ en: o.name.en, ar: o.name.ar ?? o.name.en })} accessibilityLabel={`${L({ en: 'Suggest', ar: 'اقتراح' })} ${o.name.en}${on ? ' ✓' : ''}`} disabled={!on && ups.length >= 3} onPress={() => setUps((u) => (on ? u.filter((x) => x !== o.id) : [...u, o.id]))} />;
            })}
          </Row>
        </Stack>

        <Row gap={2} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          {item ? (
            confirmDelete ? (
              <Row gap={2}>
                <Button variant="danger" label={L({ en: 'Delete for good', ar: 'حذف نهائي' })} onPress={() => void dashboard.deleteMenuItem(item.id).then(onSaved)} />
                <Button variant="ghost" label={L({ en: 'Keep it', ar: 'إبقاء' })} onPress={() => setConfirmDelete(false)} />
              </Row>
            ) : <Button variant="ghost" label={L({ en: 'Delete item', ar: 'حذف العنصر' })} onPress={() => setConfirmDelete(true)} />
          ) : <View />}
          <Row gap={2}>
            <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} />
            <Button label={L({ en: 'Save item', ar: 'حفظ العنصر' })} loading={busy} onPress={() => void save()} />
          </Row>
        </Row>
      </Stack>
    </Overlay>
  );
}

function ScheduleEditor({ value, onChange }: { value: { days: number[]; from: string; to: string }[]; onChange: (v: { days: number[]; from: string; to: string }[]) => void }) {
  const L = useL();
  const set = (i: number, patch: Partial<{ days: number[]; from: string; to: string }>) => onChange(value.map((w, k) => (k === i ? { ...w, ...patch } : w)));
  return (
    <Stack gap={2}>
      {value.map((w, i) => (
        <Card key={i}>
          <Stack gap={2}>
            <Row gap={1} style={{ flexWrap: 'wrap' }}>
              {DAY_NAMES.map((d, di) => {
                const on = w.days.includes(di);
                return <Button key={di} size="sm" variant={on ? 'primary' : 'secondary'} label={L(d)} accessibilityLabel={`${L({ en: 'Window', ar: 'فترة' })} ${i + 1}: ${d.en}${on ? ' ✓' : ''}`} onPress={() => set(i, { days: on ? w.days.filter((x) => x !== di) : [...w.days, di].sort() })} />;
              })}
            </Row>
            <Row gap={2} style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <View style={{ width: 110 }}><TextField ltr label={L({ en: 'From (HH:MM)', ar: 'من (HH:MM)' })} value={w.from} onChangeText={(v) => set(i, { from: v })} /></View>
              <View style={{ width: 110 }}><TextField ltr label={L({ en: 'To (HH:MM)', ar: 'إلى (HH:MM)' })} value={w.to} onChangeText={(v) => set(i, { to: v })} /></View>
              <Button size="sm" variant="ghost" label={L({ en: 'Remove window', ar: 'حذف الفترة' })} onPress={() => onChange(value.filter((_, k) => k !== i))} />
            </Row>
            {!validateSchedule([w]) ? <Text variant="caption" tone="danger">{L(ERRORS.SCHEDULE!)}</Text> : null}
          </Stack>
        </Card>
      ))}
      <Row><Button size="sm" variant="secondary" label={L({ en: 'Add time window', ar: 'إضافة فترة زمنية' })} onPress={() => onChange([...value, { days: [0, 1, 2, 3, 4, 5, 6], from: '07:00', to: '11:30' }])} /></Row>
    </Stack>
  );
}

function CategoryForm({ cat, onClose, onSaved }: { cat: MenuCategory | null; onClose: () => void; onSaved: () => void }) {
  const L = useL();
  const [name, setName] = useState(cat?.name.en ?? '');
  const [nameAr, setNameAr] = useState(cat?.name.ar ?? '');
  const [windows, setWindows] = useState<{ days: number[]; from: string; to: string }[]>(cat?.schedule?.map((w) => ({ ...w })) ?? []);
  const [errors, setErrors] = useState<string[]>([]);
  const save = async () => {
    if (name.trim().length < 2) return setErrors(['NAME']);
    if (!validateSchedule(windows)) return setErrors(['SCHEDULE']);
    try { await dashboard.saveCategory({ id: cat?.id, name: { en: name, ar: nameAr || undefined }, schedule: windows.length ? windows : null }); onSaved(); } catch (e) { setErrors(((e as { detail?: unknown }).detail as { errors?: string[] } | undefined)?.errors ?? ['NAME']); }
  };
  return (
    <Overlay title={cat ? L({ en: `Edit ${cat.name.en}`, ar: `تعديل ${cat.name.ar ?? cat.name.en}` }) : L({ en: 'New category', ar: 'قسم جديد' })} onClose={onClose}>
      <Stack gap={3}>
        {errors.length ? <Banner tone="danger" body={errors.map((e) => L(ERRORS[e] ?? ERRORS.NAME!)).join(' ')} /> : null}
        <TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={name} onChangeText={setName} />
        <TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={nameAr} onChangeText={setNameAr} />
        <Text variant="h3">{L({ en: 'Available only at these times', ar: 'متوفر في هذه الأوقات فقط' })}</Text>
        <ScheduleEditor value={windows} onChange={setWindows} />
        <Row gap={2} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          {cat ? <Button variant="ghost" label={L({ en: 'Delete category', ar: 'حذف القسم' })} disabled={cat.items.length > 0} onPress={() => void dashboard.deleteCategory(cat.id).then(onSaved).catch(() => setErrors(['CATEGORY_NOT_EMPTY']))} /> : <View />}
          <Row gap={2}>
            <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} />
            <Button label={L({ en: 'Save category', ar: 'حفظ القسم' })} onPress={() => void save()} />
          </Row>
        </Row>
        {cat && cat.items.length > 0 ? <Text variant="caption" tone="text-muted">{L(ERRORS.CATEGORY_NOT_EMPTY!)}</Text> : null}
      </Stack>
    </Overlay>
  );
}

function LookForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const L = useL();
  const settings = useLoad(() => dashboard.getSettings(), []);
  const [accent, setAccent] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [tagAr, setTagAr] = useState<string | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const b = settings.data?.branding;
  const a = accent ?? b?.accent ?? '#047857';
  const ok = validAccent(a);
  const save = async () => {
    try {
      await dashboard.saveBranding({ accent: a, tagline: { en: tag ?? b?.tagline?.en ?? '', ar: tagAr ?? b?.tagline?.ar }, coverUrl: cover ?? b?.coverUrl ?? null, logoUrl: logo ?? b?.logoUrl ?? null });
      onSaved();
    } catch (e) { setErrors(((e as { detail?: unknown }).detail as { errors?: string[] } | undefined)?.errors ?? ['ACCENT_CONTRAST']); }
  };
  return (
    <Overlay title={L({ en: 'Venue look', ar: 'مظهر المكان' })} onClose={onClose}>
      <Stack gap={3}>
        <Text variant="label" tone="text-muted">{L({ en: 'Your colour and tagline appear on the guest menu and checkout. The colour must keep white button text readable (WCAG AA).', ar: 'يظهر لونك وشعارك النصي في قائمة الضيف والدفع. يجب أن يبقى نص الأزرار الأبيض مقروءًا (WCAG AA).' })}</Text>
        {errors.length ? <Banner tone="danger" body={errors.includes('ACCENT_CONTRAST') ? L({ en: 'That colour is too light for white text. Pick a darker one.', ar: 'هذا اللون فاتح جدًا للنص الأبيض. اختر لونًا أغمق.' }) : L({ en: 'Check the links (https) and tagline length.', ar: 'تحقق من الروابط (https) وطول الشعار.' })} /> : null}
        <Row gap={3} style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <View style={{ width: 150 }}><TextField ltr label={L({ en: 'Accent colour (#rrggbb)', ar: 'اللون (#rrggbb)' })} value={a} onChangeText={setAccent} error={ok ? null : '!'} /></View>
          <View style={{ backgroundColor: ok ? a : '#9ca3af', borderRadius: 10, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' }}><Text variant="label" weight="semibold" style={{ color: '#fff' }}>{L({ en: 'Preview button', ar: 'زر تجريبي' })}</Text></View>
          {!ok ? <Pill tone="danger" label={L({ en: 'Too light', ar: 'فاتح جدًا' })} /> : <Pill tone="success" label="AA" />}
        </Row>
        <TextField label={L({ en: 'Tagline (English, up to 80)', ar: 'الشعار (إنجليزي، حتى 80)' })} value={tag ?? b?.tagline?.en ?? ''} onChangeText={setTag} />
        <TextField label={L({ en: 'Tagline (Arabic)', ar: 'الشعار (عربي)' })} value={tagAr ?? b?.tagline?.ar ?? ''} onChangeText={setTagAr} />
        <TextField ltr label={L({ en: 'Cover image link (https)', ar: 'رابط صورة الغلاف (https)' })} value={cover ?? b?.coverUrl ?? ''} onChangeText={setCover} />
        <TextField ltr label={L({ en: 'Logo link (https)', ar: 'رابط الشعار (https)' })} value={logo ?? b?.logoUrl ?? ''} onChangeText={setLogo} />
        <Row gap={2} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <Button variant="ghost" label={L({ en: 'Back to default look', ar: 'العودة للمظهر الافتراضي' })} onPress={() => void dashboard.saveBranding(null).then(onSaved)} />
          <Row gap={2}>
            <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} />
            <Button label={L({ en: 'Save look', ar: 'حفظ المظهر' })} disabled={!ok} onPress={() => void save()} />
          </Row>
        </Row>
      </Stack>
    </Overlay>
  );
}
