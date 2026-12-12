import { describe, expect, it } from 'vitest';
import { blankScene, makeEl, validateScene, type Scene } from './studio';
import { STARTERS, defaultBrand } from './studioStarters';
import { GLOSSARY, PACKS, checkDesign, contrast, fixAll, fixIssue, mergeScene, mergeText, mirrorScene, quantize, score, translateKnown, withUtm } from './studioChecks';

const ctx = { W: 1000, H: 1000, palette: ['#2f6fb3', '#111111'], fonts: ['Inter'], disclaimer: 'Terms apply to all offers.' };
const mk = (): Scene => { const s = blankScene('#ffffff'); s.pages[0]!.els.push({ ...makeEl('text', 1000, 1000), id: 't', text: 'Hello', color: '#eeeeee', size: 60, font: 'Inter' }); return s; };
describe('design doctor', () => {
  it('measures contrast the WCAG way and finds hard-to-read text on its real backdrop', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0); const i = checkDesign(mk(), ctx).find((x) => x.key === 'contrast')!; expect(i.sev).toBe('error');
    const s = mk(); s.pages[0]!.els.unshift({ ...makeEl('rect', 1000, 1000), id: 'bg', x: 0, y: 0, w: 1000, h: 1000, fill: '#111111' }); expect(checkDesign(s, ctx).some((x) => x.key === 'contrast')).toBe(false);
  });
  it('flags the usual marketing mistakes and fixes them', () => {
    const s = mk(); const p = s.pages[0]!; p.els.push({ ...makeEl('text', 1000, 1000), id: 'sm', text: 'tiny', size: 8, color: '#111111', x: 20, y: 500 }, { ...makeEl('image', 1000, 1000), id: 'im' }, { ...makeEl('qr', 1000, 1000), id: 'qr', data: 'https://example.com/x' }, { ...makeEl('rect', 1000, 1000), id: 'off', x: 900, w: 300, fill: '#ff0000' }, { ...makeEl('text', 1000, 1000), id: 'ph', text: 'Your text', color: '#111111', y: 700 });
    const keys = checkDesign(s, ctx).map((x) => x.key); for (const k of ['contrast', 'small_text', 'empty_image', 'qr_no_utm', 'off_page', 'off_brand', 'placeholder', 'legal_missing']) expect(keys, k).toContain(k);
    const fixed = fixAll(s, { ...ctx, name: 'Eid sale' }); const left = checkDesign(fixed, { ...ctx, name: 'Eid sale' }).filter((x) => x.fixable); expect(left).toEqual([]); expect(validateScene(fixed, 1000, 1000)).toBeNull();
    expect(fixed.pages[0]!.els.find((e) => e.id === 'qr')!.data).toContain('utm_campaign=eid-sale'); expect(fixed.pages[0]!.els.some((e) => e.text === ctx.disclaimer)).toBe(true); expect(score(checkDesign(fixed, ctx))).toBeGreaterThan(score(checkDesign(s, ctx)));
    expect(fixIssue(s, { key: 'placeholder', sev: 'warn', page: 0, en: '', ar: '', fixable: false }, ctx)).toBe(s);
  });
  it('every starter layout passes the doctor with no errors', () => {
    const b = defaultBrand(['#2f6fb3', '#b25e1a', '#111111'], ['Inter']); for (const t of STARTERS) { const errs = checkDesign(t.build(b), { W: t.w, H: t.h, palette: ['#2f6fb3', '#b25e1a', '#111111'], fonts: ['Inter'], disclaimer: '', isTemplateCopy: true }).filter((x) => x.sev === 'error'); expect(errs.map((x) => x.en), t.key).toEqual([]); }
  });
});
describe('personalise, mirror, translate, colours, packs', () => {
  it('merges fields with fallbacks, in text and QR links', () => {
    expect(mergeText('Hi {{first_name|there}}, {{company}}!', { first_name: 'Sara' })).toBe('Hi Sara, !'); expect(mergeText('Hi {{first_name|there}}', {})).toBe('Hi there'); const s = mk(); s.pages[0]!.els[0]!.text = 'Dear {{first_name}}'; s.pages[0]!.els.push({ ...makeEl('qr', 1000, 1000), id: 'q', data: 'https://x.test/?e={{email}}' });
    const m = mergeScene(s, { first_name: 'Sara', email: 'a@b.ae' }); expect(m.pages[0]!.els[0]!.text).toBe('Dear Sara'); expect(m.pages[0]!.els[1]!.data).toBe('https://x.test/?e=a@b.ae'); expect(s.pages[0]!.els[0]!.text).toBe('Dear {{first_name}}');
  });
  it('mirrors the layout and sets right-to-left; twice gives the original positions', () => {
    const s = mk(); const e = s.pages[0]!.els[0]!; e.x = 100; e.w = 300; e.align = 'left'; const m = mirrorScene(s, 1000); const me = m.pages[0]!.els[0]!; expect(me.x).toBe(600); expect(me.dir).toBe('rtl'); expect(me.align).toBe('right'); expect(mirrorScene(m, 1000).pages[0]!.els[0]!.x).toBe(100);
    const l = blankScene(); l.pages[0]!.els.push({ ...makeEl('line', 1000, 1000), id: 'l', x: 100, w: 300 }); const ml = mirrorScene(l, 1000).pages[0]!.els[0]!; expect(ml.x).toBe(900); expect(ml.w).toBe(-300);
  });
  it('the glossary translates only exact known phrases and counts what is left', () => {
    const s = mk(); s.pages[0]!.els[0]!.text = 'Shop now'; s.pages[0]!.els.push({ ...makeEl('text', 1000, 1000), id: 'u', text: 'Something unusual here' }); const r = translateKnown(s); expect(r.done).toBe(1); expect(r.left).toBe(1); expect(r.scene.pages[0]!.els[0]!.text).toBe(GLOSSARY['shop now']); expect(r.scene.pages[0]!.els[1]!.text).toBe('Something unusual here');
  });
  it('adds campaign tags and picks colours from a picture', () => {
    expect(withUtm('https://a.ae/x?y=1', { source: 's', medium: 'm', campaign: 'c' })).toBe('https://a.ae/x?y=1&utm_source=s&utm_medium=m&utm_campaign=c'); expect(withUtm('not a url', { source: 's', medium: 'm', campaign: 'c' })).toBe('not a url'); expect(withUtm('mailto:a@b.c', { source: 's', medium: 'm', campaign: 'c' })).toBe('mailto:a@b.c');
    const px: number[] = []; for (let i = 0; i < 100; i++) px.push(200, 30, 30, 255); for (let i = 0; i < 60; i++) px.push(30, 30, 200, 255); for (let i = 0; i < 10; i++) px.push(0, 0, 0, 0); const q = quantize(px, 3); expect(q.length).toBe(2); expect(q[0]).toBe('#c81e1e'); expect(q[1]).toBe('#1e1ec8');
    expect(PACKS.every((p) => p.sizes.length >= 3)).toBe(true);
  });
});

import { fakeAi, recolour } from './studioAi';
describe('AI assistant (fake provider)', () => {
  it('turns a brief into three filled layouts with the brief\'s numbers in the headline', async () => {
    const v = await fakeAi.generate('Weekend sale 50% off all coffee', { lang: 'en', colors: ['#2f6fb3'], fonts: ['Inter'], brandName: 'Cafe Noor' }); expect(v.length).toBe(3); expect(v[0]!.starter.cat).toBe('sale'); expect(v[0]!.headline).toBe('50% off');
    for (const x of v) { expect(validateScene(x.scene, x.starter.w, x.starter.h)).toBeNull(); expect(JSON.stringify(x.scene)).toContain('50% off'); }
    const ar = await fakeAi.generate('افتتاح المقهى', { lang: 'ar', colors: [], fonts: [], brandName: 'مقهى' }); expect(ar[0]!.starter.cat).toBe('event');
  });
  it('rewrites in tones and never returns the same text', async () => {
    for (const t of ['shorter', 'punchier', 'friendlier', 'formal', 'emoji'] as const) { const r = await fakeAi.rewrite('Join us for fresh coffee every morning at the cafe', t); expect(r.length, t).toBeGreaterThan(0); expect(r).not.toContain('Join us for fresh coffee every morning at the cafe'); }
    expect(await fakeAi.rewrite('Shop now', 'arabic')).toEqual([GLOSSARY['shop now']]); expect(await fakeAi.rewrite('Unknown words here', 'arabic')).toEqual([]);
  });
  it('describes pictures, suggests palettes by mood and recolours while keeping neutrals', async () => {
    expect(await fakeAi.describe('beach-sunset', 'image')).toBe('Picture: beach sunset'); expect((await fakeAi.palettes('ocean spa'))[0]![0]).toBe('#0e7490'); expect((await fakeAi.palettes('zzz')).length).toBe(3);
    const s = blankScene('#ffffff'); s.pages[0]!.els.push({ ...makeEl('rect', 1000, 1000), id: 'a', fill: '#ff0000' }, { ...makeEl('rect', 1000, 1000), id: 'b', fill: '#f3f4f6' }); const r = recolour(s, ['#0e7490', '#d9f4f7']); expect(r.pages[0]!.els[0]!.fill).toBe('#0e7490'); expect(r.pages[0]!.els[1]!.fill).toBe('#f3f4f6'); expect(r.pages[0]!.bg).toBe('#ffffff');
  });
});
