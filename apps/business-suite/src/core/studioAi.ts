import { isHex, type El, type Scene } from './studio';
import { STARTERS, defaultBrand, type Starter } from './studioStarters';
import { translateKnown } from './studioChecks';

/** The AI seam. Everything the editor asks of an AI goes through this interface, so a real model can replace the fake one without touching the UI. The fake below is rule-based, deterministic and runs offline; it is labelled as a demo in the UI. */
export type Tone = 'shorter' | 'punchier' | 'friendlier' | 'formal' | 'emoji' | 'arabic';
export interface Variant { starter: Starter; headline: string; sub: string; cta: string; scene: Scene }
export interface StudioAi {
  readonly name: string;
  generate(brief: string, o: { lang: 'en' | 'ar'; colors: string[]; fonts: string[]; brandName: string }): Promise<Variant[]>;
  rewrite(text: string, tone: Tone): Promise<string[]>;
  describe(name: string, kind: string): Promise<string>;
  palettes(mood: string): Promise<string[][]>;
}
const KEYS: [RegExp, Starter['cat'][]][] = [[/sale|off\b|discount|offer|deal|%|تخفيض|خصم|عرض/i, ['sale']], [/invit|open|launch|event|party|night|festival|concert|حفل|افتتاح|دعوة/i, ['event']], [/menu|dish|food|cafe|restaurant|coffee|قائمة|مطعم/i, ['menu']], [/quote|tip|thank|post|news|اقتباس/i, ['social']]];
const pickStarters = (b: string) => { const cats = KEYS.filter(([r]) => r.test(b)).flatMap(([, c]) => c); const pref = STARTERS.filter((s) => cats.includes(s.cat)); const rest = STARTERS.filter((s) => !cats.includes(s.cat)); return [...pref, ...rest].slice(0, 3); };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const clean = (b: string) => b.trim().replace(/[.!؟?]+$/, '');
const pct = (b: string) => b.match(/(\d{1,2})\s*%/)?.[1];

function copy(brief: string, lang: 'en' | 'ar', name: string) {
  const b = clean(brief); const w = words(b); const p = pct(b);
  if (lang === 'ar') return { headline: p ? `خصم ${p}%` : b.slice(0, 40), sub: b.length > 40 ? b : `من ${name}`, cta: /حجز|احجز/.test(b) ? 'احجز الآن' : 'اعرف المزيد' };
  const head = p ? `${p}% off` : w.length <= 6 ? cap(b) : cap(w.slice(0, 5).join(' '));
  return { headline: head, sub: w.length > 6 ? cap(b) : `Only at ${name}. For a limited time.`, cta: /book|reserve/i.test(b) ? 'Book now' : /menu|order/i.test(b) ? 'Order now' : 'Learn more' };
}
/** Puts copy into a starter: the biggest text is the headline, the next the supporting line, a short text on a filled shape the button. */
export function fillCopy(s: Scene, c: { headline: string; sub: string; cta: string }): Scene {
  const out = structuredClone(s); const els = out.pages[0]!.els; const texts = els.filter((e): e is El => e.type === 'text' && !!e.text && !/\{\{/.test(e.text)).sort((a, b) => (b.size ?? 0) * Math.max(1, b.text!.length) - (a.size ?? 0) * Math.max(1, a.text!.length));
  const big = texts.filter((t) => (t.size ?? 0) >= 40); const head = big[0] ?? texts[0]; const rest = texts.filter((t) => t !== head);
  if (head) head.text = c.headline; const sub = rest.find((t) => (t.size ?? 0) >= 20 && t.text!.length > 12); if (sub) sub.text = c.sub; const btn = rest.find((t) => t !== sub && t.text!.length <= 14 && (t.weight ?? 400) >= 600); if (btn) btn.text = c.cta;
  return out;
}
const MOODS: [RegExp, string[][]][] = [
  [/warm|sun|desert|gold|luxur|ramadan|eid|رمضان|عيد/i, [['#b25e1a', '#f4e3c8', '#3b1f0b'], ['#8a5a00', '#fff3d6', '#2a1a00'], ['#a0522d', '#fbe9dc', '#2d1608']]],
  [/ocean|sea|fresh|clean|spa|water|بحر/i, [['#0e7490', '#d9f4f7', '#0b2b33'], ['#2f6fb3', '#e3eefb', '#0f2744'], ['#0f766e', '#d8f3ee', '#0a2a27']]],
  [/bold|sale|energy|party|neon|حفل/i, [['#e11d48', '#fff1f2', '#1b0b10'], ['#7c3aed', '#f3edff', '#1a1033'], ['#ea580c', '#fff1e6', '#2a1206']]],
];
const DEFAULT_MOOD = [['#2f6fb3', '#eef3fa', '#111827'], ['#3f6212', '#ecf5df', '#14210a'], ['#475569', '#f1f5f9', '#0f172a']];
const REWRITE: Record<Exclude<Tone, 'arabic'>, (t: string) => string[]> = {
  shorter: (t) => { const w = words(t); return [w.slice(0, Math.max(3, Math.ceil(w.length / 2))).join(' '), t.split(/[.\n]/)[0]!.trim(), w.slice(0, 5).join(' ')].filter(Boolean); },
  punchier: (t) => { const b = clean(t); return [`${cap(b)}. Now.`, `${cap(b)} — don't wait.`, `Yes to ${b.toLowerCase()}.`]; },
  friendlier: (t) => { const b = clean(t); return [`Hey you! ${cap(b)} 😊`, `We'd love to see you: ${b.toLowerCase()}.`, `Good news: ${b.toLowerCase()}.`]; },
  formal: (t) => { const b = clean(t); return [`We are pleased to announce: ${b.toLowerCase()}.`, `You are cordially invited. ${cap(b)}.`, `Kindly note: ${b.toLowerCase()}.`]; },
  emoji: (t) => [`✨ ${t} ✨`, `${t} 🎉`, `🔥 ${t}`],
};
export const fakeAi: StudioAi = {
  name: 'Demo assistant (rule-based, offline)',
  async generate(brief, o) {
    const c = copy(brief, o.lang, o.brandName); const b = defaultBrand(o.colors, o.fonts, o.brandName);
    return pickStarters(brief).map((st) => ({ starter: st, ...c, scene: fillCopy(st.build(b), c) }));
  },
  async rewrite(text, tone) { if (tone === 'arabic') { const r = translateKnown({ pages: [{ id: 'x', bg: '#fff', els: [{ id: 'y', type: 'text', x: 0, y: 0, w: 1, h: 1, text }] }] }); return r.done ? [r.scene.pages[0]!.els[0]!.text!] : []; } return [...new Set(REWRITE[tone](text))].filter((x) => x && x !== text).slice(0, 3); },
  async describe(name, kind) { const n = name.replace(/[-_]+/g, ' ').trim(); return kind === 'qr' ? `QR code${n && n !== 'qr' ? `: ${n}` : ''}` : `Picture${n && n.toLowerCase() !== 'picture' ? `: ${n}` : ''}`.slice(0, 120); },
  async palettes(mood) { return (MOODS.find(([r]) => r.test(mood))?.[1] ?? DEFAULT_MOOD).map((p) => [...p]); },
};
export const studioAi: StudioAi = fakeAi;

/** Swaps the design's non-neutral colours for a new palette, most used colour first, keeping greys and white where they are. */
export function recolour(s: Scene, pal: string[]): Scene {
  const out = structuredClone(s); const keys = ['bg', 'bg2', 'patc'] as const; const ek = ['fill', 'fill2', 'stroke', 'color', 'sc'] as const;
  const sat = (h: string) => { const n = parseInt(h.slice(1), 16); const r = n >> 16; const g = (n >> 8) & 255; const b = n & 255; return Math.max(r, g, b) - Math.min(r, g, b); };
  const count = new Map<string, number>(); const seen = (v?: string) => { if (v && isHex(v) && sat(v) > 40) count.set(v.toLowerCase(), (count.get(v.toLowerCase()) ?? 0) + 1); };
  for (const p of out.pages) { keys.forEach((k) => seen(p[k])); for (const e of p.els) ek.forEach((k) => seen(e[k])); }
  const map = new Map([...count.entries()].sort((a, b) => b[1] - a[1]).map(([c], i) => [c, pal[i % pal.length]!] as const)); const sw = (v?: string) => (v && map.get(v.toLowerCase())) || v;
  for (const p of out.pages) { keys.forEach((k) => { if (p[k]) p[k] = sw(p[k])!; }); for (const e of p.els) ek.forEach((k) => { if (e[k]) e[k] = sw(e[k])!; }); }
  return out;
}
