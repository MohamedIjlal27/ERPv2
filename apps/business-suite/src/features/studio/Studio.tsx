import { useState } from 'react';
import { View } from 'react-native';
import { SvgView } from './SvgView';
import { useRouter } from 'expo-router';
import { blankScene, MAX_SIDE, MIN_SIDE, pageToSvg, SIZES } from '@/core/studio';
import { conform, defaultBrand, STARTERS } from '@/core/studioStarters';
import { api, type BrandKit, type DesignRow } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { qrMatrix } from './qr';

export function Thumb({ id, w }: { id: string; w: number }) {
  const d = useLoad(() => api.studio.design(id), [id]); if (!d.data) return <View style={{ width: w, height: w * 0.75, backgroundColor: '#eee' }} />;
  const k = w / d.data.w; const h = Math.round(d.data.h * k);
  return <View style={{ width: w, height: h, borderWidth: 1, borderColor: '#d4d4d8' }}><SvgView xml={pageToSvg(d.data.scene.pages[0]!, d.data.w, d.data.h, qrMatrix)} width={w} height={h} thumb /></View>;
}

export function StudioScreen() {
  const { L } = useI18n(); const me = useLoad(() => api.studio.me(), []); const [tab, setTab] = useState<'mine' | 'tpl' | 'kits'>('mine'); const title = L({ en: 'Design studio', ar: 'استوديو التصميم' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>; if (!me.data.read && !me.data.admin) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'mine', label: L({ en: 'Designs', ar: 'التصاميم' }) }, { value: 'tpl', label: L({ en: 'Templates', ar: 'القوالب' }) }, { value: 'kits', label: L({ en: 'Brand kits', ar: 'هويات العلامة' }) }]} />
      {tab === 'kits' ? <Kits admin={me.data.admin} /> : <Designs templates={tab === 'tpl'} canCreate={me.data.create || me.data.admin} admin={me.data.admin} userId={me.data.userId} />}
    </Page>
  );
}

function Designs({ templates, canCreate, admin, userId }: { templates: boolean; canCreate: boolean; admin: boolean; userId: string }) {
  const { L, dateTime } = useI18n(); const router = useRouter(); const errText = useErrorText(); const list = useLoad(() => api.studio.designs(), []); const [adding, setAdding] = useState(false); const [err, setErr] = useState<string | null>(null);
  const rows = (list.data ?? []).filter((d) => (templates ? d.is_template : !d.is_template)); const go = (id: string) => router.push(`/crm/studio/${id}` as never);
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); list.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Stack gap={3}>
      {canCreate && !templates ? <HRow><Button label={L({ en: 'New design', ar: 'تصميم جديد' })} onPress={() => setAdding(true)} testID="new-design" /></HRow> : null}
      {err ? <Banner tone="danger" body={err} /> : null}
      {templates ? <Banner tone="info" body={L({ en: 'Templates keep some parts locked (logo, layout, legal line) and some open (headline, price, photo). Start from one and only the open parts can be changed.', ar: 'تُبقي القوالب بعض الأجزاء مقفلة (الشعار والتخطيط والسطر القانوني) وبعضها مفتوحا (العنوان والسعر والصورة). ابدأ من قالب ولن يمكن تغيير سوى الأجزاء المفتوحة.' })} /> : null}
      {rows.length === 0 ? <EmptyState title={templates ? L({ en: 'No templates yet', ar: 'لا قوالب بعد' }) : L({ en: 'No designs yet', ar: 'لا تصاميم بعد' })} /> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>{rows.map((d) => (
          <Card key={d.id} style={{ width: 240, gap: 8 }}><Thumb id={d.id} w={216} /><Text weight="600">{d.name}</Text>{!d.is_template && d.status !== 'draft' ? <Badge tone={d.status === 'approved' ? 'success' : d.status === 'in_review' ? 'info' : 'warning'} label={d.status === 'approved' ? L({ en: 'Approved', ar: 'معتمد' }) : d.status === 'in_review' ? L({ en: 'In review', ar: 'قيد المراجعة' }) : L({ en: 'Changes requested', ar: 'مطلوب تعديل' })} /> : null}<Text variant="caption" tone="text-muted">{d.w}×{d.h} · {dateTime(d.updated_at)}</Text>
            <HRow gap={2} wrap>{templates ? (canCreate ? <Button size="sm" label={L({ en: 'Use template', ar: 'استخدم القالب' })} accessibilityLabel={`${L({ en: 'Use template', ar: 'استخدم القالب' })} ${d.name}`} onPress={() => void act(async () => go(await api.studio.fromTemplate(d.id, '')))} /> : null)
              : <Button size="sm" label={L({ en: 'Open', ar: 'فتح' })} accessibilityLabel={`${L({ en: 'Open', ar: 'فتح' })} ${d.name}`} onPress={() => go(d.id)} />}
              {admin && templates ? <Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${d.name}`} onPress={() => go(d.id)} /> : null}
              {canCreate ? <Button size="sm" variant="ghost" label={L({ en: 'Copy', ar: 'نسخ' })} accessibilityLabel={`${L({ en: 'Copy', ar: 'نسخ' })} ${d.name}`} onPress={() => void act(() => api.studio.duplicate(d.id))} /> : null}
              {(d.owner_id === userId || admin) && (!d.is_template || admin) ? <Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'حذف' })} ${d.name}`} onPress={() => void act(() => api.studio.remove(d.id))} /> : null}</HRow></Card>))}</View>)}
      {adding ? <NewDesign onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); go(id); }} /> : null}
    </Stack>
  );
}

function NewDesign({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const kits = useLoad(() => api.studio.kits(), []); const [name, setName] = useState(''); const [size, setSize] = useState('ig-post'); const [cw, setCw] = useState('1080'); const [ch, setCh] = useState('1080'); const [kit, setKit] = useState(''); const [start, setStart] = useState(''); const [err, setErr] = useState<string | null>(null);
  const st = STARTERS.find((x) => x.key === start); const p = SIZES.find((x) => x.key === size); const w = st ? st.w : p ? p.w : Number(cw); const h = st ? st.h : p ? p.h : Number(ch);
  const make = async () => { setErr(null); try { const k = (kits.data ?? []).find((x) => x.id === kit); const r = await api.studio.save(null, { name: name.trim() || L({ en: 'Untitled design', ar: 'تصميم بلا عنوان' }), w, h, kit_id: kit || null, scene: st ? (k?.brand_only ? conform(st.build(defaultBrand(k.colors.map((c) => c.hex), k.fonts, k.name)), k.colors.map((c) => c.hex)) : st.build(defaultBrand((k?.colors ?? []).map((c) => c.hex), k?.fonts ?? [], k?.name))) : blankScene() }, null); onCreated(r.id); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={L({ en: 'New design', ar: 'تصميم جديد' })} size="md" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Create', ar: 'إنشاء' })} disabled={!(w >= MIN_SIDE && w <= MAX_SIDE && h >= MIN_SIDE && h <= MAX_SIDE)} onPress={() => void make()} testID="create-design" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Name', ar: 'الاسم' })} value={name} onChangeText={setName} />
        <Select label={L({ en: 'Start from', ar: 'ابدأ من' })} value={start} onChange={setStart} placeholder={L({ en: 'Blank page', ar: 'صفحة فارغة' })} options={[{ value: '', label: L({ en: 'Blank page', ar: 'صفحة فارغة' }) }, ...STARTERS.map((x) => ({ value: x.key, label: `${L({ en: x.en, ar: x.ar })} (${x.w}×${x.h})` }))]} />
        {st ? null : <Select label={L({ en: 'Size', ar: 'المقاس' })} value={size} onChange={setSize} options={[...SIZES.map((x) => ({ value: x.key, label: `${L({ en: x.en, ar: x.ar })} (${x.w}×${x.h})` })), { value: 'custom', label: L({ en: 'Custom size', ar: 'مقاس مخصص' }) }]} />}
        {!st && size === 'custom' ? <HRow gap={3}><View style={{ flex: 1 }}><TextField label={L({ en: 'Width (px)', ar: 'العرض (بكسل)' })} value={cw} onChangeText={setCw} ltr inputMode="numeric" /></View><View style={{ flex: 1 }}><TextField label={L({ en: 'Height (px)', ar: 'الارتفاع (بكسل)' })} value={ch} onChangeText={setCh} ltr inputMode="numeric" /></View></HRow> : null}
        <Select label={L({ en: 'Brand kit', ar: 'هوية العلامة' })} value={kit} onChange={setKit} placeholder={L({ en: 'None', ar: 'بدون' })} options={(kits.data ?? []).map((k) => ({ value: k.id, label: k.name }))} /></Stack>
    </Dialog>
  );
}

function Kits({ admin }: { admin: boolean }) {
  const { L } = useI18n(); const kits = useLoad(() => api.studio.kits(), []); const [open, setOpen] = useState<BrandKit | 'new' | null>(null);
  return (
    <Stack gap={3}>{admin ? <HRow><Button label={L({ en: 'New brand kit', ar: 'هوية جديدة' })} onPress={() => setOpen('new')} testID="new-kit" /></HRow> : null}
      {(kits.data ?? []).length === 0 ? <EmptyState title={L({ en: 'No brand kits yet', ar: 'لا هويات بعد' })} /> : (kits.data ?? []).map((k) => (
        <Card key={k.id} style={{ gap: 6 }}><HRow gap={2} wrap><Text variant="h3">{k.name}</Text>{k.brand_only ? <Badge tone="warning" label={L({ en: 'Brand-only', ar: 'هوية فقط' })} /> : null}</HRow>
          <HRow gap={2} wrap>{k.colors.map((c) => <View key={c.hex} accessibilityLabel={`${c.name} ${c.hex}`} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.hex, borderWidth: 1, borderColor: '#d4d4d8' }} />)}</HRow>
          <Text tone="text-muted">{k.fonts.join(', ')}{k.tone ? ` · ${k.tone}` : ''}</Text>{admin ? <HRow><Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit kit', ar: 'تعديل الهوية' })} ${k.name}`} onPress={() => setOpen(k)} /></HRow> : null}</Card>))}
      {open ? <KitDialog kit={open === 'new' ? null : open} onClose={() => setOpen(null)} onChanged={() => kits.reload()} /> : null}
    </Stack>
  );
}

function KitDialog({ kit, onClose, onChanged }: { kit: BrandKit | null; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [name, setName] = useState(kit?.name ?? ''); const [colors, setColors] = useState((kit?.colors ?? [{ name: 'Primary', hex: '#2f6fb3' }]).map((c) => `${c.name}:${c.hex}`).join('\n')); const [fonts, setFonts] = useState((kit?.fonts ?? ['Inter']).join(', '));
  const [tone, setTone] = useState(kit?.tone ?? ''); const [disc, setDisc] = useState(kit?.disclaimer ?? ''); const [only, setOnly] = useState(kit?.brand_only ?? false); const [err, setErr] = useState<string | null>(null);
  const go = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  const parsed = colors.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [n, h] = l.includes(':') ? l.split(':') : [l, l]; return { name: (n ?? '').trim(), hex: (h ?? '').trim() }; });
  return (
    <Dialog title={kit ? L({ en: 'Edit brand kit', ar: 'تعديل الهوية' }) : L({ en: 'New brand kit', ar: 'هوية جديدة' })} size="md" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{kit ? <Button variant="ghost" label={L({ en: 'Delete kit', ar: 'حذف الهوية' })} onPress={() => void go(() => api.studio.deleteKit(kit.id))} /> : null}<Button label={L({ en: 'Save', ar: 'حفظ' })} disabled={!name.trim()} onPress={() => void go(() => api.studio.saveKit(kit?.id ?? null, { name, colors: parsed, fonts: fonts.split(',').map((f) => f.trim()).filter(Boolean), tone, disclaimer: disc, brand_only: only }))} testID="save-kit" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Kit name', ar: 'اسم الهوية' })} value={name} onChangeText={setName} />
        <TextField label={L({ en: 'Colours (one per line: Name:#hex)', ar: 'الألوان (لون في كل سطر: الاسم:#hex)' })} value={colors} onChangeText={setColors} multiline ltr /><TextField label={L({ en: 'Fonts (comma separated)', ar: 'الخطوط (مفصولة بفواصل)' })} value={fonts} onChangeText={setFonts} ltr />
        <TextField label={L({ en: 'Tone of voice', ar: 'نبرة الصوت' })} value={tone} onChangeText={setTone} /><TextField label={L({ en: 'Legal line added to captions', ar: 'السطر القانوني المضاف للنصوص' })} value={disc} onChangeText={setDisc} />
        <Checkbox label={L({ en: 'Brand-only: designs using this kit can only use these colours and fonts', ar: 'هوية فقط: التصاميم بهذه الهوية تستخدم هذه الألوان والخطوط فقط' })} checked={only} onChange={setOnly} /></Stack>
    </Dialog>
  );
}
