import { blankScene, brandViolations, hasEditableZone, lockedViolations, makeEl, validateScene, type Scene } from '@/core/studio';
import { ApiError, type BrandKit, type Design, type DesignRow, type DesignVersion, type StudioApi } from '../types';
import { studioHost } from './index';

// Same rules as the database functions (design_*, brand_kit_*). Demo only: the "database" is this browser.
type DRow = DesignRow & { scene: Scene }; type VRow = DesignVersion & { design_id: string };
export interface StDb { kits: BrandKit[]; designs: DRow[]; versions: VRow[] }
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 10)}`;
const now = () => new Date().toISOString();

export function emptySt(owner: string): StDb {
  const t = (id: string, name: string, w: number, h: number, bg: string): DRow => {
    const s = blankScene(bg); const e = (type: 'text' | 'rect', over: object) => ({ ...makeEl(type, w, h), ...over });
    s.pages[0]!.els.push(e('rect', { id: `${id}-band`, x: 0, y: 0, w, h: Math.round(h * 0.18), fill: '#2f6fb3', zone: 'locked', name: 'Brand band' }), e('text', { id: `${id}-brand`, x: Math.round(w * 0.05), y: Math.round(h * 0.04), w: Math.round(w * 0.9), h: 80, text: 'Your Company', color: '#ffffff', size: Math.round(w * 0.05), zone: 'locked', name: 'Company name' }),
      e('text', { id: `${id}-head`, x: Math.round(w * 0.05), y: Math.round(h * 0.3), w: Math.round(w * 0.9), h: 200, text: 'Big sale this weekend', size: Math.round(w * 0.09), zone: 'editable', name: 'Headline' }), e('text', { id: `${id}-price`, x: Math.round(w * 0.05), y: Math.round(h * 0.6), w: Math.round(w * 0.9), h: 120, text: 'From AED 99', color: '#b25e1a', size: Math.round(w * 0.07), zone: 'editable', name: 'Price' }),
      e('text', { id: `${id}-fine`, x: Math.round(w * 0.05), y: Math.round(h * 0.93), w: Math.round(w * 0.9), h: 40, text: 'Terms apply.', size: Math.round(w * 0.022), weight: 400, zone: 'locked', name: 'Disclaimer' }));
    return { id, name, w, h, kit_id: 'kit-main', template_id: null, is_template: true, owner_id: owner, version: 1, created_at: now(), updated_at: now(), status: 'draft', review_note: '', reviewed_at: null, scene: s };
  };
  return { kits: [{ id: 'kit-main', name: 'Main brand', colors: [{ name: 'Blue', hex: '#2f6fb3' }, { name: 'Amber', hex: '#b25e1a' }, { name: 'Ink', hex: '#111111' }], fonts: ['Inter', 'Georgia'], tone: 'Warm, direct, no slang.', disclaimer: 'Terms apply.', brand_only: false }], designs: [t('tpl-poster', 'Sale poster', 1123, 1587, '#ffffff'), t('tpl-post', 'Social post: offer', 1080, 1080, '#f4f1ea')], versions: [] };
}

const host = () => studioHost();
const need = (a: 'read' | 'create') => { const h = host(); if (!h.can(a)) throw new ApiError('FORBIDDEN'); return h; };
const admin = () => { const h = host(); if (!h.isAdmin()) throw new ApiError('FORBIDDEN'); return h; };
const row = (d: DRow): DesignRow => { const { scene: _s, ...r } = d; return r; };
const full = (d: DRow): Design => structuredClone(d);
function addVersion(st: StDb, d: DRow, name: string, force: boolean, by: string) {
  const mine = st.versions.filter((v) => v.design_id === d.id); const last = mine.map((v) => Date.parse(v.created_at)).sort((a, b) => b - a)[0];
  if (!force && last && last > Date.now() - 60000) return;
  st.versions.push({ id: uid('dv'), design_id: d.id, n: Math.max(0, ...mine.map((v) => v.n)) + 1, name: name.slice(0, 80), created_at: now(), scene: structuredClone(d.scene), w: d.w, h: d.h });
  const auto = st.versions.filter((v) => v.design_id === d.id && v.name === '').sort((a, b) => b.n - a.n).slice(30).map((v) => v.id); st.versions = st.versions.filter((v) => !auto.includes(v.id)); void by;
}
function check(st: StDb, scene: Scene, w: number, h: number, kitId: string | null, tmpl: DRow | null) {
  const bad = validateScene(scene, w, h); if (bad) throw new ApiError('INVALID_INPUT', bad);
  const k = kitId ? st.kits.find((x) => x.id === kitId) : null; if (kitId && !k) throw new ApiError('INVALID_INPUT', 'kit');
  if (k?.brand_only && brandViolations(scene, k.colors.map((c) => c.hex), k.fonts).length) throw new ApiError('OFF_BRAND');
  if (tmpl && lockedViolations(tmpl.scene, scene).length) throw new ApiError('LOCKED_ZONE');
}

export const fakeStudio: StudioApi = {
  async me() { const h = host(); return { read: h.can('read'), create: h.can('create'), admin: h.isAdmin(), userId: h.userId() }; },
  async kits() { return structuredClone(need('read').st.kits); },
  async saveKit(id, k) {
    const h = admin(); const name = k.name.trim(); if (!name || name.length > 80 || k.colors.length > 24 || k.fonts.length > 8 || k.colors.some((c) => !/^#[0-9a-fA-F]{6}$/.test(c.hex) || c.name.length > 40)) throw new ApiError('INVALID_INPUT', 'values');
    if (h.st.kits.some((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== id)) throw new ApiError('DUPLICATE_NAME'); const r = { ...k, name, id: id ?? uid('kit') };
    if (id) { const i = h.st.kits.findIndex((x) => x.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); h.st.kits[i] = r; } else h.st.kits.push(r); h.done(); return r.id;
  },
  async deleteKit(id) { const h = admin(); if (!h.st.kits.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); h.st.kits = h.st.kits.filter((x) => x.id !== id); h.st.designs.forEach((d) => { if (d.kit_id === id) d.kit_id = null; }); h.done(); },
  async designs() { return structuredClone(need('read').st.designs.map(row).sort((a, b) => b.updated_at.localeCompare(a.updated_at))); },
  async design(id) { const d = need('read').st.designs.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); return full(d); },
  async save(id, i, version) {
    const h = need('create'); const st = h.st; const name = i.name.trim(); if (!name || name.length > 120) throw new ApiError('INVALID_INPUT', 'name');
    if (!id) { check(st, i.scene, i.w, i.h, i.kit_id, null); const d: DRow = { id: uid('ds'), name, w: i.w, h: i.h, kit_id: i.kit_id, template_id: null, is_template: false, owner_id: h.userId(), status: 'draft', review_note: '', reviewed_at: null, version: 1, created_at: now(), updated_at: now(), scene: structuredClone(i.scene) }; st.designs.push(d); addVersion(st, d, '', true, h.userId()); h.done(); return { id: d.id, version: 1 }; }
    const d = st.designs.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); if (!(d.owner_id === h.userId() || h.isAdmin()) || (d.is_template && !h.isAdmin())) throw new ApiError('FORBIDDEN'); if (d.version !== version) throw new ApiError('STALE_VERSION');
    check(st, i.scene, i.w, i.h, i.kit_id, d.template_id ? st.designs.find((x) => x.id === d.template_id) ?? null : null);
    if (d.status !== 'draft' && JSON.stringify(d.scene) !== JSON.stringify(i.scene)) Object.assign(d, { status: 'draft', review_note: '', reviewed_at: null });
    Object.assign(d, { name, w: i.w, h: i.h, kit_id: i.kit_id, scene: structuredClone(i.scene), version: d.version + 1, updated_at: now() }); addVersion(st, d, '', false, h.userId()); h.done(); return { id: d.id, version: d.version };
  },
  async snapshot(id, name) { const h = need('create'); const d = h.st.designs.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); if (!(d.owner_id === h.userId() || h.isAdmin())) throw new ApiError('FORBIDDEN'); if (!name.trim()) throw new ApiError('INVALID_INPUT', 'name'); addVersion(h.st, d, name.trim(), true, h.userId()); h.done(); },
  async versions(id) { const h = need('read'); if (!h.st.designs.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); return structuredClone(h.st.versions.filter((v) => v.design_id === id).sort((a, b) => b.n - a.n).map(({ design_id: _d, ...v }) => v)); },
  async duplicate(id) { const h = need('create'); const d = h.st.designs.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); const c: DRow = { ...structuredClone(d), id: uid('ds'), name: `${d.name.slice(0, 110)} copy`, is_template: false, owner_id: h.userId(), version: 1, status: 'draft', review_note: '', reviewed_at: null, created_at: now(), updated_at: now() }; h.st.designs.push(c); addVersion(h.st, c, '', true, h.userId()); h.done(); return c.id; },
  async remove(id) { const h = need('create'); const d = h.st.designs.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); if (!(d.owner_id === h.userId() || h.isAdmin()) || (d.is_template && !h.isAdmin())) throw new ApiError('FORBIDDEN'); h.st.designs = h.st.designs.filter((x) => x.id !== id); h.st.versions = h.st.versions.filter((v) => v.design_id !== id); h.st.designs.forEach((x) => { if (x.template_id === id) x.template_id = null; }); h.done(); },
  async submit(id) { const h = need('create'); const d = h.st.designs.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); if (!(d.owner_id === h.userId() || h.isAdmin())) throw new ApiError('FORBIDDEN'); if (d.is_template || !['draft', 'changes_requested'].includes(d.status)) throw new ApiError('INVALID_STATE'); Object.assign(d, { status: 'in_review', review_note: '', reviewed_at: null }); h.done(); },
  async decide(id, approve, note) { const h = admin(); const d = h.st.designs.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); if (d.status !== 'in_review') throw new ApiError('INVALID_STATE'); if (d.owner_id === h.userId()) throw new ApiError('SELF_APPROVAL'); if (!approve && !note.trim()) throw new ApiError('INVALID_INPUT', 'note'); Object.assign(d, { status: approve ? 'approved' : 'changes_requested', review_note: note.trim().slice(0, 500), reviewed_at: now() }); h.done(); },
  async setTemplate(id, on) { const h = admin(); const d = h.st.designs.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); if (on && !hasEditableZone(d.scene)) throw new ApiError('NO_EDITABLE_ZONE'); d.is_template = on; d.updated_at = now(); h.done(); },
  async fromTemplate(tid, name) { const h = need('create'); const t = h.st.designs.find((x) => x.id === tid && x.is_template); if (!t) throw new ApiError('NOT_FOUND'); const c: DRow = { ...structuredClone(t), id: uid('ds'), name: (name.trim() || t.name).slice(0, 120), template_id: t.id, is_template: false, owner_id: h.userId(), status: 'draft', review_note: '', reviewed_at: null, version: 1, created_at: now(), updated_at: now() }; h.st.designs.push(c); addVersion(h.st, c, '', true, h.userId()); h.done(); return c.id; },
};
