import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { makeEl, newId, pageToSvg, SHAPES, TYPE_NAME, type El, type ElType, type Page, type Scene } from '@/core/studio';
import { STARTERS, defaultBrand, type Starter } from '@/core/studioStarters';
import type { BrandKit } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Row as HRow, Select, Stack, Text } from '@/ui';
import { ColorField, Chip } from './controls';
import { pickImage } from './exportDesign';
import { qrMatrix } from './qr';
import { SvgView } from './SvgView';

export interface PanelCtx {
  W: number; H: number; page: Page; kit: BrandKit | null; palette: string[]; fonts: string[]; free: boolean; tplCopy: boolean; sel: string[]; bad: string[];
  add: (e: El) => void; setPage: (p: Partial<Page>) => void; applyStarter: (s: Scene, w: number, h: number) => void; setEls: (els: El[]) => void; select: (ids: string[]) => void; patchSel: (p: Partial<El>) => void; selEls: El[];
}
const tile = (children: React.ReactNode, label: string, onPress: () => void, w = 64, h = 64) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: w, height: h, borderWidth: 1, borderColor: '#d4d4d8', borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff', overflow: 'hidden' }}>{children}</Pressable>;
const mini = (d: string, fill = '#2f6fb3') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${d}" fill="${fill}" fill-rule="evenodd"/></svg>`;

export function TemplatesPanel({ ctx }: { ctx: PanelCtx }) {
  const { L } = useI18n(); const [cat, setCat] = useState<string>('all'); const brand = useMemo(() => defaultBrand(ctx.palette, ctx.fonts, ctx.kit?.name), [ctx.palette, ctx.fonts, ctx.kit?.name]);
  const list = STARTERS.filter((s) => cat === 'all' || s.cat === cat); const CATS: [string, string, string][] = [['all', 'All', 'الكل'], ['sale', 'Sales', 'تخفيضات'], ['event', 'Events', 'فعاليات'], ['social', 'Social', 'تواصل'], ['print', 'Print', 'مطبوعات'], ['menu', 'Menus', 'قوائم']];
  if (ctx.tplCopy) return <Text tone="text-muted">{L({ en: 'This design is built from a template, so the layout is fixed.', ar: 'هذا التصميم مبني من قالب، فالتخطيط ثابت.' })}</Text>;
  return (
    <Stack gap={2}><Text tone="text-muted">{L({ en: 'Pick a starting point. It replaces what is on this page, in your brand colours. You can undo it.', ar: 'اختر نقطة بداية. تحل محل ما في هذه الصفحة بألوان علامتك. يمكنك التراجع.' })}</Text>
      <HRow gap={1} wrap>{CATS.map(([k, en, ar]) => <Chip key={k} label={L({ en, ar })} on={cat === k} onPress={() => setCat(k)} />)}</HRow>
      <HRow gap={2} wrap>{list.map((s) => <Starter key={s.key} s={s} brand={brand} onPick={() => ctx.applyStarter(s.build(brand), s.w, s.h)} />)}</HRow></Stack>
  );
}
function Starter({ s, brand, onPick }: { s: Starter; brand: ReturnType<typeof defaultBrand>; onPick: () => void }) {
  const { L } = useI18n(); const w = 128; const h = Math.round((s.h / s.w) * w); const xml = useMemo(() => pageToSvg(s.build(brand).pages[0]!, s.w, s.h, qrMatrix), [s, brand]);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${L({ en: s.en, ar: s.ar })} ${L({ en: 'layout', ar: 'تخطيط' })}`} onPress={onPick} style={{ width: w, gap: 4 }}><View style={{ width: w, height: Math.min(h, 200), borderWidth: 1, borderColor: '#d4d4d8', overflow: 'hidden' }}><SvgView xml={xml} width={w} height={h} thumb /></View><Text variant="caption">{L({ en: s.en, ar: s.ar })}</Text></Pressable>;
}

export function ElementsPanel({ ctx }: { ctx: PanelCtx }) {
  const { L } = useI18n(); const { W, H } = ctx; const [cat, setCat] = useState<'basic' | 'badges' | 'arrows' | 'icons'>('basic'); const col = ctx.palette[0] ?? '#2f6fb3';
  const add = (t: ElType, o: Partial<El> = {}) => ctx.add({ ...makeEl(t, W, H), ...o });
  return (
    <Stack gap={3}>
      <Stack gap={1}><Text variant="h3" level={3}>{L({ en: 'Basic', ar: 'أساسي' })}</Text><HRow gap={1} wrap>
        {tile(<View style={{ width: 36, height: 36, backgroundColor: col }} />, L({ en: 'Add rectangle', ar: 'إضافة مستطيل' }), () => add('rect', { fill: col }))}
        {tile(<View style={{ width: 36, height: 36, backgroundColor: col, borderRadius: 10 }} />, L({ en: 'Add rounded box', ar: 'إضافة مربع مستدير' }), () => add('rect', { fill: col, radius: Math.round(W * 0.03), h: Math.round(W * 0.18) }))}
        {tile(<View style={{ width: 36, height: 36, backgroundColor: col, borderRadius: 18 }} />, L({ en: 'Add circle', ar: 'إضافة دائرة' }), () => add('ellipse', { fill: col }))}
        {tile(<View style={{ width: 40, height: 4, backgroundColor: '#111111' }} />, L({ en: 'Add line', ar: 'إضافة خط' }), () => add('line'))}
        {tile(<View style={{ width: 36, height: 36, borderWidth: 4, borderColor: col }} />, L({ en: 'Add frame', ar: 'إضافة إطار' }), () => add('rect', { fill: 'none', stroke: col, sw: 8, w: Math.round(W * 0.8), h: Math.round(H * 0.8), x: Math.round(W * 0.1), y: Math.round(H * 0.1) }))}
        {tile(<Text variant="caption">QR</Text>, L({ en: 'Add QR code', ar: 'إضافة رمز QR' }), () => add('qr'))}</HRow></Stack>
      <Stack gap={1}><Text variant="h3" level={3}>{L({ en: 'Shapes and icons', ar: 'أشكال وأيقونات' })}</Text>
        <HRow gap={1} wrap>{(['basic', 'badges', 'arrows', 'icons'] as const).map((k) => <Chip key={k} label={({ basic: L({ en: 'Shapes', ar: 'أشكال' }), badges: L({ en: 'Badges', ar: 'شارات' }), arrows: L({ en: 'Arrows', ar: 'أسهم' }), icons: L({ en: 'Icons', ar: 'أيقونات' }) })[k]} on={cat === k} onPress={() => setCat(k)} />)}</HRow>
        <HRow gap={1} wrap>{Object.entries(SHAPES).filter(([, v]) => v.cat === cat).map(([k, v]) => tile(<SvgView xml={mini(v.d, col)} width={40} height={40} />, `${L({ en: 'Add', ar: 'إضافة' })} ${L({ en: v.en, ar: v.ar })}`, () => add('shape', { shape: k, fill: col, name: v.en })))}</HRow></Stack>
      <Stack gap={1}><Text variant="h3" level={3}>{L({ en: 'Ready-made pieces', ar: 'قطع جاهزة' })}</Text><HRow gap={1} wrap>
        <Button size="sm" variant="secondary" label={L({ en: 'Button', ar: 'زر' })} accessibilityLabel={L({ en: 'Add button piece', ar: 'إضافة قطعة زر' })} onPress={() => { const w = Math.round(W * 0.34); const x = Math.round((W - w) / 2); const y = Math.round(H * 0.8); const r = { ...makeEl('rect', W, H), x, y, w, h: Math.round(w * 0.28), radius: Math.round(w * 0.14), fill: col, name: 'Button' }; const t = { ...makeEl('text', W, H), x, y: y + Math.round(w * 0.28 * 0.22), w, h: 40, text: 'Learn more', size: Math.round(w * 0.1), align: 'center' as const, color: '#ffffff', font: ctx.fonts[0] ?? 'Inter', name: 'Button text' }; ctx.add(r); ctx.add(t); }} />
        <Button size="sm" variant="secondary" label={L({ en: 'Divider', ar: 'فاصل' })} accessibilityLabel={L({ en: 'Add divider piece', ar: 'إضافة قطعة فاصل' })} onPress={() => add('rect', { w: Math.round(W * 0.2), h: Math.max(4, Math.round(H * 0.006)), x: Math.round(W * 0.4), fill: ctx.palette[1] ?? col, name: 'Divider' })} />
        <Button size="sm" variant="secondary" label={L({ en: 'Price badge', ar: 'شارة سعر' })} accessibilityLabel={L({ en: 'Add price badge piece', ar: 'إضافة قطعة شارة سعر' })} onPress={() => { const s = Math.round(W * 0.26); const b = { ...makeEl('shape', W, H, 'burst'), w: s, h: s, fill: '#ffd43b', name: 'Price badge' }; ctx.add(b); ctx.add({ ...makeEl('text', W, H), x: b.x, y: b.y + Math.round(s * 0.38), w: s, h: 40, text: 'AED 99', size: Math.round(s * 0.17), align: 'center', color: '#111111', font: ctx.fonts[0] ?? 'Inter', name: 'Price text' }); }} /></HRow></Stack>
    </Stack>
  );
}

export function TextPanel({ ctx }: { ctx: PanelCtx }) {
  const { L } = useI18n(); const { W, H } = ctx; const f = ctx.fonts[0] ?? 'Inter'; const c = ctx.palette[2] ?? '#111111'; const a = ctx.palette[0] ?? '#2f6fb3';
  const T = (text: string, size: number, o: Partial<El> = {}): Partial<El> => ({ text, size: Math.round(W * size), font: f, color: c, w: Math.round(W * 0.8), x: Math.round(W * 0.1), ...o });
  const presets: [string, string, number, Partial<El>][] = [
    [L({ en: 'Add a heading', ar: 'أضف عنوانا' }), 'Heading', 0.09, { weight: 700 }], [L({ en: 'Add a subheading', ar: 'أضف عنوانا فرعيا' }), 'Subheading', 0.05, { weight: 700 }], [L({ en: 'Add body text', ar: 'أضف نصا' }), 'A little bit of body text goes here.', 0.03, { weight: 400 }],
    [L({ en: 'Add small print', ar: 'أضف نصا صغيرا' }), 'Terms and conditions apply.', 0.018, { weight: 400, opacity: 0.75 }], [L({ en: 'Add spaced capitals', ar: 'أضف أحرفا متباعدة' }), 'SPACED CAPITALS', 0.04, { ls: 12, weight: 400 }],
    [L({ en: 'Add outlined text', ar: 'أضف نصا بإطار' }), 'OUTLINE', 0.12, { color: '#ffffff', stroke: a, sw: 6 }], [L({ en: 'Add shadow text', ar: 'أضف نصا بظل' }), 'Big shadow', 0.1, { sh: 12, sx: 0, sy: 8, sc: '#000000', color: a }], [L({ en: 'Add curved text', ar: 'أضف نصا منحنيا' }), 'CURVED TEXT ON AN ARC', 0.05, { curve: 60, ls: 4, align: 'center' }],
  ];
  return (
    <Stack gap={2}><Text tone="text-muted">{L({ en: 'Click to add. Change the font, colour and style on the right.', ar: 'انقر للإضافة. غيّر الخط واللون والنمط من اليمين.' })}</Text>
      {presets.map(([label, text, size, o]) => <Button key={label} variant="secondary" label={label} onPress={() => ctx.add({ ...makeEl('text', W, H), ...T(text, size, o), h: Math.round(W * size * 1.4), y: Math.round(H * 0.15) })} />)}
      <Text variant="h3" level={3}>{L({ en: 'Font pairings', ar: 'تركيبات خطوط' })}</Text>
      {[['Georgia', 'Inter'], ['Trebuchet MS', 'Georgia'], ['Verdana', 'Times New Roman']].filter(([h, b]) => ctx.free || (ctx.fonts.includes(h!) && ctx.fonts.includes(b!))).map(([h, b]) => <Button key={`${h}${b}`} variant="ghost" label={`${h} + ${b}`} accessibilityLabel={`${L({ en: 'Add pairing', ar: 'إضافة تركيبة' })} ${h} ${b}`} onPress={() => { ctx.add({ ...makeEl('text', W, H), ...T('Headline', 0.08, { font: h, weight: 700 }), h: Math.round(W * 0.11), y: Math.round(H * 0.15) }); ctx.add({ ...makeEl('text', W, H), ...T('Supporting line goes here.', 0.03, { font: b, weight: 400 }), h: Math.round(W * 0.05), y: Math.round(H * 0.15 + W * 0.13) }); }} />)}
    </Stack>
  );
}

export function PhotosPanel({ ctx }: { ctx: PanelCtx }) {
  const { L } = useI18n(); const { W, H } = ctx; const [err, setErr] = useState(false);
  return (
    <Stack gap={2}><Text tone="text-muted">{L({ en: 'Upload your own pictures (PNG, JPG or WebP). They are shrunk to fit and stored inside the design. No stock library is connected.', ar: 'ارفع صورك (PNG أو JPG أو WebP). تُصغّر لتناسب وتُحفظ داخل التصميم. لا توجد مكتبة صور جاهزة.' })}</Text>
      {err ? <Banner tone="warning" body={L({ en: 'Picture upload works in the web app.', ar: 'رفع الصور متاح في تطبيق الويب.' })} /> : null}
      <Button label={L({ en: 'Upload a picture', ar: 'ارفع صورة' })} onPress={() => void pickImage().then((s) => { if (!s) { setErr(true); return; } setErr(false); ctx.add({ ...makeEl('image', W, H), src: s }); })} testID="upload-image" />
      <Button variant="secondary" label={L({ en: 'Add empty picture frame', ar: 'أضف إطار صورة فارغ' })} onPress={() => ctx.add({ ...makeEl('image', W, H), name: 'Picture frame' })} />
      <Button variant="secondary" label={L({ en: 'Add round picture frame', ar: 'أضف إطار صورة دائري' })} onPress={() => { const s = Math.round(W * 0.4); ctx.add({ ...makeEl('image', W, H), w: s, h: s, radius: s / 2, name: 'Round frame' }); }} /></Stack>
  );
}

export function BackgroundPanel({ ctx }: { ctx: PanelCtx }) {
  const { L } = useI18n(); const p = ctx.page; const g = (a: string, b: string) => ({ bg: a, bg2: b, bga: 90 }); const [c1, c2] = [ctx.palette[0] ?? '#2f6fb3', ctx.palette[1] ?? '#b25e1a'];
  const grads = [g(c1, c2), g(c2, c1), g('#111827', c1), g(c1, '#ffffff'), g('#f3f4f6', '#ffffff')];
  return (
    <Stack gap={3}><ColorField label={L({ en: 'Page colour', ar: 'لون الصفحة' })} value={p.bg} onChange={(v) => ctx.setPage({ bg: v })} palette={ctx.palette} free={ctx.free} />
      <Stack gap={1}><Text variant="h3" level={3}>{L({ en: 'Gradient', ar: 'تدرج' })}</Text><HRow gap={1} wrap>
        {grads.map((x, i) => tile(<View style={{ width: '100%', height: '100%', backgroundColor: x.bg }}><View style={{ position: 'absolute', right: 0, bottom: 0, width: '60%', height: '60%', backgroundColor: x.bg2, opacity: 0.8 }} /></View>, `${L({ en: 'Gradient', ar: 'تدرج' })} ${i + 1}`, () => ctx.setPage(x)))}
        <Button size="sm" variant="ghost" label={L({ en: 'No gradient', ar: 'بدون تدرج' })} onPress={() => ctx.setPage({ bg2: undefined, bga: undefined })} /></HRow>
        {p.bg2 ? <HRow gap={1} wrap>{[0, 45, 90, 135, 180].map((a) => <Chip key={a} label={`${a}°`} on={(p.bga ?? 90) === a} a11y={`${L({ en: 'Gradient angle', ar: 'زاوية التدرج' })} ${a}`} onPress={() => ctx.setPage({ bga: a })} />)}</HRow> : null}</Stack>
      <Stack gap={1}><Text variant="h3" level={3}>{L({ en: 'Pattern', ar: 'نقش' })}</Text><HRow gap={1} wrap>{([undefined, 'dots', 'stripes', 'grid'] as const).map((k) => <Chip key={k ?? 'none'} label={k ? ({ dots: L({ en: 'Dots', ar: 'نقاط' }), stripes: L({ en: 'Stripes', ar: 'خطوط' }), grid: L({ en: 'Grid', ar: 'شبكة' }) })[k] : L({ en: 'None', ar: 'بدون' })} on={p.pat === k} onPress={() => ctx.setPage({ pat: k, patc: k ? p.patc ?? '#000000' : undefined })} />)}</HRow>
        {p.pat ? <ColorField label={L({ en: 'Pattern colour', ar: 'لون النقش' })} value={p.patc} onChange={(v) => ctx.setPage({ patc: v })} palette={ctx.palette} free={ctx.free} /> : null}</Stack></Stack>
  );
}

export function LayersPanel({ ctx }: { ctx: PanelCtx }) {
  const { L } = useI18n(); const els = ctx.page.els; const move = (id: string, d: -1 | 1) => { const i = els.findIndex((e) => e.id === id); const j = i + d; if (i < 0 || j < 0 || j >= els.length) return; const a = [...els]; [a[i], a[j]] = [a[j]!, a[i]!]; ctx.setEls(a); };
  if (!els.length) return <Text tone="text-muted">{L({ en: 'Nothing on this page yet. Add text, a shape or a picture.', ar: 'لا شيء في هذه الصفحة بعد. أضف نصا أو شكلا أو صورة.' })}</Text>;
  return (
    <Stack gap={1}>{[...els].reverse().map((e) => { const nm = e.name ?? (e.type === 'shape' ? SHAPES[e.shape ?? '']?.en : undefined) ?? L({ en: TYPE_NAME[e.type][0], ar: TYPE_NAME[e.type][1] }); const lab = `${nm}${e.type === 'text' ? `: ${(e.text ?? '').slice(0, 18)}` : ''}`;
      return <HRow key={e.id} gap={1}><View style={{ flex: 1 }}><Button size="sm" variant={ctx.sel.includes(e.id) ? 'primary' : 'ghost'} label={`${lab}${e.locked ? ' 🔒' : e.zone === 'locked' ? ' 🔒' : e.zone === 'editable' ? ' ✎' : ''}`} accessibilityLabel={`${L({ en: 'Layer', ar: 'طبقة' })} ${lab}`} onPress={() => ctx.select([e.id])} /></View>
        <Button size="sm" variant="ghost" label="↑" accessibilityLabel={`${L({ en: 'Move forward', ar: 'تقديم' })} ${lab}`} onPress={() => move(e.id, 1)} /><Button size="sm" variant="ghost" label="↓" accessibilityLabel={`${L({ en: 'Move backward', ar: 'تأخير' })} ${lab}`} onPress={() => move(e.id, -1)} /></HRow>; })}</Stack>
  );
}

export function BrandPanel({ ctx }: { ctx: PanelCtx }) {
  const { L } = useI18n(); const k = ctx.kit; const has = ctx.selEls.length > 0;
  if (!k) return <Text tone="text-muted">{L({ en: 'No brand kit is attached to this design.', ar: 'لا توجد هوية مرتبطة بهذا التصميم.' })}</Text>;
  const colourKey = (e: El): keyof El => (e.type === 'text' ? 'color' : e.type === 'line' ? 'stroke' : 'fill');
  return (
    <Stack gap={2}><Text variant="h3" level={3}>{k.name}</Text>{k.tone ? <Text tone="text-muted">{L({ en: 'Tone', ar: 'النبرة' })}: {k.tone}</Text> : null}
      {k.brand_only ? <Banner tone="info" body={L({ en: 'This kit is brand-only: only its colours and fonts can be saved.', ar: 'هذه الهوية للعلامة فقط: لا تُحفظ إلا ألوانها وخطوطها.' })} /> : null}
      {ctx.bad.length ? <Banner tone="warning" title={L({ en: 'Outside the brand kit', ar: 'خارج هوية العلامة' })} body={ctx.bad.join(', ')} /> : null}
      <Text variant="caption" tone="text-muted">{has ? L({ en: 'Click a colour to apply it to the selection.', ar: 'انقر لونا لتطبيقه على التحديد.' }) : L({ en: 'Select something, then click a colour.', ar: 'حدد عنصرا ثم انقر لونا.' })}</Text>
      <HRow gap={1} wrap>{k.colors.map((c) => tile(<View style={{ width: 52, height: 52, backgroundColor: c.hex }} />, `${c.name} ${c.hex}`, () => { if (has) ctx.setEls(ctx.page.els.map((x) => (ctx.sel.includes(x.id) ? { ...x, [colourKey(x)]: c.hex } : x))); else ctx.setPage({ bg: c.hex }); }, 56, 56))}</HRow>
      <Text variant="h3" level={3}>{L({ en: 'Fonts', ar: 'الخطوط' })}</Text>
      {k.fonts.map((f) => <Button key={f} variant="ghost" label={f} accessibilityLabel={`${L({ en: 'Use font', ar: 'استخدم الخط' })} ${f}`} onPress={() => ctx.setEls(ctx.page.els.map((x) => (ctx.sel.includes(x.id) && x.type === 'text' ? { ...x, font: f } : x)))} />)}
      {k.disclaimer ? <Text variant="caption" tone="text-muted">{L({ en: 'Legal line', ar: 'السطر القانوني' })}: {k.disclaimer}</Text> : null}
    </Stack>
  );
}
