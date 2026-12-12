/** Design studio scene rules: presets, drawing to SVG, brand and locked-zone checks, smart resize. The editor, the demo store, the database checks and the exports all use this one scene format. */
export type ElType = 'text' | 'rect' | 'ellipse' | 'line' | 'image' | 'qr';
export interface El {
  id: string; type: ElType; x: number; y: number; w: number; h: number; rot?: number; opacity?: number; locked?: boolean; zone?: 'locked' | 'editable'; name?: string;
  fill?: string; stroke?: string; sw?: number; radius?: number; text?: string; font?: string; size?: number; weight?: number; color?: string; align?: 'left' | 'center' | 'right'; dir?: 'ltr' | 'rtl'; src?: string; data?: string;
}
export interface Page { id: string; bg: string; els: El[] }
export interface Scene { pages: Page[] }
export interface SizePreset { key: string; en: string; ar: string; w: number; h: number }

export const SIZES: SizePreset[] = [
  { key: 'ig-post', en: 'Instagram post', ar: 'منشور إنستغرام', w: 1080, h: 1080 }, { key: 'ig-story', en: 'Instagram story', ar: 'قصة إنستغرام', w: 1080, h: 1920 }, { key: 'fb-post', en: 'Facebook post', ar: 'منشور فيسبوك', w: 1200, h: 630 },
  { key: 'fb-cover', en: 'Facebook cover', ar: 'غلاف فيسبوك', w: 820, h: 312 }, { key: 'wa-status', en: 'WhatsApp status', ar: 'حالة واتساب', w: 1080, h: 1920 }, { key: 'banner', en: 'Web banner', ar: 'بانر ويب', w: 1920, h: 600 },
  { key: 'email', en: 'Email header', ar: 'ترويسة بريد', w: 600, h: 200 }, { key: 'a4', en: 'A4 flyer', ar: 'نشرة A4', w: 794, h: 1123 }, { key: 'a5', en: 'A5 flyer', ar: 'نشرة A5', w: 559, h: 794 },
  { key: 'poster', en: 'Poster (A3)', ar: 'ملصق (A3)', w: 1123, h: 1587 }, { key: 'rollup', en: 'Roll-up banner', ar: 'رول أب', w: 800, h: 2000 }, { key: 'menu', en: 'Menu', ar: 'قائمة', w: 794, h: 1123 }, { key: 'card', en: 'Business card', ar: 'بطاقة عمل', w: 336, h: 192 },
];
export const MIN_SIDE = 100; export const MAX_SIDE = 4000; export const MAX_PAGES = 20; export const MAX_ELS = 300; export const MAX_BYTES = 3_000_000;
export const FONTS = ['Inter', 'Georgia', 'Arial', 'Tahoma', 'Courier New', 'Trebuchet MS', 'Verdana', 'Times New Roman'];
const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
export const newId = (p = 'e') => `${p}${Math.random().toString(36).slice(2, 9)}`;
export const blankScene = (bg = '#ffffff'): Scene => ({ pages: [{ id: newId('p'), bg, els: [] }] });

export function makeEl(type: ElType, W: number, H: number): El {
  const base = { id: newId(), type, x: Math.round(W * 0.1), y: Math.round(H * 0.1) } as El;
  if (type === 'text') return { ...base, w: Math.round(W * 0.6), h: Math.round(Math.max(60, W * 0.08)), text: 'Your text', font: 'Inter', size: Math.round(Math.max(24, W * 0.05)), weight: 700, color: '#111111', align: 'left', dir: 'ltr' };
  if (type === 'line') return { ...base, w: Math.round(W * 0.4), h: 0, stroke: '#111111', sw: 4 };
  if (type === 'qr') return { ...base, w: Math.round(Math.min(W, H) * 0.2), h: Math.round(Math.min(W, H) * 0.2), data: 'https://example.com', fill: '#000000' };
  if (type === 'image') return { ...base, w: Math.round(W * 0.4), h: Math.round(W * 0.4), src: '' };
  return { ...base, w: Math.round(W * 0.3), h: Math.round(W * 0.3), fill: '#2f6fb3', radius: 0 };
}

export function validateScene(s: Scene, W: number, H: number): string | null {
  if (!Number.isInteger(W) || !Number.isInteger(H) || W < MIN_SIDE || H < MIN_SIDE || W > MAX_SIDE || H > MAX_SIDE) return 'size';
  if (!s || !Array.isArray(s.pages) || s.pages.length < 1 || s.pages.length > MAX_PAGES) return 'pages';
  if (JSON.stringify(s).length > MAX_BYTES) return 'too_big';
  const ids = new Set<string>();
  for (const p of s.pages) {
    if (!isHex(p.bg) || !Array.isArray(p.els) || p.els.length > MAX_ELS) return 'page';
    for (const e of p.els) {
      if (!e.id || ids.has(e.id) || !['text', 'rect', 'ellipse', 'line', 'image', 'qr'].includes(e.type)) return 'element'; ids.add(e.id);
      if (![e.x, e.y, e.w, e.h].every((n) => Number.isFinite(n)) || Math.abs(e.x) > 20000 || Math.abs(e.y) > 20000 || e.w < 0 || e.h < 0 || e.w > 20000 || e.h > 20000) return 'geometry';
      if (e.opacity !== undefined && !(e.opacity >= 0 && e.opacity <= 1)) return 'opacity';
      for (const c of [e.fill, e.stroke, e.color]) if (c !== undefined && c !== 'none' && !isHex(c)) return 'colour';
      if (e.text !== undefined && e.text.length > 2000) return 'text';
      if (e.src !== undefined && e.src !== '' && !/^(data:image\/(png|jpeg|webp|svg\+xml);base64,|https:\/\/)/.test(e.src)) return 'image';
    }
  }
  return null;
}

/** Colours and fonts the scene uses that the kit does not allow (white, black and none are always fine). */
export function brandViolations(s: Scene, palette: string[], fonts: string[]): string[] {
  const ok = new Set([...palette.map((c) => c.toLowerCase()), '#ffffff', '#000000']); const okf = new Set(fonts.map((f) => f.toLowerCase())); const out = new Set<string>();
  for (const p of s.pages) { if (!ok.has(p.bg.toLowerCase())) out.add(p.bg.toLowerCase()); for (const e of p.els) { for (const c of [e.fill, e.stroke, e.color]) if (c && c !== 'none' && !ok.has(c.toLowerCase())) out.add(c.toLowerCase()); if (e.type === 'text' && e.font && !okf.has(e.font.toLowerCase())) out.add(e.font); } }
  return [...out];
}

/** Every locked element of the template must still be in the design, exactly as it was. Returns the ids that were changed or removed. */
export function lockedViolations(template: Scene, design: Scene): string[] {
  const now = new Map(design.pages.flatMap((p) => p.els).map((e) => [e.id, JSON.stringify(sortKeys(e))])); const bad: string[] = [];
  for (const e of template.pages.flatMap((p) => p.els)) if (e.zone === 'locked' && now.get(e.id) !== JSON.stringify(sortKeys(e))) bad.push(e.id);
  return bad;
}
const sortKeys = (o: unknown): unknown => (Array.isArray(o) ? o.map(sortKeys) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sortKeys(v)])) : o);
export const hasEditableZone = (s: Scene) => s.pages.some((p) => p.els.some((e) => e.zone === 'editable'));

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function wrapText(text: string, maxW: number, size: number): string[] {
  const cw = size * 0.55; const per = Math.max(1, Math.floor(maxW / cw)); const lines: string[] = [];
  for (const para of text.split('\n')) { let cur = ''; for (const word of para.split(/\s+/).filter(Boolean)) { const next = cur ? `${cur} ${word}` : word; if (next.length > per && cur) { lines.push(cur); cur = word; } else cur = next; } lines.push(cur); }
  return lines;
}
export type QrMatrix = (text: string) => { size: number; get: (r: number, c: number) => boolean };

/** One page as an SVG string. `qr` turns a text into a dark/light matrix; without it QR codes draw as a plain box. */
export function pageToSvg(p: Page, W: number, H: number, qr?: QrMatrix): string {
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${esc(p.bg)}"/>`];
  for (const e of p.els) {
    const cx = e.x + e.w / 2; const cy = e.y + e.h / 2; const tr = e.rot ? ` transform="rotate(${e.rot} ${cx} ${cy})"` : ''; const op = e.opacity !== undefined && e.opacity < 1 ? ` opacity="${e.opacity}"` : ''; const g = `<g${tr}${op}>`;
    if (e.type === 'rect') parts.push(`${g}<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${e.radius ?? 0}" fill="${esc(e.fill ?? 'none')}"${e.stroke ? ` stroke="${esc(e.stroke)}" stroke-width="${e.sw ?? 1}"` : ''}/></g>`);
    else if (e.type === 'ellipse') parts.push(`${g}<ellipse cx="${cx}" cy="${cy}" rx="${e.w / 2}" ry="${e.h / 2}" fill="${esc(e.fill ?? 'none')}"${e.stroke ? ` stroke="${esc(e.stroke)}" stroke-width="${e.sw ?? 1}"` : ''}/></g>`);
    else if (e.type === 'line') parts.push(`${g}<line x1="${e.x}" y1="${e.y}" x2="${e.x + e.w}" y2="${e.y + e.h}" stroke="${esc(e.stroke ?? '#000000')}" stroke-width="${e.sw ?? 2}"/></g>`);
    else if (e.type === 'image') { if (e.src) { const id = `c${e.id}`; parts.push(`${g}<clipPath id="${esc(id)}"><rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${e.radius ?? 0}"/></clipPath><image href="${esc(e.src)}" x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${esc(id)})"/></g>`); } else parts.push(`${g}<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="#e5e7eb"/></g>`); }
    else if (e.type === 'qr') {
      const m = qr?.(e.data ?? ''); if (!m) { parts.push(`${g}<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="#ffffff" stroke="#000000"/></g>`); continue; }
      const u = Math.min(e.w, e.h) / (m.size + 2); const cells: string[] = []; for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.get(r, c)) cells.push(`<rect x="${e.x + (c + 1) * u}" y="${e.y + (r + 1) * u}" width="${u}" height="${u}"/>`);
      parts.push(`${g}<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="#ffffff"/><g fill="${esc(e.fill ?? '#000000')}">${cells.join('')}</g></g>`);
    } else {
      const size = e.size ?? 32; const lines = wrapText(e.text ?? '', e.w, size); const anchor = e.align === 'center' ? 'middle' : e.align === 'right' ? 'end' : 'start'; const x = e.align === 'center' ? e.x + e.w / 2 : e.align === 'right' ? e.x + e.w : e.x;
      parts.push(`${g}<text x="${x}" y="${e.y + size}" font-family="${esc(e.font ?? 'Inter')}, sans-serif" font-size="${size}" font-weight="${e.weight ?? 400}" fill="${esc(e.color ?? '#111111')}" text-anchor="${anchor}" direction="${e.dir ?? 'ltr'}" unicode-bidi="plaintext">${lines.map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : size * 1.2}">${esc(l)}</tspan>`).join('')}</text></g>`);
    }
  }
  return `${parts.join('')}</svg>`;
}

/** Topmost unlocked element under a point (design pixels). */
export function hit(p: Page, x: number, y: number): El | null {
  for (let i = p.els.length - 1; i >= 0; i--) { const e = p.els[i]!; const pad = e.type === 'line' ? 8 : 0; if (x >= e.x - pad && x <= e.x + e.w + pad && y >= Math.min(e.y, e.y + e.h) - pad && y <= Math.max(e.y + e.h, e.y) + pad + (e.type === 'line' ? 0 : 0) && !e.locked) return e; }
  return null;
}
export type Align = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
export function alignEl(e: El, a: Align, W: number, H: number): El {
  const n = { ...e }; if (a === 'left') n.x = 0; else if (a === 'hcenter') n.x = Math.round((W - e.w) / 2); else if (a === 'right') n.x = W - e.w; else if (a === 'top') n.y = 0; else if (a === 'vcenter') n.y = Math.round((H - e.h) / 2); else n.y = H - e.h; return n;
}
export function reorder(els: El[], id: string, to: 'front' | 'back' | 'up' | 'down'): El[] {
  const i = els.findIndex((e) => e.id === id); if (i < 0) return els; const a = [...els]; const [e] = a.splice(i, 1); const j = to === 'front' ? a.length : to === 'back' ? 0 : to === 'up' ? Math.min(a.length, i + 1) : Math.max(0, i - 1); a.splice(j, 0, e!); return a;
}
/** One click to another format: everything scales together and is centred. */
export function resizeScene(s: Scene, fw: number, fh: number, tw: number, th: number): Scene {
  const k = Math.min(tw / fw, th / fh); const ox = (tw - fw * k) / 2; const oy = (th - fh * k) / 2; const r = (n: number) => Math.round(n * 100) / 100;
  return { pages: s.pages.map((p) => ({ ...p, els: p.els.map((e) => ({ ...e, x: r(e.x * k + ox), y: r(e.y * k + oy), w: r(e.w * k), h: r(e.h * k), ...(e.size ? { size: Math.max(6, r(e.size * k)) } : {}), ...(e.sw ? { sw: r(e.sw * k) } : {}), ...(e.radius ? { radius: r(e.radius * k) } : {}) })) })) };
}
export const sizeKey = (w: number, h: number) => SIZES.find((x) => x.w === w && x.h === h)?.key ?? 'custom';

/** Stand-in caption writer (a real model plugs in here): three options in the chosen language, brand disclaimer last. Always reviewed by a person. */
export function suggestCaptions(brief: string, lang: 'en' | 'ar', disclaimer = ''): string[] {
  const b = brief.trim().slice(0, 140); if (!b) return [];
  const tail = disclaimer ? `\n${disclaimer}` : '';
  const out = lang === 'ar' ? [`${b} ✨ احجز مكانك اليوم.`, `جديدنا: ${b}. نسعد بخدمتكم.`, `لا تفوّت الفرصة: ${b}. العرض لفترة محدودة.`] : [`${b} ✨ Book your spot today.`, `New from us: ${b}. We can't wait to see you.`, `Don't miss out: ${b}. For a limited time only.`];
  return out.map((c) => c + tail);
}
export const hashtagsFor = (brief: string, lang: 'en' | 'ar'): string[] => [...new Set(brief.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3))].slice(0, 5).map((w) => `#${w}`).concat(lang === 'ar' ? ['#الإمارات', '#دبي'] : ['#UAE', '#Dubai']);
