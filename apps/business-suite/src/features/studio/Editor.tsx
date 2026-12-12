import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, View, type LayoutChangeEvent } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { alignEl, brandViolations, FONTS, hashtagsFor, hit, isHex, makeEl, newId, pageToSvg, reorder, resizeScene, SIZES, suggestCaptions, type Align, type El, type ElType, type Scene } from '@/core/studio';
import { api, type BrandKit, type Design, type DesignVersion } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Dialog, Row as HRow, Select, Stack, Text, TextField, useTheme, useWide } from '@/ui';
import { Page, useErrorText } from '../common';
import { canExport, exportDesign, pickImage } from './exportDesign';
import { qrMatrix } from './qr';

const ELNAME: Record<ElType, [string, string]> = { text: ['Text', 'نص'], rect: ['Rectangle', 'مستطيل'], ellipse: ['Circle', 'دائرة'], line: ['Line', 'خط'], image: ['Picture', 'صورة'], qr: ['QR code', 'رمز QR'] };
const num = (v: string, d: number) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

function ColorPick({ label, value, onChange, palette, free }: { label: string; value: string | undefined; onChange: (v: string) => void; palette: string[]; free: boolean }) {
  const sw = [...new Set([...palette, '#ffffff', '#000000'])]; const [draft, setDraft] = useState<string | null>(null);
  return (
    <Stack gap={1}><Text variant="caption" tone="text-muted">{label}</Text>
      <HRow gap={1} wrap>{sw.map((c) => <Button key={c} size="sm" variant={value?.toLowerCase() === c.toLowerCase() ? 'primary' : 'secondary'} label={c} accessibilityLabel={`${label} ${c}`} onPress={() => onChange(c)} />)}</HRow>
      {free ? <TextField label={`${label} hex`} value={draft ?? value ?? ''} onChangeText={(v) => { setDraft(v); if (isHex(v)) onChange(v); }} ltr placeholder="#2f6fb3" /> : null}
    </Stack>
  );
}

export function Editor() {
  const { L } = useI18n(); const { c } = useTheme(); const wide = useWide(); const router = useRouter(); const errText = useErrorText(); const id = String(useLocalSearchParams<{ id: string }>().id ?? '');
  const [d, setD] = useState<Design | null>(null); const [me, setMe] = useState<{ admin: boolean; userId: string } | null>(null); const [kit, setKit] = useState<BrandKit | null>(null); const [scene, setScene] = useState<Scene | null>(null);
  const [pi, setPi] = useState(0); const [sel, setSel] = useState<string | null>(null); const [zoom, setZoom] = useState(1); const [avail, setAvail] = useState(600); const [err, setErr] = useState<string | null>(null); const [status, setStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [dlg, setDlg] = useState<null | 'versions' | 'resize' | 'captions'>(null); const past = useRef<Scene[]>([]); const future = useRef<Scene[]>([]); const [, bump] = useState(0); const lastKey = useRef(''); const lastAt = useRef(0); const ver = useRef(0); const dirty = useRef(false);
  const sceneRef = useRef<Scene | null>(null); sceneRef.current = scene; const dRef = useRef<Design | null>(null); dRef.current = d;

  useEffect(() => { (async () => { try { const [dd, m, ks] = await Promise.all([api.studio.design(id), api.studio.me(), api.studio.kits()]); setD(dd); setScene(dd.scene); ver.current = dd.version; setMe(m); setKit(ks.find((k) => k.id === dd.kit_id) ?? null); } catch (e) { setErr(errText(e)); } })(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = useCallback((next: Scene, key = '') => {
    const cur = sceneRef.current; if (!cur) return; const now = Date.now();
    if (!(key && key === lastKey.current && now - lastAt.current < 1000)) { past.current = [...past.current.slice(-49), cur]; future.current = []; } lastKey.current = key; lastAt.current = now; dirty.current = true; setScene(next); setStatus('unsaved'); bump((n) => n + 1);
  }, []);
  const undo = () => { const p = past.current.pop(); if (!p || !sceneRef.current) return; future.current.push(sceneRef.current); lastKey.current = ''; dirty.current = true; setScene(p); setStatus('unsaved'); bump((n) => n + 1); };
  const redo = () => { const f = future.current.pop(); if (!f || !sceneRef.current) return; past.current.push(sceneRef.current); lastKey.current = ''; dirty.current = true; setScene(f); setStatus('unsaved'); bump((n) => n + 1); };

  const persist = useCallback(async (name?: string) => {
    const dd = dRef.current; const sc = sceneRef.current; if (!dd || !sc) return; setStatus('saving'); setErr(null); dirty.current = false;
    try { const r = await api.studio.save(dd.id, { name: name ?? dd.name, w: dd.w, h: dd.h, kit_id: dd.kit_id, scene: sc }, ver.current); ver.current = r.version; setD((x) => (x ? { ...x, name: name ?? x.name, version: r.version } : x)); setStatus(dirty.current ? 'unsaved' : 'saved'); }
    catch (e) { dirty.current = true; setStatus('unsaved'); setErr(errText(e)); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (status !== 'unsaved' || !dirty.current) return; const t = setTimeout(() => void persist(), 1200); return () => clearTimeout(t); }, [scene, status, persist]);

  const isTplCopy = !!d?.template_id; const editableEl = useCallback((e: El) => !e.locked && !(isTplCopy && e.zone === 'locked'), [isTplCopy]);
  const page = scene?.pages[pi]; const el = page?.els.find((e) => e.id === sel) ?? null; const W = d?.w ?? 1; const H = d?.h ?? 1;
  const fit = Math.min(avail / W, (wide ? 720 : 520) / H); const scale = Math.max(0.05, fit * zoom);
  const patchEl = (eid: string, p: Partial<El>, key = '') => { if (!scene) return; commit({ pages: scene.pages.map((pg, i) => (i === pi ? { ...pg, els: pg.els.map((e) => (e.id === eid ? { ...e, ...p } : e)) } : pg)) }, key ? `${key}:${eid}` : ''); };
  const setEls = (els: El[]) => { if (scene) commit({ pages: scene.pages.map((pg, i) => (i === pi ? { ...pg, els } : pg)) }); };
  const add = (t: ElType, extra: Partial<El> = {}) => { if (!page || isTplCopy && false) return; const e = { ...makeEl(t, W, H), ...extra }; setEls([...page.els, e]); setSel(e.id); };

  const drag = useRef<{ id: string; ox: number; oy: number; ow: number; oh: number; mode: 'move' | 'resize'; start: Scene; moved: boolean } | null>(null);
  const live = (eid: string, p: Partial<El>) => { const sc = sceneRef.current; if (!sc) return; const next = { pages: sc.pages.map((pg, i) => (i === pi ? { ...pg, els: pg.els.map((e) => (e.id === eid ? { ...e, ...p } : e)) } : pg)) }; sceneRef.current = next; setScene(next); };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => { const sc = sceneRef.current; if (!sc) return; const pg = sc.pages[pi]!; const t = hit(pg, e.nativeEvent.locationX / scale, e.nativeEvent.locationY / scale); setSel(t?.id ?? null); drag.current = t && editableEl(t) ? { id: t.id, ox: t.x, oy: t.y, ow: t.w, oh: t.h, mode: 'move', start: sc, moved: false } : null; },
    onPanResponderMove: (_, g) => { const s = drag.current; if (!s) return; if (Math.abs(g.dx) + Math.abs(g.dy) > 2) s.moved = true; if (s.moved) live(s.id, { x: Math.round(s.ox + g.dx / scale), y: Math.round(s.oy + g.dy / scale) }); },
    onPanResponderRelease: () => { const s = drag.current; drag.current = null; if (s?.moved) { past.current = [...past.current.slice(-49), s.start]; future.current = []; dirty.current = true; setStatus('unsaved'); bump((n) => n + 1); } },
  }), [scale, pi, editableEl]); // eslint-disable-line react-hooks/exhaustive-deps
  const handle = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { const sc = sceneRef.current; const e = sc?.pages[pi]?.els.find((x) => x.id === sel); if (!sc || !e) return; drag.current = { id: e.id, ox: e.x, oy: e.y, ow: e.w, oh: e.h, mode: 'resize', start: sc, moved: false }; },
    onPanResponderMove: (_, g) => { const s = drag.current; if (!s || s.mode !== 'resize') return; s.moved = true; live(s.id, { w: Math.max(10, Math.round(s.ow + g.dx / scale)), h: Math.max(10, Math.round(s.oh + g.dy / scale)) }); },
    onPanResponderRelease: () => { const s = drag.current; drag.current = null; if (s?.moved) { past.current = [...past.current.slice(-49), s.start]; future.current = []; dirty.current = true; setStatus('unsaved'); bump((n) => n + 1); } },
  }), [scale, pi, sel]); // eslint-disable-line react-hooks/exhaustive-deps

  const palette = (kit?.colors ?? []).map((x) => x.hex); const brandOnly = !!kit?.brand_only; const fonts = brandOnly ? (kit?.fonts ?? []) : [...new Set([...(kit?.fonts ?? []), ...FONTS])];
  const bad = kit?.brand_only && scene ? brandViolations(scene, palette, kit.fonts) : [];
  const svg = useMemo(() => (page ? pageToSvg(page, W, H, qrMatrix) : ''), [page, W, H]);
  const title = d?.name ?? L({ en: 'Design', ar: 'تصميم' });
  if (!d || !scene || !page) return <Page title={title}>{err ? <Banner tone="danger" body={err} /> : <Text>…</Text>}</Page>;
  const tplAdmin = !!me?.admin && d.is_template; const mayZone = tplAdmin || (!!me?.admin && !d.template_id);

  const props = el ? (
    <Card style={{ gap: 8 }}>
      <Text variant="h3" level={2}>{L({ en: ELNAME[el.type][0], ar: ELNAME[el.type][1] })}{!editableEl(el) ? ` · ${L({ en: 'locked', ar: 'مقفل' })}` : ''}</Text>
      {editableEl(el) ? <Stack gap={2}>
        <HRow gap={2} wrap>{(['x', 'y', 'w', 'h'] as const).map((k) => <View key={k} style={{ width: 82 }}><TextField label={k === 'x' ? 'X' : k === 'y' ? 'Y' : k === 'w' ? L({ en: 'Width', ar: 'العرض' }) : L({ en: 'Height', ar: 'الارتفاع' })} value={String(el[k])} onChangeText={(v) => patchEl(el.id, { [k]: num(v, el[k]) }, k)} ltr inputMode="numeric" /></View>)}
          <View style={{ width: 82 }}><TextField label={L({ en: 'Rotate', ar: 'تدوير' })} value={String(el.rot ?? 0)} onChangeText={(v) => patchEl(el.id, { rot: num(v, 0) }, 'rot')} ltr inputMode="numeric" /></View><View style={{ width: 82 }}><TextField label={L({ en: 'Opacity %', ar: 'الشفافية %' })} value={String(Math.round((el.opacity ?? 1) * 100))} onChangeText={(v) => patchEl(el.id, { opacity: Math.max(0, Math.min(1, num(v, 100) / 100)) }, 'op')} ltr inputMode="numeric" /></View></HRow>
        {el.type === 'text' ? <>
          <TextField label={L({ en: 'Text', ar: 'النص' })} value={el.text ?? ''} onChangeText={(v) => patchEl(el.id, { text: v }, 'text')} multiline testID="el-text" />
          <HRow gap={2} wrap><View style={{ minWidth: 150, flex: 1 }}><Select label={L({ en: 'Font', ar: 'الخط' })} value={el.font ?? 'Inter'} onChange={(v) => patchEl(el.id, { font: v })} options={fonts.map((f) => ({ value: f, label: f }))} /></View><View style={{ width: 82 }}><TextField label={L({ en: 'Size', ar: 'الحجم' })} value={String(el.size ?? 32)} onChangeText={(v) => patchEl(el.id, { size: Math.max(6, Math.min(600, num(v, 32))) }, 'size')} ltr inputMode="numeric" /></View></HRow>
          <HRow gap={2} wrap><View style={{ minWidth: 110, flex: 1 }}><Select label={L({ en: 'Weight', ar: 'السماكة' })} value={String(el.weight ?? 400)} onChange={(v) => patchEl(el.id, { weight: Number(v) })} options={[{ value: '400', label: L({ en: 'Regular', ar: 'عادي' }) }, { value: '700', label: L({ en: 'Bold', ar: 'عريض' }) }]} /></View><View style={{ minWidth: 110, flex: 1 }}><Select label={L({ en: 'Align', ar: 'المحاذاة' })} value={el.align ?? 'left'} onChange={(v) => patchEl(el.id, { align: v as El['align'] })} options={[{ value: 'left', label: L({ en: 'Left', ar: 'يسار' }) }, { value: 'center', label: L({ en: 'Centre', ar: 'وسط' }) }, { value: 'right', label: L({ en: 'Right', ar: 'يمين' }) }]} /></View>
            <View style={{ minWidth: 110, flex: 1 }}><Select label={L({ en: 'Direction', ar: 'الاتجاه' })} value={el.dir ?? 'ltr'} onChange={(v) => patchEl(el.id, { dir: v as 'ltr' | 'rtl' })} options={[{ value: 'ltr', label: L({ en: 'Left to right', ar: 'يسار إلى يمين' }) }, { value: 'rtl', label: L({ en: 'Right to left', ar: 'يمين إلى يسار' }) }]} /></View></HRow>
          <ColorPick label={L({ en: 'Text colour', ar: 'لون النص' })} value={el.color} onChange={(v) => patchEl(el.id, { color: v })} palette={palette} free={!brandOnly} /></> : null}
        {el.type === 'rect' || el.type === 'ellipse' ? <><ColorPick label={L({ en: 'Fill', ar: 'التعبئة' })} value={el.fill} onChange={(v) => patchEl(el.id, { fill: v })} palette={palette} free={!brandOnly} />{el.type === 'rect' ? <View style={{ width: 110 }}><TextField label={L({ en: 'Corner radius', ar: 'استدارة الزوايا' })} value={String(el.radius ?? 0)} onChangeText={(v) => patchEl(el.id, { radius: Math.max(0, num(v, 0)) }, 'rad')} ltr inputMode="numeric" /></View> : null}</> : null}
        {el.type === 'line' ? <ColorPick label={L({ en: 'Line colour', ar: 'لون الخط' })} value={el.stroke} onChange={(v) => patchEl(el.id, { stroke: v })} palette={palette} free={!brandOnly} /> : null}
        {el.type === 'qr' ? <TextField label={L({ en: 'Link or text in the code', ar: 'الرابط أو النص داخل الرمز' })} value={el.data ?? ''} onChangeText={(v) => patchEl(el.id, { data: v.slice(0, 300) }, 'qr')} ltr /> : null}
        {el.type === 'image' ? <Button size="sm" variant="secondary" label={L({ en: 'Choose picture', ar: 'اختر صورة' })} onPress={() => void pickImage().then((s) => s && patchEl(el.id, { src: s }))} /> : null}
        <HRow gap={1} wrap>{(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'] as Align[]).map((a) => <Button key={a} size="sm" variant="ghost" label={({ left: L({ en: 'Align left', ar: 'محاذاة يسار' }), hcenter: L({ en: 'Centre across', ar: 'توسيط أفقي' }), right: L({ en: 'Align right', ar: 'محاذاة يمين' }), top: L({ en: 'Align top', ar: 'محاذاة أعلى' }), vcenter: L({ en: 'Centre down', ar: 'توسيط رأسي' }), bottom: L({ en: 'Align bottom', ar: 'محاذاة أسفل' }) })[a]} onPress={() => { const n = alignEl(el, a, W, H); patchEl(el.id, { x: n.x, y: n.y }); }} />)}</HRow>
        <HRow gap={1} wrap>{(['front', 'up', 'down', 'back'] as const).map((o) => <Button key={o} size="sm" variant="ghost" label={({ front: L({ en: 'To front', ar: 'إلى الأمام' }), up: L({ en: 'Forward', ar: 'للأمام' }), down: L({ en: 'Backward', ar: 'للخلف' }), back: L({ en: 'To back', ar: 'إلى الخلف' }) })[o]} onPress={() => setEls(reorder(page.els, el.id, o))} />)}
          <Button size="sm" variant="ghost" label={L({ en: 'Duplicate', ar: 'تكرار' })} onPress={() => { const n = { ...el, id: newId(), x: el.x + 20, y: el.y + 20, zone: undefined }; setEls([...page.els, n]); setSel(n.id); }} /><Button size="sm" variant="ghost" label={L({ en: 'Delete element', ar: 'حذف العنصر' })} onPress={() => { setEls(page.els.filter((x) => x.id !== el.id)); setSel(null); }} testID="el-delete" /></HRow>
      </Stack> : null}
      <HRow gap={2} wrap>{!(isTplCopy && el.zone === 'locked') ? <Button size="sm" variant="secondary" label={el.locked ? L({ en: 'Unlock element', ar: 'فك القفل' }) : L({ en: 'Lock element', ar: 'قفل العنصر' })} onPress={() => patchEl(el.id, { locked: !el.locked })} /> : null}
        {mayZone ? <View style={{ minWidth: 190 }}><Select label={L({ en: 'Template zone', ar: 'منطقة القالب' })} value={el.zone ?? ''} onChange={(v) => patchEl(el.id, { zone: v ? (v as 'locked' | 'editable') : undefined })} placeholder={L({ en: 'Not set', ar: 'غير محدد' })} options={[{ value: 'locked', label: L({ en: 'Locked for staff', ar: 'مقفلة للموظفين' }) }, { value: 'editable', label: L({ en: 'Editable by staff', ar: 'قابلة للتعديل' }) }]} /></View> : null}</HRow>
    </Card>) : null;

  return (
    <Page title={title} actions={<HRow gap={2} wrap><Badge tone={status === 'saved' ? 'success' : status === 'saving' ? 'info' : 'warning'} label={status === 'saved' ? L({ en: 'Saved', ar: 'تم الحفظ' }) : status === 'saving' ? L({ en: 'Saving…', ar: 'جارٍ الحفظ…' }) : L({ en: 'Unsaved', ar: 'غير محفوظ' })} /><Button variant="secondary" label={L({ en: 'Back to designs', ar: 'العودة للتصاميم' })} onPress={() => router.push('/crm/studio' as never)} /></HRow>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      {isTplCopy ? <Banner tone="info" body={L({ en: 'This design came from a template. Locked parts cannot be changed; edit the open parts.', ar: 'جاء هذا التصميم من قالب. لا يمكن تغيير الأجزاء المقفلة؛ عدّل الأجزاء المفتوحة.' })} /> : null}
      {d.is_template ? <Banner tone="warning" body={L({ en: 'You are editing a template. Mark each element as locked or editable for staff.', ar: 'أنت تعدّل قالبا. حدد كل عنصر كمقفل أو قابل للتعديل للموظفين.' })} /> : null}
      {bad.length ? <Banner tone="warning" title={L({ en: 'Outside the brand kit', ar: 'خارج هوية العلامة' })} body={bad.join(', ')} /> : null}
      <HRow gap={2} wrap>
        <TextField label={L({ en: 'Design name', ar: 'اسم التصميم' })} value={d.name} onChangeText={(v) => { setD({ ...d, name: v }); dirty.current = true; setStatus('unsaved'); }} />
        <Button size="sm" variant="secondary" label={L({ en: 'Undo', ar: 'تراجع' })} disabled={!past.current.length} onPress={undo} testID="undo" /><Button size="sm" variant="secondary" label={L({ en: 'Redo', ar: 'إعادة' })} disabled={!future.current.length} onPress={redo} />
        <Button size="sm" variant="secondary" label={L({ en: 'Zoom out', ar: 'تصغير' })} onPress={() => setZoom(Math.max(0.3, zoom - 0.2))} /><Button size="sm" variant="secondary" label={L({ en: 'Zoom in', ar: 'تكبير' })} onPress={() => setZoom(Math.min(3, zoom + 0.2))} />
        <Button size="sm" variant="secondary" label={L({ en: 'Versions', ar: 'النسخ' })} onPress={() => setDlg('versions')} testID="open-versions" /><Button size="sm" variant="secondary" label={L({ en: 'Resize', ar: 'تغيير المقاس' })} onPress={() => setDlg('resize')} /><Button size="sm" variant="secondary" label={L({ en: 'Caption ideas', ar: 'أفكار للنص' })} onPress={() => setDlg('captions')} />
        {me?.admin && !d.template_id ? <Button size="sm" variant="secondary" label={d.is_template ? L({ en: 'Stop being a template', ar: 'إلغاء كقالب' }) : L({ en: 'Save as template', ar: 'حفظ كقالب' })} onPress={() => void (async () => { try { await persist(); await api.studio.setTemplate(d.id, !d.is_template); setD({ ...d, is_template: !d.is_template }); } catch (e) { setErr(errText(e)); } })()} testID="toggle-template" /> : null}
      </HRow>
      <HRow gap={2} wrap>{(['png', 'jpg', 'svg', 'pdf'] as const).map((k) => <Button key={k} size="sm" variant="ghost" label={`${L({ en: 'Export', ar: 'تصدير' })} ${k.toUpperCase()}`} disabled={!canExport()} onPress={() => void exportDesign(k, scene, pi, W, H, d.name).catch((e) => setErr(String(e.message ?? e)))} testID={`export-${k}`} />)}{!canExport() ? <Text variant="caption" tone="text-muted">{L({ en: 'Export works in the web app.', ar: 'التصدير متاح في تطبيق الويب.' })}</Text> : null}</HRow>
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 16, alignItems: 'flex-start' }}>
        <View style={{ width: wide ? 150 : '100%' }}><Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Add', ar: 'إضافة' })}</Text>
          <HRow gap={1} wrap>{(['text', 'rect', 'ellipse', 'line', 'image', 'qr'] as ElType[]).map((t) => <Button key={t} size="sm" variant="secondary" label={`${L({ en: 'Add', ar: 'إضافة' })} ${L({ en: ELNAME[t][0], ar: ELNAME[t][1] }).toLowerCase()}`} onPress={() => add(t, t === 'text' ? { font: kit?.fonts[0] ?? 'Inter', color: palette[2] ?? '#111111' } : t === 'rect' || t === 'ellipse' ? { fill: palette[0] ?? '#2f6fb3' } : {})} />)}</HRow>
          <Text variant="h3" level={2}>{L({ en: 'Background', ar: 'الخلفية' })}</Text><ColorPick label={L({ en: 'Page colour', ar: 'لون الصفحة' })} value={page.bg} onChange={(v) => commit({ pages: scene.pages.map((p, i) => (i === pi ? { ...p, bg: v } : p)) })} palette={palette} free={!brandOnly} /></Card></View>
        <View style={{ flex: 1, minWidth: 0, width: wide ? undefined : '100%', gap: 8 }} onLayout={(e: LayoutChangeEvent) => setAvail(Math.max(200, e.nativeEvent.layout.width - 8))}>
          <HRow gap={2} wrap>{scene.pages.map((p, i) => <Button key={p.id} size="sm" variant={i === pi ? 'primary' : 'secondary'} label={`${L({ en: 'Page', ar: 'صفحة' })} ${i + 1}`} onPress={() => { setPi(i); setSel(null); }} />)}<Button size="sm" variant="ghost" label={L({ en: 'Add page', ar: 'إضافة صفحة' })} onPress={() => { commit({ pages: [...scene.pages, { id: newId('p'), bg: '#ffffff', els: [] }] }); setPi(scene.pages.length); }} />{scene.pages.length > 1 ? <Button size="sm" variant="ghost" label={L({ en: 'Delete page', ar: 'حذف الصفحة' })} onPress={() => { commit({ pages: scene.pages.filter((_, i) => i !== pi) }); setPi(Math.max(0, pi - 1)); }} /> : null}</HRow>
          <View style={{ overflow: 'scroll' as never, maxWidth: '100%', backgroundColor: c['surface-2'], padding: 4 }}>
            <View style={{ width: W * scale, height: H * scale }} role="group" accessibilityLabel={L({ en: 'Design canvas', ar: 'لوحة التصميم' })} testID="canvas">
              <SvgXml xml={svg} width={W * scale} height={H * scale} pointerEvents="none" />
              <View style={{ position: 'absolute', left: 0, top: 0, width: W * scale, height: H * scale }} {...pan.panHandlers}>
                {el ? <View pointerEvents="none" style={{ position: 'absolute', left: el.x * scale - 1, top: Math.min(el.y, el.y + el.h) * scale - 1, width: el.w * scale + 2, height: Math.max(el.h, 2) * scale + 2, borderWidth: 2, borderColor: '#2f6fb3', borderStyle: 'dashed' }} /> : null}
                {el && el.type !== 'line' && editableEl(el) ? <View {...handle.panHandlers} accessibilityLabel={L({ en: 'Resize', ar: 'تغيير الحجم' })} style={{ position: 'absolute', left: (el.x + el.w) * scale - 9, top: (el.y + el.h) * scale - 9, width: 18, height: 18, borderRadius: 9, backgroundColor: '#2f6fb3', borderWidth: 2, borderColor: '#ffffff' }} /> : null}
              </View>
            </View>
          </View>
        </View>
        <View style={{ width: wide ? 330 : '100%', gap: 12 }}>
          {props}
          <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Layers', ar: 'الطبقات' })}</Text>{[...page.els].reverse().map((e) => <Button key={e.id} size="sm" variant={e.id === sel ? 'primary' : 'ghost'} label={`${e.name ?? L({ en: ELNAME[e.type][0], ar: ELNAME[e.type][1] })}${e.type === 'text' ? `: ${(e.text ?? '').slice(0, 18)}` : ''}${e.zone ? ` · ${e.zone === 'locked' ? '🔒' : '✎'}` : ''}`} accessibilityLabel={`${L({ en: 'Layer', ar: 'طبقة' })} ${e.name ?? L({ en: ELNAME[e.type][0], ar: ELNAME[e.type][1] })} ${e.type === 'text' ? (e.text ?? '').slice(0, 18) : ''}`} onPress={() => setSel(e.id)} />)}{page.els.length === 0 ? <Text tone="text-muted">{L({ en: 'Nothing on this page yet. Add text, a shape or a picture.', ar: 'لا شيء في هذه الصفحة بعد. أضف نصا أو شكلا أو صورة.' })}</Text> : null}</Card>
        </View>
      </View>
      {dlg === 'versions' ? <Versions design={d} onClose={() => setDlg(null)} onRestore={(s) => { commit(s); setDlg(null); }} onErr={setErr} flush={() => persist()} /> : null}
      {dlg === 'resize' ? <ResizeDlg design={d} scene={scene} onClose={() => setDlg(null)} onDone={(nid) => router.push(`/crm/studio/${nid}` as never)} onErr={setErr} /> : null}
      {dlg === 'captions' ? <Captions kit={kit} onClose={() => setDlg(null)} onUse={(t) => { add('text', { text: t, size: Math.round(W * 0.03), weight: 400, w: Math.round(W * 0.8), h: 200 }); setDlg(null); }} /> : null}
    </Page>
  );
}

function Versions({ design, onClose, onRestore, onErr, flush }: { design: Design; onClose: () => void; onRestore: (s: Scene) => void; onErr: (m: string | null) => void; flush: () => Promise<void> }) {
  const { L, dateTime } = useI18n(); const errText = useErrorText(); const [list, setList] = useState<DesignVersion[]>([]); const [name, setName] = useState('');
  const load = () => api.studio.versions(design.id).then(setList).catch((e) => onErr(errText(e))); useEffect(() => { void flush().then(load); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog title={L({ en: 'Versions', ar: 'النسخ' })} size="md" onClose={onClose} footer={<Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />}>
      <Stack gap={3}><HRow gap={2} wrap><View style={{ flex: 1, minWidth: 180 }}><TextField label={L({ en: 'Name this version', ar: 'سمِّ هذه النسخة' })} value={name} onChangeText={setName} /></View><Button label={L({ en: 'Save version', ar: 'حفظ نسخة' })} disabled={!name.trim()} onPress={() => void api.studio.snapshot(design.id, name).then(() => { setName(''); return load(); }).catch((e) => onErr(errText(e)))} testID="save-version" /></HRow>
        {list.map((v) => <HRow key={v.id} gap={2} wrap><Text>{v.name || L({ en: 'Autosave', ar: 'حفظ تلقائي' })} · {dateTime(v.created_at)}</Text><Button size="sm" variant="secondary" label={L({ en: 'Restore', ar: 'استعادة' })} accessibilityLabel={`${L({ en: 'Restore', ar: 'استعادة' })} ${v.name || L({ en: 'Autosave', ar: 'حفظ تلقائي' })} ${v.n}`} onPress={() => onRestore(v.scene)} /></HRow>)}</Stack>
    </Dialog>
  );
}

function ResizeDlg({ design, scene, onClose, onDone, onErr }: { design: Design; scene: Scene; onClose: () => void; onDone: (id: string) => void; onErr: (m: string | null) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [k, setK] = useState('ig-story');
  const go = async () => { const p = SIZES.find((x) => x.key === k)!; try { const r = await api.studio.save(null, { name: `${design.name.slice(0, 90)} (${p.en})`, w: p.w, h: p.h, kit_id: design.kit_id, scene: resizeScene(scene, design.w, design.h, p.w, p.h) }, null); onDone(r.id); } catch (e) { onErr(errText(e)); onClose(); } };
  return (
    <Dialog title={L({ en: 'Resize to another format', ar: 'تغيير المقاس إلى صيغة أخرى' })} size="sm" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Make a resized copy', ar: 'إنشاء نسخة بالمقاس' })} onPress={() => void go()} testID="do-resize" /></>}>
      <Stack gap={2}><Text tone="text-muted">{L({ en: 'Everything scales together and is centred. Your original stays as it is.', ar: 'يتغير حجم كل شيء معا ويتوسط. يبقى الأصل كما هو.' })}</Text><Select label={L({ en: 'New format', ar: 'الصيغة الجديدة' })} value={k} onChange={setK} options={SIZES.map((x) => ({ value: x.key, label: `${L({ en: x.en, ar: x.ar })} (${x.w}×${x.h})` }))} /></Stack>
    </Dialog>
  );
}

function Captions({ kit, onClose, onUse }: { kit: BrandKit | null; onClose: () => void; onUse: (t: string) => void }) {
  const { L } = useI18n(); const [brief, setBrief] = useState(''); const [lang, setLang] = useState<'en' | 'ar'>('en'); const caps = suggestCaptions(brief, lang, kit?.disclaimer ?? ''); const tags = brief.trim() ? hashtagsFor(brief, lang) : [];
  return (
    <Dialog title={L({ en: 'Caption ideas', ar: 'أفكار للنص' })} size="md" onClose={onClose} footer={<Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />}>
      <Stack gap={3}><Banner tone="info" body={L({ en: 'These are starting points written by a stand-in writer. Read and change them before you use them.', ar: 'هذه نقاط بداية كتبها كاتب تجريبي. اقرأها وعدّلها قبل استخدامها.' })} /><TextField label={L({ en: 'What is the post about?', ar: 'عن ماذا المنشور؟' })} value={brief} onChangeText={setBrief} testID="caption-brief" />
        <Select label={L({ en: 'Language', ar: 'اللغة' })} value={lang} onChange={(v) => setLang(v as 'en' | 'ar')} options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]} />
        {caps.map((t, i) => <Card key={i} style={{ gap: 6 }}><Text style={{ writingDirection: lang === 'ar' ? 'rtl' : 'ltr' }}>{t}</Text><HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Add to design', ar: 'أضف للتصميم' })} accessibilityLabel={`${L({ en: 'Add to design', ar: 'أضف للتصميم' })} ${i + 1}`} onPress={() => onUse(t)} />{Platform.OS === 'web' ? <Button size="sm" variant="ghost" label={L({ en: 'Copy', ar: 'نسخ' })} accessibilityLabel={`${L({ en: 'Copy', ar: 'نسخ' })} ${i + 1}`} onPress={() => void navigator.clipboard?.writeText(t)} /> : null}</HRow></Card>)}
        {tags.length ? <Text tone="text-muted" style={{ writingDirection: 'ltr' }}>{tags.join(' ')}</Text> : null}</Stack>
    </Dialog>
  );
}
