import { bbox, isHex, type El, type Scene } from './studio';

/** Design Doctor: checks a design for the things that make marketing material fail (unreadable text, off-brand colours, missing legal line, placeholder text left in) and fixes most of them in one click. */
export interface Issue { key: IssueKey; sev: 'error' | 'warn' | 'info'; page: number; el?: string; en: string; ar: string; fixable: boolean }
export type IssueKey = 'contrast' | 'small_text' | 'off_brand' | 'legal_missing' | 'off_page' | 'safe_margin' | 'placeholder' | 'empty_image' | 'alt_missing' | 'qr_no_utm' | 'overlap' | 'tokens';
export interface CheckCtx { W: number; H: number; palette: string[]; fonts: string[]; disclaimer: string; isTemplateCopy?: boolean; name?: string }

const rgb = (c: string): [number, number, number] => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
export const luminance = (c: string) => { const [r, g, b] = rgb(c); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export const contrast = (a: string, b: string) => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (a: string, b: string) => { const p = rgb(a); const q = rgb(b); return `#${p.map((v, i) => Math.round((v + q[i]!) / 2).toString(16).padStart(2, '0')).join('')}`; };

/** The colour a text sits on: the nearest filled shape beneath it, else the page. Gradients average their two ends. */
export function backdrop(els: El[], idx: number, bg: string, bg2?: string): string {
  const t = els[idx]!; const tb = bbox(t); const cx = tb.x + tb.w / 2; const cy = tb.y + tb.h / 2;
  for (let i = idx - 1; i >= 0; i--) { const e = els[i]!; if (!['rect', 'ellipse', 'shape'].includes(e.type) || !e.fill || e.fill === 'none' || (e.opacity ?? 1) < 0.6) continue; const b = bbox(e); if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) return e.fill2 && isHex(e.fill2) ? mix(e.fill, e.fill2) : e.fill; }
  return bg2 && isHex(bg2) ? mix(bg, bg2) : bg;
}
const PLACEHOLDERS = [/^your text$/i, /^heading$/i, /^subheading$/i, /dish name/i, /^full name$/i, /^job title$/i, /^recipient name$/i, /^your headline here$/i, /^headline$/i, /^supporting line goes here/i, /body text goes here/i, /^name@example/i, /000 0000/];
export const TOKEN_RE = /\{\{\s*(\w+)(?:\|([^}]*))?\}\}/g;
const tokenIn = (t: string) => { TOKEN_RE.lastIndex = 0; const r = TOKEN_RE.test(t); TOKEN_RE.lastIndex = 0; return r; };
export const withUtm = (url: string, u: { source: string; medium: string; campaign: string }): string => { try { const x = new URL(url); if (!/^https?:$/.test(x.protocol)) return url; if (u.source) x.searchParams.set('utm_source', u.source); if (u.medium) x.searchParams.set('utm_medium', u.medium); if (u.campaign) x.searchParams.set('utm_campaign', u.campaign); return x.toString(); } catch { return url; } };
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'design';

export function checkDesign(s: Scene, c: CheckCtx): Issue[] {
  const out: Issue[] = []; const m = Math.min(c.W, c.H); const pal = new Set([...c.palette.map((x) => x.toLowerCase()), '#ffffff', '#000000']); const fonts = new Set(c.fonts.map((f) => f.toLowerCase()));
  s.pages.forEach((p, pi) => {
    const texts = p.els.filter((e) => e.type === 'text');
    p.els.forEach((e, i) => {
      const nm = e.name ?? (e.type === 'text' ? `“${(e.text ?? '').slice(0, 20)}”` : e.type);
      if (e.type === 'text') {
        const size = e.size ?? 32; const col = e.color ?? '#111111'; const bd = backdrop(p.els, i, p.bg, p.bg2); const cr = isHex(col) && isHex(bd) ? contrast(col, bd) : 21; const large = size >= m * 0.035 || ((e.weight ?? 400) >= 700 && size >= m * 0.026); const need = large ? 3 : 4.5;
        if (cr < need && !(e.opacity !== undefined && e.opacity < 0.5)) out.push({ key: 'contrast', sev: cr < 3 ? 'error' : 'warn', page: pi, el: e.id, en: `${nm} is hard to read (contrast ${cr.toFixed(1)}:1, needs ${need}:1).`, ar: `${nm} يصعب قراءته (التباين ${cr.toFixed(1)}:1 والمطلوب ${need}:1).`, fixable: true });
        if (size < m * 0.014) out.push({ key: 'small_text', sev: 'warn', page: pi, el: e.id, en: `${nm} is very small (${Math.round(size)}px).`, ar: `${nm} صغير جدا (${Math.round(size)} بكسل).`, fixable: true });
        const t = e.text ?? ''; if (!c.isTemplateCopy && PLACEHOLDERS.some((r) => r.test(t.trim().split('\n')[0] ?? ''))) out.push({ key: 'placeholder', sev: 'warn', page: pi, el: e.id, en: `${nm} still has placeholder wording.`, ar: `${nm} ما زال يحتوي نصا مؤقتا.`, fixable: false });
        if (tokenIn(t)) out.push({ key: 'tokens', sev: 'info', page: pi, el: e.id, en: `${nm} has personal fields; they are filled in when you personalise.`, ar: `${nm} فيه حقول شخصية تُملأ عند التخصيص.`, fixable: false });
        const bx = bbox(e); const mg = m * 0.03; if (e.text && !e.curve && (bx.x < mg || bx.y < mg || bx.x + bx.w > c.W - mg || bx.y + bx.h > c.H - mg) && bx.x >= 0 && bx.y >= 0 && bx.x + bx.w <= c.W && bx.y + bx.h <= c.H) out.push({ key: 'safe_margin', sev: 'info', page: pi, el: e.id, en: `${nm} is very close to the edge and may be cut off when printed or cropped.`, ar: `${nm} قريب جدا من الحافة وقد يُقص عند الطباعة.`, fixable: true });
        if (e.font && c.fonts.length && !fonts.has(e.font.toLowerCase())) out.push({ key: 'off_brand', sev: 'warn', page: pi, el: e.id, en: `${nm} uses ${e.font}, which is not a brand font.`, ar: `${nm} يستخدم الخط ${e.font} وهو ليس من خطوط العلامة.`, fixable: true });
      }
      if (c.palette.length) for (const k of ['fill', 'stroke', 'color', 'fill2'] as const) { const v = e[k]; if (v && v !== 'none' && isHex(v) && !pal.has(v.toLowerCase())) { out.push({ key: 'off_brand', sev: 'warn', page: pi, el: e.id, en: `${nm} uses ${v}, which is not a brand colour.`, ar: `${nm} يستخدم ${v} وهو ليس من ألوان العلامة.`, fixable: true }); break; } }
      const b = bbox(e); if (b.x < -1 || b.y < -1 || b.x + b.w > c.W + 1 || b.y + b.h > c.H + 1) { const full = b.w > c.W * 1.05 || b.h > c.H * 1.05; if (!full || e.type === 'text') out.push({ key: 'off_page', sev: 'warn', page: pi, el: e.id, en: `${nm} runs off the page.`, ar: `${nm} يخرج عن حدود الصفحة.`, fixable: !full }); }
      if (e.type === 'image' && !e.src) out.push({ key: 'empty_image', sev: 'warn', page: pi, el: e.id, en: `${nm} is an empty picture frame.`, ar: `${nm} إطار صورة فارغ.`, fixable: false });
      if (e.type === 'image' && e.src && !e.alt) out.push({ key: 'alt_missing', sev: 'info', page: pi, el: e.id, en: `${nm} has no description for screen readers.`, ar: `${nm} بلا وصف لقارئات الشاشة.`, fixable: true });
      if (e.type === 'qr' && /^https?:\/\//i.test(e.data ?? '') && !/utm_/.test(e.data ?? '') && !tokenIn(e.data ?? '')) out.push({ key: 'qr_no_utm', sev: 'info', page: pi, el: e.id, en: 'The QR code link has no campaign tag, so scans cannot be traced to this design.', ar: 'رابط رمز QR بلا وسم حملة فلا يمكن تتبع المسح لهذا التصميم.', fixable: true });
    });
    for (let a = 0; a < texts.length; a++) for (let b = a + 1; b < texts.length; b++) { const x = bbox(texts[a]!); const y = bbox(texts[b]!); const ox = Math.min(x.x + x.w, y.x + y.w) - Math.max(x.x, y.x); const oy = Math.min(x.y + x.h, y.y + y.h) - Math.max(x.y, y.y); if (ox > 0 && oy > 0 && (ox * oy) / Math.min(x.w * x.h, y.w * y.h) > 0.3) out.push({ key: 'overlap', sev: 'warn', page: pi, el: texts[b]!.id, en: 'Two pieces of text overlap.', ar: 'نصان متداخلان.', fixable: false }); }
  });
  const needle = c.disclaimer.trim().slice(0, 24).toLowerCase(); if (needle && !s.pages.some((p) => p.els.some((e) => (e.text ?? '').toLowerCase().includes(needle)))) out.push({ key: 'legal_missing', sev: 'warn', page: s.pages.length - 1, en: 'The brand legal line is missing.', ar: 'السطر القانوني للعلامة مفقود.', fixable: true });
  const seen = new Set<string>(); return out.filter((i) => { const k = `${i.key}:${i.el ?? ''}:${i.page}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
export const score = (issues: Issue[]) => Math.max(0, 100 - issues.reduce((n, i) => n + (i.sev === 'error' ? 15 : i.sev === 'warn' ? 6 : 1), 0));

const nearest = (c: string, pal: string[]) => { const a = rgb(c); let best = pal[0] ?? c; let bd = Infinity; for (const x of pal) { const b = rgb(x); const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; if (d < bd) { bd = d; best = x; } } return best; };
/** Applies one automatic fix and returns the new scene. Unfixable issues return the scene as it was. */
export function fixIssue(s: Scene, i: Issue, c: CheckCtx, id = (): string => `e${Math.random().toString(36).slice(2, 9)}`): Scene {
  const out: Scene = structuredClone(s); const p = out.pages[i.page]; if (!p) return s; const idx = p.els.findIndex((e) => e.id === i.el); const e = p.els[idx]; const m = Math.min(c.W, c.H);
  if (i.key === 'contrast' && e) { const bd = backdrop(p.els, idx, p.bg, p.bg2); const opts = [...new Set([...c.palette, '#ffffff', '#000000'])].filter(isHex).sort((a, b) => contrast(b, bd) - contrast(a, bd)); e.color = opts[0]; }
  else if (i.key === 'small_text' && e) e.size = Math.round(m * 0.016);
  else if (i.key === 'off_brand' && e) { const pal = [...new Set([...c.palette, '#ffffff', '#000000'])].filter(isHex); if (e.font && c.fonts.length && !c.fonts.map((f) => f.toLowerCase()).includes(e.font.toLowerCase())) e.font = c.fonts[0]; for (const k of ['fill', 'stroke', 'color', 'fill2'] as const) { const v = e[k]; if (v && v !== 'none' && isHex(v) && pal.length) e[k] = nearest(v, pal); } }
  else if ((i.key === 'off_page' || i.key === 'safe_margin') && e) { const b = bbox(e); const mg = i.key === 'safe_margin' ? Math.round(m * 0.035) : 0; const dx = b.x < mg ? mg - b.x : b.x + b.w > c.W - mg ? c.W - mg - (b.x + b.w) : 0; const dy = b.y < mg ? mg - b.y : b.y + b.h > c.H - mg ? c.H - mg - (b.y + b.h) : 0; e.x = Math.round((e.x + dx) * 100) / 100; e.y = Math.round((e.y + dy) * 100) / 100; }
  else if (i.key === 'alt_missing' && e) e.alt = (e.name ?? 'Picture').slice(0, 120);
  else if (i.key === 'qr_no_utm' && e) e.data = withUtm(e.data ?? '', { source: 'design', medium: 'print', campaign: slug(c.name ?? 'campaign') });
  else if (i.key === 'legal_missing') { const sz = Math.max(10, Math.round(m * 0.018)); const last = out.pages[out.pages.length - 1]!; last.els.push({ id: id(), type: 'text', x: Math.round(c.W * 0.05), y: Math.round(c.H - sz * 2.4 - c.H * 0.02), w: Math.round(c.W * 0.9), h: Math.round(sz * 1.6), text: c.disclaimer, size: sz, weight: 400, font: c.fonts[0] ?? 'Inter', color: nearest(contrast('#ffffff', last.bg) > contrast('#000000', last.bg) ? '#ffffff' : '#000000', [...c.palette, '#ffffff', '#000000'].filter(isHex)), name: 'Legal line' }); }
  else return s;
  return out;
}
export function fixAll(s: Scene, c: CheckCtx): Scene { let cur = s; for (let n = 0; n < 6; n++) { const fix = checkDesign(cur, c).filter((x) => x.fixable); if (!fix.length) break; const before = JSON.stringify(cur); for (const f of fix) cur = fixIssue(cur, f, c); if (JSON.stringify(cur) === before) break; } return cur; }

// ---- personalise ----
export type Person = Record<string, string>;
export const mergeText = (t: string, d: Person) => t.replace(TOKEN_RE, (_m, k: string, def?: string) => (d[k] ? d[k]! : (def ?? '').trim()));
export function mergeScene(s: Scene, d: Person): Scene { const out = structuredClone(s); for (const p of out.pages) for (const e of p.els) { if (e.text) e.text = mergeText(e.text, d); if (e.data) e.data = mergeText(e.data, d); } return out; }
export const TOKENS: [string, string, string][] = [['first_name', 'First name', 'الاسم الأول'], ['last_name', 'Last name', 'اسم العائلة'], ['full_name', 'Full name', 'الاسم الكامل'], ['company', 'Company', 'الشركة'], ['email', 'Email', 'البريد'], ['phone', 'Phone', 'الهاتف']];

// ---- Arabic mirror ----
const DIRECTIONAL = new Set(['arrow', 'chevron', 'uturn', 'ribbon', 'speech', 'tag', 'leaf']);
export function mirrorScene(s: Scene, W: number): Scene {
  const out = structuredClone(s);
  for (const p of out.pages) { if (p.bga !== undefined) p.bga = 180 - p.bga; for (const e of p.els) {
    if (e.type === 'line') { e.x = Math.round((W - e.x) * 100) / 100; e.w = -e.w; } else e.x = Math.round((W - e.x - e.w) * 100) / 100;
    if (e.rot) e.rot = -e.rot; if (e.ga !== undefined) e.ga = 180 - e.ga; if (e.sx) e.sx = -e.sx; if (e.type === 'shape' && DIRECTIONAL.has(e.shape ?? '')) e.fx = !e.fx; if (e.type === 'text') { e.dir = 'rtl'; e.align = e.align === 'right' ? 'left' : e.align === 'center' ? 'center' : 'right'; }
  } }
  return out;
}
/** Stand-in glossary, not a translator: swaps a handful of common marketing words. A person must write and review the Arabic. */
export const GLOSSARY: Record<string, string> = { 'sale': 'تخفيضات', 'mega sale': 'تخفيضات كبرى', 'big sale': 'تخفيضات كبرى', 'shop now': 'تسوق الآن', 'learn more': 'اعرف المزيد', 'book now': 'احجز الآن', 'call us': 'اتصل بنا', 'open daily': 'مفتوح يوميا', 'new': 'جديد', 'menu': 'قائمة الطعام', 'rsvp today': 'أكد حضورك اليوم', 'you are invited': 'أنتم مدعوون', 'terms apply': 'تطبق الشروط والأحكام', 'terms and conditions apply.': 'تطبق الشروط والأحكام.', 'from': 'ابتداء من', 'today\'s special': 'عرض اليوم', 'treat yourself': 'دلّل نفسك', 'this week only': 'هذا الأسبوع فقط', 'starters': 'المقبلات', 'mains': 'الأطباق الرئيسية', 'desserts': 'الحلويات', 'certificate': 'شهادة', 'awarded to': 'تُمنح إلى', 'admit': 'دخول', 'one': 'فرد', 'weekend special': 'عرض نهاية الأسبوع', 'message us to book': 'راسلنا للحجز', 'fast service': 'خدمة سريعة', 'fair prices': 'أسعار عادلة', 'local team': 'فريق محلي' };
export function translateKnown(s: Scene): { scene: Scene; done: number; left: number } {
  const out = structuredClone(s); let done = 0; let left = 0;
  for (const p of out.pages) for (const e of p.els) if (e.type === 'text' && e.text) { const parts = e.text.split('\n').map((ln) => { const k = ln.trim().toLowerCase(); const hit = GLOSSARY[k]; if (hit) { done++; return hit; } if (/[A-Za-z]{3,}/.test(ln) && !tokenIn(ln)) left++; return ln; }); e.text = parts.join('\n'); }
  return { scene: out, done, left };
}

// ---- colours from a picture ----
/** Picks up to k distinct, well-spread colours from RGBA pixel data (skips transparent and near-white or near-black noise). */
export function quantize(px: ArrayLike<number>, k = 5): string[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < px.length; i += 4) { if (px[i + 3]! < 200) continue; const r = px[i]!; const g = px[i + 1]!; const b = px[i + 2]!; const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4); const x = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }; x.n++; x.r += r; x.g += g; x.b += b; bins.set(key, x); }
  const cols = [...bins.values()].sort((a, b) => b.n - a.n).map((x) => [Math.round(x.r / x.n), Math.round(x.g / x.n), Math.round(x.b / x.n)] as const); const out: (readonly [number, number, number])[] = [];
  for (const c of cols) { if (out.every((o) => (o[0] - c[0]) ** 2 + (o[1] - c[1]) ** 2 + (o[2] - c[2]) ** 2 > 60 * 60)) out.push(c); if (out.length >= k) break; }
  return out.map((c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
}
export const PACKS: { key: string; en: string; ar: string; sizes: string[] }[] = [
  { key: 'social', en: 'Social pack', ar: 'حزمة التواصل', sizes: ['ig-post', 'ig-story', 'fb-post', 'fb-cover', 'wa-status'] }, { key: 'print', en: 'Print pack', ar: 'حزمة المطبوعات', sizes: ['a4', 'a5', 'poster', 'rollup'] }, { key: 'digital', en: 'Web and email pack', ar: 'حزمة الويب والبريد', sizes: ['banner', 'email', 'fb-cover'] },
];
