import { expect } from 'vitest';
import { blankScene, makeEl, type Scene } from '@/core/studio';
import type { DataApi } from './types';

/** Brand kit, a poster, locked zones from a template, versions and permissions; run against every data layer. */
export async function studioScenario(api: DataApi, as: (who: 'admin' | 'staff') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  const s = api.studio; await as('admin');
  const kit = await s.saveKit(null, { name: 'Scenario kit', colors: [{ name: 'Blue', hex: '#2f6fb3' }, { name: 'Ink', hex: '#111111' }], fonts: ['Inter'], tone: 'Warm', disclaimer: 'Terms apply.', brand_only: true });
  expect(await code(s.saveKit(null, { name: ' scenario KIT ', colors: [], fonts: [], tone: '', disclaimer: '', brand_only: false }))).toBe('DUPLICATE_NAME'); expect(await code(s.saveKit(null, { name: 'Bad', colors: [{ name: 'x', hex: 'red' }], fonts: [], tone: '', disclaimer: '', brand_only: false }))).toBe('INVALID_INPUT');
  const scene = (): Scene => { const sc = blankScene(); sc.pages[0]!.els.push({ ...makeEl('text', 1123, 1587), id: 'logo', text: 'Brand', font: 'Inter', color: '#2f6fb3', zone: 'locked' }, { ...makeEl('text', 1123, 1587), id: 'head', text: 'Sale', font: 'Inter', color: '#111111', zone: 'editable' }); return sc; };
  const tpl = await s.save(null, { name: 'Scenario poster', w: 1123, h: 1587, kit_id: kit, scene: scene() }, null); expect(await code(s.setTemplate(tpl.id, true))).toBe('OK');
  const off = scene(); off.pages[0]!.els[1]!.color = '#ff0000'; expect(await code(s.save(tpl.id, { name: 'x', w: 1123, h: 1587, kit_id: kit, scene: off }, tpl.version))).toBe('OFF_BRAND');
  expect(await code(s.save(null, { name: 'tiny', w: 10, h: 10, kit_id: null, scene: scene() }, null))).toBe('INVALID_INPUT');
  await as('staff'); expect((await s.designs()).some((d) => d.id === tpl.id && d.is_template)).toBe(true); expect(await code(s.saveKit(null, { name: 'Nope', colors: [], fonts: [], tone: '', disclaimer: '', brand_only: false }))).toBe('FORBIDDEN');
  const mine = await s.fromTemplate(tpl.id, 'My poster'); let d = await s.design(mine); expect([d.template_id, d.is_template, d.scene.pages[0]!.els.length]).toEqual([tpl.id, false, 2]);
  const gone = structuredClone(d.scene); gone.pages[0]!.els.shift(); expect(await code(s.save(mine, { name: d.name, w: d.w, h: d.h, kit_id: d.kit_id, scene: gone }, d.version))).toBe('LOCKED_ZONE');
  const edited = structuredClone(d.scene); edited.pages[0]!.els[1]!.text = 'Big Eid sale'; const r = await s.save(mine, { name: d.name, w: d.w, h: d.h, kit_id: d.kit_id, scene: edited }, d.version); expect(r.version).toBe(d.version + 1);
  expect(await code(s.save(mine, { name: d.name, w: d.w, h: d.h, kit_id: d.kit_id, scene: edited }, d.version))).toBe('STALE_VERSION'); expect(await code(s.save(tpl.id, { name: 'hack', w: 1123, h: 1587, kit_id: kit, scene: scene() }, tpl.version + 1))).toBe('FORBIDDEN');
  await s.snapshot(mine, 'First draft'); expect((await s.versions(mine)).some((v) => v.name === 'First draft')).toBe(true); d = await s.design(mine); expect(d.scene.pages[0]!.els[1]!.text).toBe('Big Eid sale');
  const copy = await s.duplicate(mine); expect((await s.design(copy)).name).toContain('copy'); await s.remove(copy); expect(await code(s.design(copy))).toBe('NOT_FOUND'); expect(await code(s.remove(tpl.id))).toBe('FORBIDDEN');
  await as('admin'); await s.remove(mine); await s.setTemplate(tpl.id, false); await s.remove(tpl.id); await s.deleteKit(kit);
  // review: the designer sends it, another administrator decides, editing an approved design makes it a draft again
  await as('staff'); const rd = await s.save(null, { name: 'Review me', w: 1080, h: 1080, kit_id: null, scene: blankScene() }, null); await s.submit(rd.id); expect(await code(s.submit(rd.id))).toBe('INVALID_STATE'); expect(await code(s.decide(rd.id, true, ''))).toBe('FORBIDDEN');
  await as('admin'); expect(await code(s.decide(rd.id, false, ''))).toBe('INVALID_INPUT'); await s.decide(rd.id, false, 'Bigger logo'); let cur = await s.design(rd.id); expect(cur.status).toBe('changes_requested'); expect(cur.review_note).toBe('Bigger logo');
  await as('staff'); await s.submit(rd.id); await as('admin'); await s.decide(rd.id, true, 'Good'); cur = await s.design(rd.id); expect(cur.status).toBe('approved');
  await as('staff'); const sc2 = blankScene('#eeeeee'); await s.save(rd.id, { name: 'Review me', w: 1080, h: 1080, kit_id: null, scene: sc2 }, cur.version); expect((await s.design(rd.id)).status).toBe('draft');
}
