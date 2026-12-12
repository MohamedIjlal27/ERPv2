import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, ScrollView, Text as RNText, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { ArrowLeft, Bot, BoxSelect, BringToFront, ChevronLeft, Copy, Download, History, Image as ImageIcon, Layers, LayoutTemplate, Magnet, Maximize, Minus, PaintBucket, Plus, Redo2, Scaling, Send, SendToBack, Shapes, ShieldCheck, Sparkles, SwatchBook, Trash2, Type as TypeIcon, Undo2, WandSparkles } from 'lucide-react-native';
import { ACCENT, BAR, Ib, Panel, Pill, RAIL, RailTab, Sep, WORK } from './Chrome';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { bbox, brandViolations, FONTS, hashtagsFor, hit, makeEl, newId, pageToSvg, reorder, resizeScene, SIZES, snapBox, suggestCaptions, textHeight, unionBox, type Box, type El, type Page as DPage, type Scene } from '@/core/studio';
import { api, type BrandKit, type Design, type DesignVersion } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, Dialog, Row as HRow, Select, Stack, Text, TextField, useTheme, useWide } from '@/ui';
import { conform } from '@/core/studioStarters';
import { Page, useErrorText } from '../common';
import { Chip } from './controls';
import { canExport, exportDesign } from './exportDesign';
import { Inspector } from './Inspector';
import { AiPanel, BackgroundPanel, BrandPanel, DoctorPanel, ElementsPanel, SmartPanel, LayersPanel, PhotosPanel, TemplatesPanel, TextPanel, type PanelCtx } from './Panels';
import { qrMatrix } from './qr';
import { SvgView } from './SvgView';
import { ArabicDlg, MergeDlg, PackDlg, ReviewDlg } from './Tools';
import { checkDesign, fixAll, fixIssue, score as scoreOf, type Issue } from '@/core/studioChecks';

type Mode = 'move' | 'marquee' | null;
interface DragState { mode: Mode; ids: string[]; start: Scene; orig: Map<string, El>; box: Box | null; moved: boolean; x0: number; y0: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const TABS = ['templates', 'elements', 'text', 'photos', 'background', 'layers', 'brand', 'doctor', 'smart', 'ai'] as const;
type Tab = (typeof TABS)[number];

/** A grab point on the selection box. dx/dy are screen pixels since the grab. */
function Handle({ left, top, size = 14, round, label, onStart, onMove, onEnd }: { left: number; top: number; size?: number; round?: boolean; label: string; onStart: () => void; onMove: (dx: number, dy: number, shift: boolean) => void; onEnd: () => void }) {
  const pr = useMemo(() => PanResponder.create({ onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false, onPanResponderGrant: () => onStart(), onPanResponderMove: (e, g) => onMove(g.dx, g.dy, !!(e.nativeEvent as unknown as { shiftKey?: boolean }).shiftKey), onPanResponderRelease: () => onEnd(), onPanResponderTerminate: () => onEnd() }), [onStart, onMove, onEnd]);
  return <View {...pr.panHandlers} accessibilityLabel={label} role="button" style={{ position: 'absolute', left: left - size / 2, top: top - size / 2, width: size, height: size, borderRadius: round ? size / 2 : 3, backgroundColor: '#ffffff', borderWidth: 2, borderColor: '#2f6fb3' }} />;
}

export function Editor() {
  const { L } = useI18n(); const { c } = useTheme(); const wide = useWide(); const router = useRouter(); const errText = useErrorText(); const id = String(useLocalSearchParams<{ id: string }>().id ?? '');
  const [d, setD] = useState<Design | null>(null); const [me, setMe] = useState<{ admin: boolean; userId: string } | null>(null); const [kit, setKit] = useState<BrandKit | null>(null); const [scene, setScene] = useState<Scene | null>(null);
  const [pi, setPi] = useState(0); const [sel, setSel] = useState<string[]>([]); const [zoom, setZoom] = useState(1); const [avail, setAvail] = useState(600); const [err, setErr] = useState<string | null>(null); const [status, setStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [tab, setTab] = useState<Tab>('templates'); const [dlg, setDlg] = useState<null | 'versions' | 'resize' | 'captions' | 'export' | 'merge' | 'arabic' | 'pack' | 'review'>(null); const [extra, setExtra] = useState<string[]>([]); const [guides, setGuides] = useState<{ gx: number[]; gy: number[] }>({ gx: [], gy: [] }); const [marquee, setMarquee] = useState<Box | null>(null); const [editing, setEditing] = useState<string | null>(null); const [snapOn, setSnapOn] = useState(true); const [, bump] = useState(0);
  const past = useRef<Scene[]>([]); const future = useRef<Scene[]>([]); const lastKey = useRef(''); const lastAt = useRef(0); const ver = useRef(0); const dirty = useRef(false); const clip = useRef<El[]>([]); const lastTap = useRef({ id: '', at: 0 });
  const sceneRef = useRef<Scene | null>(null); sceneRef.current = scene; const dRef = useRef<Design | null>(null); dRef.current = d; const selRef = useRef<string[]>([]); selRef.current = sel; const piRef = useRef(0); piRef.current = pi;

  useEffect(() => { (async () => { try { const [dd, m, ks] = await Promise.all([api.studio.design(id), api.studio.me(), api.studio.kits()]); setD(dd); setScene(dd.scene); ver.current = dd.version; setMe(m); const k = ks.find((x) => x.id === dd.kit_id) ?? null; setKit(k); if (dd.template_id) setTab('layers'); } catch (e) { setErr(errText(e)); } })(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const touch = () => { dirty.current = true; setStatus('unsaved'); bump((n) => n + 1); };
  const commit = useCallback((next: Scene, key = '') => { const cur = sceneRef.current; if (!cur) return; const now = Date.now(); if (!(key && key === lastKey.current && now - lastAt.current < 1000)) { past.current = [...past.current.slice(-59), cur]; future.current = []; } lastKey.current = key; lastAt.current = now; sceneRef.current = next; setScene(next); touch(); }, []);
  const undo = () => { const p = past.current.pop(); if (!p || !sceneRef.current) return; future.current.push(sceneRef.current); lastKey.current = ''; sceneRef.current = p; setScene(p); setSel([]); touch(); };
  const redo = () => { const f = future.current.pop(); if (!f || !sceneRef.current) return; past.current.push(sceneRef.current); lastKey.current = ''; sceneRef.current = f; setScene(f); setSel([]); touch(); };

  const persist = useCallback(async (name?: string) => {
    const dd = dRef.current; const sc = sceneRef.current; if (!dd || !sc) return; setStatus('saving'); setErr(null); dirty.current = false;
    try { const r = await api.studio.save(dd.id, { name: name ?? dd.name, w: dd.w, h: dd.h, kit_id: dd.kit_id, scene: sc }, ver.current); ver.current = r.version; setD((x) => (x ? { ...x, name: name ?? x.name, version: r.version } : x)); setStatus(dirty.current ? 'unsaved' : 'saved'); }
    catch (e) { dirty.current = true; setStatus('unsaved'); setErr(errText(e)); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (status !== 'unsaved' || !dirty.current) return; const t = setTimeout(() => void persist(), 1200); return () => clearTimeout(t); }, [scene, status, persist]);

  const tplCopy = !!d?.template_id; const editableEl = useCallback((e: El) => !e.locked && !(tplCopy && e.zone === 'locked'), [tplCopy]);
  const page: DPage | undefined = scene?.pages[pi]; const W = d?.w ?? 1; const H = d?.h ?? 1; const els = page?.els ?? [];
  const selEls = els.filter((e) => sel.includes(e.id)); const editableSel = selEls.filter(editableEl);
  const fit = Math.min(avail / W, (wide ? 640 : 460) / H); const scale = Math.max(0.03, fit * zoom);

  const setEls = useCallback((next: El[], key = '') => { const sc = sceneRef.current; if (!sc) return; commit({ pages: sc.pages.map((pg, i) => (i === piRef.current ? { ...pg, els: next } : pg)) }, key); }, [commit]);
  const setPage = useCallback((p: Partial<DPage>) => { const sc = sceneRef.current; if (!sc) return; commit({ pages: sc.pages.map((pg, i) => { if (i !== piRef.current) return pg; const n = { ...pg, ...p } as DPage; for (const k of Object.keys(n) as (keyof DPage)[]) if (n[k] === undefined) delete n[k]; return n; }) }); }, [commit]);
  const patchIds = (ids: string[], f: (e: El) => El, key = '') => { const cur = sceneRef.current?.pages[piRef.current]?.els; if (!cur) return; setEls(cur.map((e) => (ids.includes(e.id) && editableEl(e) ? f(e) : e)), key ? `${key}:${ids.join(',')}` : ''); };
  const add = useCallback((e: El) => { const cur = sceneRef.current?.pages[piRef.current]?.els ?? []; setEls([...cur, e]); setSel([e.id]); }, [setEls]);
  const removeSel = () => { if (!editableSel.length) return; setEls(els.filter((e) => !editableSel.some((s) => s.id === e.id))); setSel([]); };
  const duplicateSel = () => { if (!editableSel.length) return; const copies = editableSel.map((e) => ({ ...e, id: newId(), x: e.x + 24, y: e.y + 24, zone: undefined })); setEls([...els, ...copies]); setSel(copies.map((x) => x.id)); };
  const copySel = () => { clip.current = editableSel.map((e) => ({ ...e })); };
  const paste = () => { if (!clip.current.length) return; const copies = clip.current.map((e) => ({ ...e, id: newId(), x: e.x + 30, y: e.y + 30, zone: undefined })); clip.current = copies.map((x) => ({ ...x })); setEls([...els, ...copies]); setSel(copies.map((x) => x.id)); };
  const nudge = (dx: number, dy: number) => patchIds(sel, (e) => ({ ...e, x: e.x + dx, y: e.y + dy }), 'nudge');

  // keyboard shortcuts (web)
  const kb = useRef<(e: KeyboardEvent) => void>(() => undefined);
  kb.current = (ev) => {
    const t = ev.target as HTMLElement | null; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return; const mod = ev.metaKey || ev.ctrlKey; const k = ev.key.toLowerCase(); const step = ev.shiftKey ? 10 : 1;
    if (mod && k === 'z') { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); } else if (mod && k === 'y') { ev.preventDefault(); redo(); } else if (mod && k === 'd') { ev.preventDefault(); duplicateSel(); } else if (mod && k === 'c') copySel(); else if (mod && k === 'v') paste(); else if (mod && k === 'a') { ev.preventDefault(); setSel(els.filter(editableEl).map((e) => e.id)); }
    else if (k === 'delete' || k === 'backspace') { ev.preventDefault(); removeSel(); } else if (k === 'escape') { setSel([]); setEditing(null); } else if (k === 'arrowleft') { ev.preventDefault(); nudge(-step, 0); } else if (k === 'arrowright') { ev.preventDefault(); nudge(step, 0); } else if (k === 'arrowup') { ev.preventDefault(); nudge(0, -step); } else if (k === 'arrowdown') { ev.preventDefault(); nudge(0, step); }
  };
  useEffect(() => { if (Platform.OS !== 'web') return; const h = (e: KeyboardEvent) => kb.current(e); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);

  // canvas gestures ------------------------------------------------------------------------------------------------------------
  const drag = useRef<DragState | null>(null); const live = (next: El[]) => { const sc = sceneRef.current!; const n = { pages: sc.pages.map((pg, i) => (i === piRef.current ? { ...pg, els: next } : pg)) }; sceneRef.current = n; setScene(n); };
  const endDrag = () => { const s = drag.current; drag.current = null; setGuides({ gx: [], gy: [] }); if (s?.mode === 'marquee') setMarquee(null); if (s?.moved && s.mode === 'move') { past.current = [...past.current.slice(-59), s.start]; future.current = []; touch(); } else if (s?.moved && s.mode === null) { past.current = [...past.current.slice(-59), s.start]; future.current = []; touch(); } };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      const sc = sceneRef.current; if (!sc) return; const pg = sc.pages[piRef.current]!; const x = e.nativeEvent.locationX / scale; const y = e.nativeEvent.locationY / scale; const shift = !!(e.nativeEvent as unknown as { shiftKey?: boolean }).shiftKey;
      const t = hit({ ...pg, els: pg.els.filter(editableEl) }, x, y); setEditing(null);
      if (t) { let ids = selRef.current; if (shift) ids = ids.includes(t.id) ? ids.filter((i) => i !== t.id) : [...ids, t.id]; else if (!ids.includes(t.id)) ids = [t.id]; setSel(ids); const now = Date.now(); const dbl = lastTap.current.id === t.id && now - lastTap.current.at < 400 && t.type === 'text'; lastTap.current = { id: t.id, at: now }; if (dbl) { setEditing(t.id); drag.current = null; return; }
        drag.current = { mode: 'move', ids, start: sc, orig: new Map(pg.els.filter((q) => ids.includes(q.id)).map((q) => [q.id, q])), box: null, moved: false, x0: x, y0: y }; }
      else { if (!shift) setSel([]); lastTap.current = { id: '', at: 0 }; drag.current = { mode: 'marquee', ids: [], start: sc, orig: new Map(), box: null, moved: false, x0: x, y0: y }; }
    },
    onPanResponderMove: (_, g) => {
      const s = drag.current; if (!s) return; const dx = g.dx / scale; const dy = g.dy / scale; if (!s.moved && Math.abs(g.dx) + Math.abs(g.dy) < 3) return; s.moved = true; const pg = s.start.pages[piRef.current]!;
      if (s.mode === 'marquee') { const b: Box = { x: Math.min(s.x0, s.x0 + dx), y: Math.min(s.y0, s.y0 + dy), w: Math.abs(dx), h: Math.abs(dy) }; setMarquee(b); setSel(pg.els.filter((q) => editableEl(q) && (() => { const qb = bbox(q); return qb.x < b.x + b.w && qb.x + qb.w > b.x && qb.y < b.y + b.h && qb.y + qb.h > b.y; })()).map((q) => q.id)); return; }
      const moving = [...s.orig.values()]; if (!moving.length) return; let sx = dx; let sy = dy;
      if (snapOn) { const base = unionBox(moving.map(bbox)); const others = pg.els.filter((q) => !s.orig.has(q.id)).map(bbox); const sn = snapBox({ ...base, x: base.x + dx, y: base.y + dy }, others, W, H, 8 / scale); sx += sn.dx; sy += sn.dy; setGuides({ gx: sn.gx, gy: sn.gy }); }
      live(pg.els.map((q) => (s.orig.has(q.id) ? { ...q, x: Math.round((s.orig.get(q.id)!.x + sx) * 100) / 100, y: Math.round((s.orig.get(q.id)!.y + sy) * 100) / 100 } : q)));
    },
    onPanResponderRelease: endDrag, onPanResponderTerminate: endDrag,
  }), [scale, snapOn, W, H, editableEl]); // eslint-disable-line react-hooks/exhaustive-deps

  // single-element resize / rotate
  const hs = useRef<{ el: El; start: Scene } | null>(null); const hStart = useCallback(() => { const sc = sceneRef.current; const e = sc?.pages[piRef.current]?.els.find((q) => q.id === selRef.current[0]); if (sc && e) hs.current = { el: e, start: sc }; }, []);
  const hEnd = useCallback(() => { const s = hs.current; hs.current = null; setGuides({ gx: [], gy: [] }); if (s) { past.current = [...past.current.slice(-59), s.start]; future.current = []; touch(); } }, []);
  const liveEl = (id: string, p: Partial<El>) => { const cur = sceneRef.current!.pages[piRef.current]!.els; live(cur.map((q) => (q.id === id ? { ...q, ...p } : q))); };
  const resizeHandle = (hx: -1 | 0 | 1, hy: -1 | 0 | 1) => (dx: number, dy: number, shift: boolean) => {
    const s = hs.current; if (!s) return; const e = s.el; const r = ((e.rot ?? 0) * Math.PI) / 180; const ldx = (dx * Math.cos(r) + dy * Math.sin(r)) / scale; const ldy = (-dx * Math.sin(r) + dy * Math.cos(r)) / scale; const h0 = e.type === 'text' ? textHeight(e) : e.h; const corner = hx !== 0 && hy !== 0; const keep = (corner && e.type !== 'line') !== shift && e.type !== 'line' && corner;
    let nw = hx ? Math.max(10, e.w + hx * ldx) : e.w; let nh = hy ? Math.max(10, h0 + hy * ldy) : h0; if (keep || (corner && e.type === 'text')) { const k = Math.max(nw / e.w, nh / h0); nw = e.w * k; nh = h0 * k; }
    const cx = e.x + e.w / 2 + (Math.cos(r) * hx * (nw - e.w) / 2 - Math.sin(r) * hy * (nh - h0) / 2); const cy = e.y + h0 / 2 + (Math.sin(r) * hx * (nw - e.w) / 2 + Math.cos(r) * hy * (nh - h0) / 2); const p: Partial<El> = { w: Math.round(nw * 100) / 100, h: e.type === 'text' ? e.h : Math.round(nh * 100) / 100, x: Math.round((cx - nw / 2) * 100) / 100, y: Math.round((cy - nh / 2) * 100) / 100 };
    if (e.type === 'text' && corner) { p.size = Math.max(6, Math.round((e.size ?? 32) * (nw / e.w))); p.h = Math.round(e.h * (nw / e.w)); } liveEl(e.id, p);
  };
  const rotateHandle = (dx: number, dy: number, shift: boolean) => { const s = hs.current; if (!s) return; const e = s.el; const h0 = e.type === 'text' ? textHeight(e) : e.h; const cx = e.x + e.w / 2; const cy = e.y + h0 / 2; const r = ((e.rot ?? 0) * Math.PI) / 180; const sx = cx + Math.sin(r) * (h0 / 2 + 28 / scale); const sy = cy - Math.cos(r) * (h0 / 2 + 28 / scale); const px = sx + dx / scale; const py = sy + dy / scale; let a = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90; a = ((a + 540) % 360) - 180; const near = Math.round(a / 15) * 15; if (shift || Math.abs(a - near) < 4) a = near; liveEl(e.id, { rot: Math.round(a) }); };

  const applyStarter = (sc0: Scene, sw: number, sh: number) => { const sc = kit?.brand_only ? conform(sc0, kit.colors.map((x) => x.hex)) : sc0; const r = resizeScene(sc, sw, sh, W, H).pages[0]!; const cur = sceneRef.current!.pages[piRef.current]!; commit({ pages: sceneRef.current!.pages.map((pg, i) => (i === piRef.current ? { ...cur, ...r, id: cur.id } : pg)) }); setSel([]); };

  const palette = (kit?.colors ?? []).map((x) => x.hex); const brandOnly = !!kit?.brand_only; const fonts = brandOnly ? (kit?.fonts ?? []) : [...new Set([...(kit?.fonts ?? []), ...FONTS])]; const free = !brandOnly;
  const bad = kit?.brand_only && scene ? brandViolations(scene, palette, kit.fonts) : [];
  const cctx = { W, H, palette, fonts: kit?.fonts ?? [], disclaimer: kit?.disclaimer ?? '', isTemplateCopy: tplCopy, name: d?.name };
  const issues: Issue[] = useMemo(() => (scene ? checkDesign(scene, cctx) : []), [scene, d?.name, kit, tplCopy]); // eslint-disable-line react-hooks/exhaustive-deps
  const xml = useMemo(() => (page ? pageToSvg(page, W, H, qrMatrix) : ''), [page, W, H]);
  const title = d?.name ?? L({ en: 'Design', ar: 'تصميم' });
  if (!d || !scene || !page) return <Page title={title}>{err ? <Banner tone="danger" body={err} /> : <Text>…</Text>}</Page>;
  const reload = async () => { try { const n = await api.studio.design(id); setD((x) => (x ? { ...x, status: n.status, review_note: n.review_note, reviewed_at: n.reviewed_at } : x)); } catch (e) { setErr(errText(e)); } };
  const isOwner = d.owner_id === me?.userId; const canSubmit = !d.is_template && (isOwner || !!me?.admin) && (d.status === 'draft' || d.status === 'changes_requested'); const canDecide = !!me?.admin && d.status === 'in_review' && !isOwner;
  const STATUS: Record<string, [string, string, 'neutral' | 'info' | 'success' | 'warning']> = { draft: ['Draft', 'مسودة', 'neutral'], in_review: ['In review', 'قيد المراجعة', 'info'], approved: ['Approved', 'معتمد', 'success'], changes_requested: ['Changes requested', 'مطلوب تعديل', 'warning'] };
  const tplAdmin = !!me?.admin && d.is_template; const mayZone = tplAdmin || (!!me?.admin && !d.template_id);
  const swatches = free ? [...new Set([...palette, ...extra])] : palette;
  const runFix = (i: Issue) => { const n = fixIssue(scene, i, cctx); if (n !== scene) commit(n); }; const runFixAll = () => { const n = fixAll(scene, cctx); if (JSON.stringify(n) !== JSON.stringify(scene)) commit(n); };
  const focus = (p: number, id?: string) => { setPi(p); setSel(id ? [id] : []); };
  const ctx: PanelCtx = { brandName: kit?.name ?? 'Your brand', aiScene: (fn) => commit(fn(scene)), scene, issues, score: scoreOf(issues), fixIssue: runFix, fixEverything: runFixAll, tool: setDlg, extra, setExtra, focus, tokensUsed: false, W, H, page, kit, palette: swatches, fonts, free, tplCopy, sel, bad, add, setPage, applyStarter, setEls: (n) => setEls(n), select: setSel, patchSel: (p) => patchIds(sel, (e) => ({ ...e, ...p })), selEls };
  const single = selEls.length === 1 ? selEls[0]! : null; const ub = selEls.length ? unionBox(selEls.map(bbox)) : null; const ed = editing ? els.find((e) => e.id === editing) : null;
  const TABNAME: Record<Tab, [string, string]> = { templates: ['Layouts', 'تخطيطات'], elements: ['Elements', 'عناصر'], text: ['Text', 'نص'], photos: ['Photos', 'صور'], background: ['Background', 'الخلفية'], layers: ['Layers', 'الطبقات'], brand: ['Brand', 'العلامة'], doctor: ['Checks', 'الفحص'], smart: ['Smart tools', 'أدوات ذكية'], ai: ['AI assistant', 'المساعد الذكي'] };
  const panel = tab === 'templates' ? <TemplatesPanel ctx={ctx} /> : tab === 'elements' ? <ElementsPanel ctx={ctx} /> : tab === 'text' ? <TextPanel ctx={ctx} /> : tab === 'photos' ? <PhotosPanel ctx={ctx} /> : tab === 'background' ? <BackgroundPanel ctx={ctx} /> : tab === 'layers' ? <LayersPanel ctx={ctx} /> : tab === 'doctor' ? <DoctorPanel ctx={ctx} /> : tab === 'smart' ? <SmartPanel ctx={ctx} /> : tab === 'ai' ? <AiPanel ctx={ctx} /> : <BrandPanel ctx={ctx} />;

  const ICON = { templates: LayoutTemplate, elements: Shapes, text: TypeIcon, photos: ImageIcon, background: PaintBucket, layers: Layers, brand: SwatchBook, doctor: ShieldCheck, smart: WandSparkles, ai: Bot } as const;
  const sz = 20; const wc = '#ffffff'; const fullH = Platform.OS === 'web' ? ({ height: 'calc(100vh - 53px)' } as never) : { flex: 1 };
  const statusBadge = d.is_template ? null : <Badge tone={STATUS[d.status]![2]} label={L({ en: STATUS[d.status]![0], ar: STATUS[d.status]![1] })} />;
  const bar = (
    <View style={{ backgroundColor: BAR, paddingHorizontal: 12, minHeight: 52, paddingVertical: wide ? 0 : 6, flexWrap: wide ? 'nowrap' : 'wrap', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Ib dark icon={<ArrowLeft size={sz} color={wc} />} label={L({ en: 'Back to designs', ar: 'العودة للتصاميم' })} onPress={() => router.push('/crm/studio' as never)} />
      <TextInput value={d.name} onChangeText={(v) => { setD({ ...d, name: v }); touch(); }} accessibilityLabel={L({ en: 'Design name', ar: 'اسم التصميم' })} style={{ color: '#fff', fontSize: 15, fontWeight: '600', minWidth: 120, maxWidth: 260, flexShrink: 1, paddingHorizontal: 8, height: 34, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.08)', outlineStyle: 'none' } as never} />
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>{statusBadge}<Badge tone={status === 'saved' ? 'success' : status === 'saving' ? 'info' : 'warning'} label={status === 'saved' ? L({ en: 'Saved', ar: 'تم الحفظ' }) : status === 'saving' ? L({ en: 'Saving…', ar: 'جارٍ الحفظ…' }) : L({ en: 'Unsaved', ar: 'غير محفوظ' })} /></View>
      <Ib dark icon={<Undo2 size={sz} color={wc} />} label={L({ en: 'Undo', ar: 'تراجع' })} disabled={!past.current.length} onPress={undo} testID="undo" /><Ib dark icon={<Redo2 size={sz} color={wc} />} label={L({ en: 'Redo', ar: 'إعادة' })} disabled={!future.current.length} onPress={redo} />
      <View style={{ flex: 1 }} />
      <Ib dark icon={<ShieldCheck size={sz} color={wc} />} text={String(scoreOf(issues))} label={`${L({ en: 'Checks', ar: 'الفحص' })} ${scoreOf(issues)}`} on={tab === 'doctor'} onPress={() => setTab('doctor')} />
      <Ib dark icon={<History size={sz} color={wc} />} label={L({ en: 'Versions', ar: 'النسخ' })} onPress={() => setDlg('versions')} testID="open-versions" />
      <Ib dark icon={<Scaling size={sz} color={wc} />} label={L({ en: 'Resize', ar: 'تغيير المقاس' })} onPress={() => setDlg('resize')} />
      <Ib dark icon={<Sparkles size={sz} color={wc} />} label={L({ en: 'Caption ideas', ar: 'أفكار للنص' })} onPress={() => setDlg('captions')} />
      {me?.admin && !d.template_id ? <Ib dark icon={<LayoutTemplate size={sz} color={wc} />} label={d.is_template ? L({ en: 'Stop being a template', ar: 'إلغاء كقالب' }) : L({ en: 'Save as template', ar: 'حفظ كقالب' })} on={d.is_template} onPress={() => void (async () => { try { await persist(); await api.studio.setTemplate(d.id, !d.is_template); setD({ ...d, is_template: !d.is_template }); } catch (e) { setErr(errText(e)); } })()} testID="toggle-template" /> : null}
      {canSubmit ? <Ib dark icon={<Send size={sz} color={wc} />} text={L({ en: 'Send for review', ar: 'أرسل للمراجعة' })} label={L({ en: 'Send for review', ar: 'أرسل للمراجعة' })} onPress={() => void (async () => { try { await persist(); await api.studio.submit(d.id); await reload(); } catch (e) { setErr(errText(e)); } })()} testID="send-review" /> : null}
      {canDecide ? <Ib dark icon={<ShieldCheck size={sz} color={wc} />} text={L({ en: 'Review', ar: 'مراجعة' })} label={L({ en: 'Review', ar: 'مراجعة' })} onPress={() => setDlg('review')} testID="open-review" /> : null}
      <Ib tone="accent" icon={<Download size={sz} color={wc} />} text={L({ en: 'Download', ar: 'تنزيل' })} label={L({ en: 'Download', ar: 'تنزيل' })} onPress={() => setDlg('export')} testID="open-export" />
    </View>
  );
  const banners = <>{err ? <Banner tone="danger" body={err} /> : null}{d.status === 'changes_requested' ? <Banner tone="warning" title={L({ en: 'Changes requested', ar: 'مطلوب تعديل' })} body={d.review_note} /> : null}{d.status === 'approved' && d.review_note ? <Banner tone="success" body={`${L({ en: 'Approved', ar: 'معتمد' })}: ${d.review_note}`} /> : null}{tplCopy ? <Banner tone="info" body={L({ en: 'This design came from a template. Locked parts cannot be changed; edit the open parts.', ar: 'جاء هذا التصميم من قالب. لا يمكن تغيير الأجزاء المقفلة؛ عدّل الأجزاء المفتوحة.' })} /> : null}{d.is_template ? <Banner tone="warning" body={L({ en: 'You are editing a template. Mark each element as locked or editable for staff.', ar: 'أنت تعدّل قالبا. حدد كل عنصر كمقفل أو قابل للتعديل للموظفين.' })} /> : null}</>;
  const rail = (
    <View style={{ width: wide ? 76 : '100%', backgroundColor: RAIL, paddingVertical: 8, paddingHorizontal: wide ? 6 : 4, gap: 4, flexDirection: wide ? 'column' : 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: wide ? 'flex-start' : 'center' }}>
      {TABS.filter((k) => k !== 'doctor').map((k) => { const I = ICON[k]; return <RailTab key={k} on={tab === k} label={L({ en: TABNAME[k][0], ar: TABNAME[k][1] })} icon={<I size={22} color={tab === k ? '#fff' : '#a9aec3'} />} onPress={() => setTab(k)} />; })}
      <RailTab on={tab === 'doctor'} label={L({ en: 'Checks', ar: 'الفحص' })} icon={<ShieldCheck size={22} color={tab === 'doctor' ? '#fff' : '#a9aec3'} />} onPress={() => setTab('doctor')} />
    </View>
  );
  const leftPanel = <View style={{ width: wide ? 300 : '100%', ...(wide ? {} : { maxHeight: 420 }) }}><Panel title={L({ en: TABNAME[tab][0], ar: TABNAME[tab][1] })}><ScrollView contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 10 }}>{panel}</ScrollView></Panel></View>;
  const tbar = (
    <View style={{ alignItems: 'center', paddingTop: 12 }}><Pill>
      <Ib icon={<Copy size={18} color="#374151" />} label={L({ en: 'Duplicate', ar: 'تكرار' })} disabled={!editableSel.length} onPress={duplicateSel} />
      <Ib icon={<Trash2 size={18} color="#374151" />} label={L({ en: 'Delete selected', ar: 'حذف المحدد' })} disabled={!editableSel.length} onPress={removeSel} testID="el-delete" /><Sep />
      <Ib icon={<BringToFront size={18} color="#374151" />} label={L({ en: 'To front', ar: 'إلى الأمام' })} disabled={!single || !editableEl(single)} onPress={() => single && setEls(reorder(els, single.id, 'front'))} />
      <Ib icon={<SendToBack size={18} color="#374151" />} label={L({ en: 'To back', ar: 'إلى الخلف' })} disabled={!single || !editableEl(single)} onPress={() => single && setEls(reorder(els, single.id, 'back'))} /><Sep />
      <Ib icon={<BoxSelect size={18} color="#374151" />} label={L({ en: 'Select all', ar: 'تحديد الكل' })} onPress={() => setSel(els.filter(editableEl).map((e) => e.id))} /></Pill></View>
  );
  const zoombar = (
    <View style={{ position: 'absolute', right: 16, bottom: 92 }}><Pill>
      <Ib icon={<Magnet size={18} color={snapOn ? ACCENT : '#374151'} />} label={L({ en: 'Snap to guides', ar: 'الالتقاط بالأدلة' })} on={snapOn} onPress={() => setSnapOn(!snapOn)} /><Sep />
      <Ib icon={<Minus size={18} color="#374151" />} label={L({ en: 'Zoom out', ar: 'تصغير' })} onPress={() => setZoom(clamp(zoom - 0.2, 0.2, 4))} /><RNText aria-label={`${Math.round(scale * 100)}%`} style={{ minWidth: 44, textAlign: 'center', fontSize: 13, fontWeight: '600', color: '#374151' }}>{Math.round(scale * 100)}%</RNText><Ib icon={<Plus size={18} color="#374151" />} label={L({ en: 'Zoom in', ar: 'تكبير' })} onPress={() => setZoom(clamp(zoom + 0.2, 0.2, 4))} />
      <Ib icon={<Maximize size={18} color="#374151" />} label={L({ en: 'Fit', ar: 'ملاءمة' })} onPress={() => setZoom(1)} /></Pill></View>
  );
  const strip = (
    <View style={{ backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#e2e4ec', paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, alignItems: 'center' }}>
        {scene.pages.map((p, i) => { const k = Math.min(56 / H, 84 / W); return <Pressable key={p.id} role="button" aria-label={`${L({ en: 'Page', ar: 'صفحة' })} ${i + 1}`} aria-pressed={i === pi} onPress={() => { setPi(i); setSel([]); }} style={{ borderRadius: 6, borderWidth: 2, borderColor: i === pi ? ACCENT : '#d4d7e2', overflow: 'hidden' }}><View style={{ width: W * k, height: H * k }}><SvgView xml={pageToSvg(p, W, H, qrMatrix)} width={W * k} height={H * k} thumb /></View></Pressable>; })}
      </ScrollView>
      <Ib icon={<Plus size={18} color="#374151" />} text={L({ en: 'Add page', ar: 'إضافة صفحة' })} label={L({ en: 'Add page', ar: 'إضافة صفحة' })} onPress={() => { commit({ pages: [...scene.pages, { id: newId('p'), bg: '#ffffff', els: [] }] }); setPi(scene.pages.length); setSel([]); }} />
      <Ib icon={<Copy size={18} color="#374151" />} label={L({ en: 'Duplicate page', ar: 'تكرار الصفحة' })} onPress={() => { const cp: DPage = { ...structuredClone(page), id: newId('p'), els: page.els.map((e) => ({ ...structuredClone(e), id: newId(), zone: undefined })) }; const pages = [...scene.pages]; pages.splice(pi + 1, 0, cp); commit({ pages }); setPi(pi + 1); setSel([]); }} />
      {pi > 0 ? <Ib icon={<ChevronLeft size={18} color="#374151" />} label={L({ en: 'Move page left', ar: 'نقل الصفحة لليسار' })} onPress={() => { const pages = [...scene.pages]; [pages[pi - 1], pages[pi]] = [pages[pi]!, pages[pi - 1]!]; commit({ pages }); setPi(pi - 1); }} /> : null}
      {scene.pages.length > 1 ? <Ib icon={<Trash2 size={18} color="#374151" />} label={L({ en: 'Delete page', ar: 'حذف الصفحة' })} onPress={() => { commit({ pages: scene.pages.filter((_, i) => i !== pi) }); setPi(Math.max(0, pi - 1)); setSel([]); }} /> : null}
    </View>
  );
  const canvasBox = (
<View style={{ alignItems: 'center' }}>
            <View style={{ width: W * scale, height: H * scale, shadowColor: '#1e2140', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 8 } }} role="group" accessibilityLabel={L({ en: 'Design canvas', ar: 'لوحة التصميم' })} testID="canvas">
              <SvgView xml={xml} width={W * scale} height={H * scale} />
              <View style={{ position: 'absolute', left: 0, top: 0, width: W * scale, height: H * scale }} {...pan.panHandlers}>
                {guides.gx.map((x) => <View key={`gx${x}`} pointerEvents="none" style={{ position: 'absolute', left: x * scale, top: 0, width: 1, height: H * scale, backgroundColor: '#ec4899' }} />)}
                {guides.gy.map((y) => <View key={`gy${y}`} pointerEvents="none" style={{ position: 'absolute', top: y * scale, left: 0, height: 1, width: W * scale, backgroundColor: '#ec4899' }} />)}
                {marquee ? <View pointerEvents="none" style={{ position: 'absolute', left: marquee.x * scale, top: marquee.y * scale, width: marquee.w * scale, height: marquee.h * scale, borderWidth: 1, borderColor: '#2f6fb3', backgroundColor: 'rgba(47,111,179,0.12)' }} /> : null}
                {selEls.length > 1 && ub ? <View pointerEvents="none" style={{ position: 'absolute', left: ub.x * scale, top: ub.y * scale, width: ub.w * scale, height: ub.h * scale, borderWidth: 2, borderColor: '#2f6fb3', borderStyle: 'dashed' }} /> : null}
                {selEls.length > 1 ? selEls.map((e) => { const b = bbox(e); return <View key={e.id} pointerEvents="none" style={{ position: 'absolute', left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale, borderWidth: 1, borderColor: '#2f6fb3' }} />; }) : null}
                {single ? (() => { const h0 = single.type === 'text' ? textHeight(single) : single.h; const w = Math.abs(single.w) * scale; const h = Math.max(Math.abs(h0), 2) * scale; const ok = editableEl(single) && single.type !== 'line'; const lockedLook = !editableEl(single);
                  return <View style={{ position: 'absolute', left: Math.min(single.x, single.x + single.w) * scale, top: Math.min(single.y, single.y + h0) * scale, width: w, height: h, transform: [{ rotate: `${single.rot ?? 0}deg` }], borderWidth: 2, borderColor: lockedLook ? '#9ca3af' : '#2f6fb3', borderStyle: lockedLook ? 'dashed' : 'solid' }} pointerEvents="box-none">
                    {ok ? <>
                      <Handle left={-1} top={-1} label={L({ en: 'Resize top left', ar: 'تغيير الحجم أعلى اليسار' })} onStart={hStart} onMove={resizeHandle(-1, -1)} onEnd={hEnd} /><Handle left={w - 1} top={-1} label={L({ en: 'Resize top right', ar: 'تغيير الحجم أعلى اليمين' })} onStart={hStart} onMove={resizeHandle(1, -1)} onEnd={hEnd} />
                      <Handle left={-1} top={h - 1} label={L({ en: 'Resize bottom left', ar: 'تغيير الحجم أسفل اليسار' })} onStart={hStart} onMove={resizeHandle(-1, 1)} onEnd={hEnd} /><Handle left={w - 1} top={h - 1} label={L({ en: 'Resize bottom right', ar: 'تغيير الحجم أسفل اليمين' })} onStart={hStart} onMove={resizeHandle(1, 1)} onEnd={hEnd} />
                      <Handle left={w / 2} top={-1} size={12} label={L({ en: 'Resize top', ar: 'تغيير الحجم من الأعلى' })} onStart={hStart} onMove={resizeHandle(0, -1)} onEnd={hEnd} /><Handle left={w / 2} top={h - 1} size={12} label={L({ en: 'Resize bottom', ar: 'تغيير الحجم من الأسفل' })} onStart={hStart} onMove={resizeHandle(0, 1)} onEnd={hEnd} />
                      <Handle left={-1} top={h / 2} size={12} label={L({ en: 'Resize left', ar: 'تغيير الحجم من اليسار' })} onStart={hStart} onMove={resizeHandle(-1, 0)} onEnd={hEnd} /><Handle left={w - 1} top={h / 2} size={12} label={L({ en: 'Resize right', ar: 'تغيير الحجم من اليمين' })} onStart={hStart} onMove={resizeHandle(1, 0)} onEnd={hEnd} />
                      <Handle left={w / 2} top={-28} round size={18} label={L({ en: 'Rotate', ar: 'تدوير' })} onStart={hStart} onMove={rotateHandle} onEnd={hEnd} /></> : null}</View>; })() : null}
                {ed ? <TextInput autoFocus multiline value={ed.text ?? ''} onChangeText={(v) => patchIds([ed.id], (e) => ({ ...e, text: v }), 'text')} onBlur={() => setEditing(null)} accessibilityLabel={L({ en: 'Edit text on the design', ar: 'تحرير النص على التصميم' })}
                  style={{ position: 'absolute', left: ed.x * scale, top: ed.y * scale, width: ed.w * scale, minHeight: textHeight(ed) * scale, fontSize: (ed.size ?? 32) * scale, fontWeight: String(ed.weight ?? 400) as '400', fontFamily: ed.font ?? 'Inter', color: ed.color ?? '#111111', textAlign: ed.align ?? 'left', padding: 0, margin: 0, backgroundColor: 'rgba(255,255,255,0.6)', borderWidth: 1, borderColor: '#2f6fb3', lineHeight: (ed.size ?? 32) * (ed.lh ?? 1.2) * scale, transform: [{ rotate: `${ed.rot ?? 0}deg` }], outlineStyle: 'none' } as never} /> : null}
              </View>
            </View>
          </View>
  );
  const centerCol = (
    <View style={{ flex: 1, minWidth: 0, width: wide ? undefined : '100%', backgroundColor: WORK }}>
      {tbar}
      <ScrollView tabIndex={0} aria-label="Canvas area" style={{ flex: 1 }} contentContainerStyle={{ padding: 28, alignItems: 'center', justifyContent: 'center', flexGrow: 1 }} horizontal={false}>
        <View style={{ width: '100%', alignItems: 'center' }} onLayout={(e: LayoutChangeEvent) => setAvail(Math.max(200, e.nativeEvent.layout.width - 8))}>{canvasBox}</View>
      </ScrollView>
      {zoombar}{strip}
    </View>
  );
  const rightCol = (
    <View style={{ width: wide ? 320 : '100%', backgroundColor: '#fff', borderLeftWidth: 1, borderColor: '#e2e4ec', ...(wide ? {} : { maxHeight: 560 }) }}>
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
        {selEls.length ? <Inspector els={selEls} ids={sel} all={els} ctx={{ palette: swatches, fonts, free, mayZone, tplCopy, W, H }} patch={(p, key) => patchIds(sel, (e) => ({ ...e, ...p }), key)} patchAll={(f) => patchIds(sel, f)} setAll={(n) => setEls(n)} />
          : <View style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'This page', ar: 'هذه الصفحة' })}</Text><Text tone="text-muted">{W} × {H}px · {els.length} {L({ en: 'elements', ar: 'عناصر' })}</Text><Text tone="text-muted">{L({ en: 'Click anything on the page to change it. Drag on empty space to select several things at once. Shift-click adds to the selection, arrow keys nudge, double-click text to type.', ar: 'انقر أي عنصر لتعديله. اسحب على مساحة فارغة لتحديد عدة عناصر. Shift لإضافة، الأسهم للتحريك، نقر مزدوج على النص للكتابة.' })}</Text></View>}
      </ScrollView>
    </View>
  );
  return (
    <View style={wide ? { ...(fullH as object), backgroundColor: WORK } : { flex: 1, backgroundColor: WORK }}>
      {bar}{banners}
      {wide ? <View style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>{rail}{leftPanel}{centerCol}{rightCol}</View>
        : <ScrollView contentContainerStyle={{ flexGrow: 1 }}>{rail}{centerCol}{leftPanel}{rightCol}</ScrollView>}
      {dlg === 'versions' ? <Versions design={d} onClose={() => setDlg(null)} onRestore={(s) => { commit(s); setDlg(null); }} onErr={setErr} flush={() => persist()} /> : null}
      {dlg === 'resize' ? <ResizeDlg design={d} scene={scene} onClose={() => setDlg(null)} onDone={(nid) => router.push(`/crm/studio/${nid}` as never)} onErr={setErr} /> : null}
      {dlg === 'captions' ? <Captions kit={kit} onClose={() => setDlg(null)} onUse={(t) => { add({ ...makeEl('text', W, H), text: t, size: Math.round(W * 0.03), weight: 400, w: Math.round(W * 0.8), h: 200 }); setDlg(null); }} /> : null}
      {dlg === 'merge' ? <MergeDlg scene={scene} pi={pi} w={W} h={H} name={d.name} onClose={() => setDlg(null)} onErr={setErr} /> : null}
      {dlg === 'arabic' ? <ArabicDlg design={d} scene={scene} onClose={() => setDlg(null)} onErr={setErr} /> : null}
      {dlg === 'pack' ? <PackDlg design={d} scene={scene} onClose={() => setDlg(null)} onErr={setErr} /> : null}
      {dlg === 'review' ? <ReviewDlg id={d.id} onClose={() => setDlg(null)} onDone={() => { setDlg(null); void reload(); }} onErr={setErr} /> : null}
      {dlg === 'export' ? <ExportDlg approved={d.status === 'approved' || d.is_template} scene={scene} pi={pi} w={W} h={H} name={d.name} onClose={() => setDlg(null)} onErr={setErr} /> : null}
    </View>
  );
}

function ExportDlg({ approved, scene, pi, w, h, name, onClose, onErr }: { approved: boolean; scene: Scene; pi: number; w: number; h: number; name: string; onClose: () => void; onErr: (m: string | null) => void }) {
  const { L } = useI18n(); const [scale, setScale] = useState(1); const [transparent, setTransparent] = useState(false); const [all, setAll] = useState(false); const [busy, setBusy] = useState(false);
  const go = async (k: 'png' | 'jpg' | 'svg' | 'pdf') => { setBusy(true); onErr(null); try { const pages = all && k !== 'pdf' ? scene.pages.map((_, i) => i) : [pi]; for (const p of pages) await exportDesign(k, scene, p, w, h, name, { scale, transparent }); onClose(); } catch (e) { onErr(String((e as Error).message ?? e)); } finally { setBusy(false); } };
  return (
    <Dialog title={L({ en: 'Download', ar: 'تنزيل' })} size="sm" onClose={onClose} footer={<Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />}>
      <Stack gap={3}>{!approved ? <Banner tone="warning" body={L({ en: 'This design has not been approved yet. Send it for review before it goes out.', ar: 'لم يُعتمد هذا التصميم بعد. أرسله للمراجعة قبل النشر.' })} /> : null}{!canExport() ? <Banner tone="info" body={L({ en: 'Downloads work in the web app.', ar: 'التنزيل متاح في تطبيق الويب.' })} /> : null}
        <Text tone="text-muted">{w * scale} × {h * scale}px</Text>
        <HRow gap={1} wrap>{[1, 2, 3].map((k) => <Chip key={k} label={`${k}x`} on={scale === k} a11y={`${L({ en: 'Size', ar: 'الحجم' })} ${k}x`} onPress={() => setScale(k)} />)}</HRow>
        <Checkbox label={L({ en: 'Transparent background (PNG)', ar: 'خلفية شفافة (PNG)' })} checked={transparent} onChange={setTransparent} />{scene.pages.length > 1 ? <Checkbox label={L({ en: 'Every page (PNG, JPG, SVG)', ar: 'كل الصفحات (PNG وJPG وSVG)' })} checked={all} onChange={setAll} /> : null}
        <HRow gap={2} wrap>{(['png', 'jpg', 'svg', 'pdf'] as const).map((k) => <Button key={k} variant={k === 'png' ? 'primary' : 'secondary'} label={`${L({ en: 'Download', ar: 'تنزيل' })} ${k.toUpperCase()}`} disabled={!canExport() || busy} onPress={() => void go(k)} testID={`export-${k}`} />)}</HRow>
        <Text variant="caption" tone="text-muted">{L({ en: 'PDF opens the print window: choose Save as PDF there. It includes every page.', ar: 'ملف PDF يفتح نافذة الطباعة: اختر الحفظ كـ PDF. يشمل كل الصفحات.' })}</Text></Stack>
    </Dialog>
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
