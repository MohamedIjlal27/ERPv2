import { describe, expect, it } from 'vitest';
import { alignEl, blankScene, brandViolations, hit, lockedViolations, makeEl, pageToSvg, reorder, resizeScene, validateScene, wrapText, type Scene } from './studio';

const scene = (): Scene => { const s = blankScene(); s.pages[0]!.els.push({ ...makeEl('text', 1000, 1000), id: 'a', zone: 'locked' }, { ...makeEl('rect', 1000, 1000), id: 'b', zone: 'editable' }); return s; };
describe('studio scene', () => {
  it('validates sizes, colours, images and duplicate ids', () => {
    expect(validateScene(scene(), 1000, 1000)).toBeNull(); expect(validateScene(scene(), 50, 1000)).toBe('size'); const s = scene(); s.pages[0]!.els[1]!.fill = 'red'; expect(validateScene(s, 1000, 1000)).toBe('colour');
    const d = scene(); d.pages[0]!.els[1]!.id = 'a'; expect(validateScene(d, 1000, 1000)).toBe('element'); const i = scene(); i.pages[0]!.els.push({ ...makeEl('image', 1000, 1000), src: 'javascript:alert(1)' }); expect(validateScene(i, 1000, 1000)).toBe('image');
  });
  it('brand-only finds off-palette colours and fonts', () => { const s = scene(); expect(brandViolations(s, ['#2f6fb3', '#111111'], ['Inter'])).toEqual([]); s.pages[0]!.els[1]!.fill = '#ff0000'; s.pages[0]!.els[0]!.font = 'Papyrus'; expect(brandViolations(s, ['#2f6fb3', '#111111'], ['Inter']).sort()).toEqual(['#ff0000', 'Papyrus']); });
  it('locked zones cannot change or go; editable ones can', () => {
    const t = scene(); const d = structuredClone(t); d.pages[0]!.els[1]!.x = 500; expect(lockedViolations(t, d)).toEqual([]); d.pages[0]!.els[0]!.text = 'hacked'; expect(lockedViolations(t, d)).toEqual(['a']); d.pages[0]!.els.shift(); expect(lockedViolations(t, d)).toEqual(['a']);
  });
  it('draws svg safely, wraps text, rtl and escaping', () => {
    const s = scene(); s.pages[0]!.els[0]!.text = '<b>"x"</b> مرحبا'; s.pages[0]!.els[0]!.dir = 'rtl'; const svg = pageToSvg(s.pages[0]!, 1000, 1000); expect(svg).toContain('&lt;b&gt;'); expect(svg).toContain('direction="rtl"'); expect(svg).not.toContain('<b>');
    expect(wrapText('aaa bbb ccc ddd', 44, 10).length).toBeGreaterThan(1);
  });
  it('hit test, align, reorder and smart resize', () => {
    const p = scene().pages[0]!; expect(hit(p, p.els[1]!.x + 5, p.els[1]!.y + 5)?.id).toBe('b'); expect(alignEl(p.els[1]!, 'hcenter', 1000, 1000).x).toBe(350); expect(reorder(p.els, 'a', 'front').map((e) => e.id)).toEqual(['b', 'a']);
    const r = resizeScene(scene(), 1000, 1000, 1000, 2000); expect(r.pages[0]!.els[1]!.y).toBeGreaterThan(500); expect(r.pages[0]!.els[1]!.w).toBe(300);
  });
});
