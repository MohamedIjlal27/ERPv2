import { describe, expect, it } from 'vitest';
import { STARTERS, conform, defaultBrand } from './studioStarters';
import { SHAPES, alignMany, bbox, distribute, snapBox, alignEl, blankScene, brandViolations, hit, lockedViolations, makeEl, pageToSvg, reorder, resizeScene, validateScene, wrapText, type Scene } from './studio';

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
  it('every starter template is valid, in brand, and draws', () => {
    const b = defaultBrand(['#2f6fb3', '#b25e1a', '#111111'], ['Inter']);
    for (const t of STARTERS) { const sc = t.build(b); expect(validateScene(sc, t.w, t.h), t.key).toBeNull(); const svg = pageToSvg(sc.pages[0]!, t.w, t.h); expect(svg.startsWith('<svg'), t.key).toBe(true); expect(svg).not.toContain('undefined'); expect(svg).not.toContain('NaN'); }
  });
  it('draws gradients, shadows, shapes, curved text and image filters; rejects bad numbers and unknown shapes', () => {
    const sc = scene(); const p = sc.pages[0]!; p.bg2 = '#000000'; p.pat = 'dots'; p.patc = '#ffffff';
    p.els.push({ ...makeEl('shape', 1000, 1000, 'heart'), id: 's1', fill2: '#ff0000', sh: 10, sc: '#000000' }, { ...makeEl('text', 1000, 1000), id: 't1', curve: 40, ls: 4, italic: true, underline: true, upper: true }, { ...makeEl('image', 1000, 1000), id: 'i1', src: 'https://x.test/a.png', fg: 100, fb: 120, fbl: 4, fx: true });
    const svg = pageToSvg(p, 1000, 1000); for (const m of ['linearGradient', 'feDropShadow', 'textPath', 'feGaussianBlur', 'pattern', 'scale(-1 1)']) expect(svg).toContain(m); expect(validateScene(sc, 1000, 1000)).toBeNull();
    const bad = structuredClone(sc); bad.pages[0]!.els.find((e) => e.id === 's1')!.shape = 'nope'; expect(validateScene(bad, 1000, 1000)).toBe('element'); const b2 = structuredClone(sc); b2.pages[0]!.els.find((e) => e.id === 't1')!.curve = 500; expect(validateScene(b2, 1000, 1000)).toBe('number');
    expect(Object.keys(SHAPES).length).toBeGreaterThan(20); expect(brandViolations(sc, ['#2f6fb3'], ['Inter'])).toEqual(expect.arrayContaining(['#ff0000']));
  });
  it('snaps to the page centre and other elements, aligns and distributes several', () => {
    expect(snapBox({ x: 497, y: 100, w: 100, h: 100 }, [], 1000, 1000, 8).dx).toBe(3); const sn = snapBox({ x: 445, y: 300, w: 100, h: 50 }, [{ x: 100, y: 0, w: 50, h: 50 }], 1000, 1000, 8); expect(sn.dx).toBe(5); expect(sn.gx).toEqual([500]); expect(snapBox({ x: 300, y: 300, w: 10, h: 10 }, [], 1000, 1000, 8).dx).toBe(0);
    const els = [{ ...makeEl('rect', 1000, 1000), id: 'a', x: 0, y: 0, w: 100, h: 100 }, { ...makeEl('rect', 1000, 1000), id: 'b', x: 150, y: 300, w: 100, h: 100 }, { ...makeEl('rect', 1000, 1000), id: 'c', x: 700, y: 50, w: 100, h: 100 }];
    expect(distribute(els, ['a', 'b', 'c'], 'h').find((e) => e.id === 'b')!.x).toBe(350); expect(alignMany(els, ['a', 'b', 'c'], 'top', 1000, 1000).map((e) => e.y)).toEqual([0, 0, 0]); const bb = bbox({ ...els[0]!, rot: 90, w: 200, h: 100 }); expect(bb.w).toBeCloseTo(100); expect(bb.h).toBeCloseTo(200);
  });
  it('brand-only kits can use every starter once its colours are conformed', () => {
    const pal = ['#2f6fb3', '#b25e1a', '#111111']; const b = defaultBrand(pal, ['Inter']); for (const t of STARTERS) { const sc = conform(t.build(b), pal); expect(brandViolations(sc, pal, ['Inter']), t.key).toEqual([]); expect(validateScene(sc, t.w, t.h), t.key).toBeNull(); }
  });
});
