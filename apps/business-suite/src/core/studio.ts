/** Design studio scene rules: presets, drawing to SVG, brand and locked-zone checks, smart resize. The editor, the demo store, the database checks and the exports all use this one scene format. */
export type ElType = 'text' | 'rect' | 'ellipse' | 'line' | 'image' | 'qr' | 'shape';
export const TYPE_NAME: Record<ElType, [string, string]> = { text: ['Text', 'نص'], rect: ['Rectangle', 'مستطيل'], ellipse: ['Circle', 'دائرة'], line: ['Line', 'خط'], image: ['Picture', 'صورة'], qr: ['QR code', 'رمز QR'], shape: ['Shape', 'شكل'] };
export const EL_TYPES: ElType[] = ['text', 'rect', 'ellipse', 'line', 'image', 'qr', 'shape'];
export interface El {
  id: string; type: ElType; x: number; y: number; w: number; h: number; rot?: number; opacity?: number; locked?: boolean; zone?: 'locked' | 'editable'; name?: string;
  fill?: string; stroke?: string; sw?: number; radius?: number; text?: string; font?: string; size?: number; weight?: number; color?: string; align?: 'left' | 'center' | 'right'; dir?: 'ltr' | 'rtl';
  /** shape key, second gradient colour and angle, drop shadow (blur, offset, colour), text spacing and style, curved text, flip, image filters and fit */
  alt?: string; shape?: string; fill2?: string; ga?: number; sh?: number; sx?: number; sy?: number; sc?: string; ls?: number; lh?: number; italic?: boolean; underline?: boolean; upper?: boolean; curve?: number;
  fx?: boolean; fy?: boolean; fb?: number; fc?: number; fs?: number; fg?: number; fbl?: number; fit?: 'cover' | 'contain'; src?: string; data?: string;
}
export interface Page { id: string; bg: string; bg2?: string; bga?: number; pat?: 'dots' | 'stripes' | 'grid'; patc?: string; els: El[] }
export interface Scene { pages: Page[] }
export interface SizePreset { key: string; en: string; ar: string; w: number; h: number }

export const SIZES: SizePreset[] = [
  { key: 'ig-post', en: 'Instagram post', ar: 'منشور إنستغرام', w: 1080, h: 1080 }, { key: 'ig-story', en: 'Instagram story', ar: 'قصة إنستغرام', w: 1080, h: 1920 }, { key: 'fb-post', en: 'Facebook post', ar: 'منشور فيسبوك', w: 1200, h: 630 },
  { key: 'fb-cover', en: 'Facebook cover', ar: 'غلاف فيسبوك', w: 820, h: 312 }, { key: 'wa-status', en: 'WhatsApp status', ar: 'حالة واتساب', w: 1080, h: 1920 }, { key: 'banner', en: 'Web banner', ar: 'بانر ويب', w: 1920, h: 600 },
  { key: 'email', en: 'Email header', ar: 'ترويسة بريد', w: 600, h: 200 }, { key: 'a4', en: 'A4 flyer', ar: 'نشرة A4', w: 794, h: 1123 }, { key: 'a5', en: 'A5 flyer', ar: 'نشرة A5', w: 559, h: 794 },
  { key: 'poster', en: 'Poster (A3)', ar: 'ملصق (A3)', w: 1123, h: 1587 }, { key: 'rollup', en: 'Roll-up banner', ar: 'رول أب', w: 800, h: 2000 }, { key: 'menu', en: 'Menu', ar: 'قائمة', w: 794, h: 1123 }, { key: 'card', en: 'Business card', ar: 'بطاقة عمل', w: 336, h: 192 },
];
/** Ready-made shapes and icons, each a path in a 100 by 100 box. */
export const SHAPES: Record<string, { en: string; ar: string; d: string; cat: 'basic' | 'arrows' | 'icons' | 'badges' }> = {
  triangle: { en: 'Triangle', ar: 'مثلث', d: 'M50 6 L96 92 H4 Z', cat: 'basic' }, diamond: { en: 'Diamond', ar: 'معين', d: 'M50 4 L96 50 L50 96 L4 50 Z', cat: 'basic' },
  pentagon: { en: 'Pentagon', ar: 'خماسي', d: 'M50 4 L96 38 L78 94 H22 L4 38 Z', cat: 'basic' }, hexagon: { en: 'Hexagon', ar: 'سداسي', d: 'M26 8 H74 L98 50 L74 92 H26 L2 50 Z', cat: 'basic' },
  star: { en: 'Star', ar: 'نجمة', d: 'M50 4 L62 36 L96 38 L70 60 L79 94 L50 75 L21 94 L30 60 L4 38 L38 36 Z', cat: 'basic' }, cross: { en: 'Cross', ar: 'صليب', d: 'M36 4 H64 V36 H96 V64 H64 V96 H36 V64 H4 V36 H36 Z', cat: 'basic' },
  heart: { en: 'Heart', ar: 'قلب', d: 'M50 92 C10 60 2 38 2 26 C2 12 14 4 26 4 C38 4 46 12 50 20 C54 12 62 4 74 4 C86 4 98 12 98 26 C98 38 90 60 50 92 Z', cat: 'basic' },
  burst: { en: 'Burst', ar: 'انفجار', d: 'M50 2 L58 22 L78 10 L76 32 L98 30 L84 48 L98 66 L76 66 L78 90 L58 78 L50 98 L42 78 L22 90 L24 66 L2 66 L16 48 L2 30 L24 32 L22 10 L42 22 Z', cat: 'badges' },
  ribbon: { en: 'Ribbon', ar: 'شريط', d: 'M2 22 H98 L86 50 L98 78 H2 L14 50 Z', cat: 'badges' }, tag: { en: 'Price tag', ar: 'بطاقة سعر', d: 'M4 4 H58 L96 50 L58 96 H4 Z', cat: 'badges' },
  speech: { en: 'Speech bubble', ar: 'فقاعة حوار', d: 'M8 8 H92 V66 H44 L22 92 L26 66 H8 Z', cat: 'badges' }, shield: { en: 'Shield', ar: 'درع', d: 'M50 4 L92 18 V50 C92 74 72 90 50 98 C28 90 8 74 8 50 V18 Z', cat: 'badges' },
  arrow: { en: 'Arrow', ar: 'سهم', d: 'M4 38 H58 V14 L96 50 L58 86 V62 H4 Z', cat: 'arrows' }, chevron: { en: 'Chevron', ar: 'شيفرون', d: 'M6 6 H46 L94 50 L46 94 H6 L54 50 Z', cat: 'arrows' },
  uturn: { en: 'Curved arrow', ar: 'سهم منحن', d: 'M6 90 V50 C6 24 26 10 50 10 H70 V-2 L98 24 L70 50 V36 H50 C40 36 32 42 32 52 V90 Z', cat: 'arrows' },
  phone: { en: 'Phone', ar: 'هاتف', d: 'M26 2 H74 C78 2 82 6 82 10 V90 C82 94 78 98 74 98 H26 C22 98 18 94 18 90 V10 C18 6 22 2 26 2 Z M26 14 V78 H74 V14 Z M50 84 a4 4 0 1 0 0.1 0 Z', cat: 'icons' },
  pin: { en: 'Location', ar: 'موقع', d: 'M50 2 C28 2 14 18 14 38 C14 62 50 98 50 98 C50 98 86 62 86 38 C86 18 72 2 50 2 Z M50 26 a12 12 0 1 1 -0.1 0 Z', cat: 'icons' },
  clock: { en: 'Clock', ar: 'ساعة', d: 'M50 2 a48 48 0 1 0 0.1 0 Z M44 20 H56 V48 L76 60 L70 70 L44 54 Z', cat: 'icons' }, mail: { en: 'Mail', ar: 'بريد', d: 'M4 16 H96 V84 H4 Z M10 24 L50 56 L90 24 V22 H10 Z', cat: 'icons' },
  sun: { en: 'Sun', ar: 'شمس', d: 'M50 26 a24 24 0 1 0 0.1 0 Z M46 2 H54 V16 H46 Z M46 84 H54 V98 H46 Z M2 46 H16 V54 H2 Z M84 46 H98 V54 H84 Z', cat: 'icons' }, check: { en: 'Check', ar: 'علامة صح', d: 'M4 52 L18 38 L40 60 L82 14 L96 28 L40 88 Z', cat: 'icons' },
  moon: { en: 'Crescent', ar: 'هلال', d: 'M70 4 C42 8 22 28 22 52 C22 78 44 96 70 96 C54 88 46 72 46 52 C46 32 56 14 70 4 Z', cat: 'icons' }, leaf: { en: 'Leaf', ar: 'ورقة', d: 'M8 92 C8 40 40 8 94 6 C94 60 62 92 8 92 Z', cat: 'icons' },
  bolt: { en: 'Bolt', ar: 'صاعقة', d: 'M58 2 L18 56 H44 L38 98 L82 40 H54 Z', cat: 'icons' }, cup: { en: 'Cup', ar: 'كوب', d: 'M10 20 H70 V62 C70 78 58 90 40 90 C22 90 10 78 10 62 Z M70 28 H84 C92 28 94 36 94 42 C94 52 88 58 78 58 H70 V50 H78 C82 50 86 48 86 44 C86 38 84 36 80 36 H70 Z', cat: 'icons' },
};
export const MIN_SIDE = 100; export const MAX_SIDE = 4000; export const MAX_PAGES = 20; export const MAX_ELS = 300; export const MAX_BYTES = 3_000_000;
export const FONTS = ['Inter', 'Georgia', 'Arial', 'Tahoma', 'Courier New', 'Trebuchet MS', 'Verdana', 'Times New Roman'];
const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
export const newId = (p = 'e') => `${p}${Math.random().toString(36).slice(2, 9)}`;
export const blankScene = (bg = '#ffffff'): Scene => ({ pages: [{ id: newId('p'), bg, els: [] }] });

export function makeEl(type: ElType, W: number, H: number, shape = 'star'): El {
  const base = { id: newId(), type, x: Math.round(W * 0.1), y: Math.round(H * 0.1) } as El;
  if (type === 'text') return { ...base, w: Math.round(W * 0.6), h: Math.round(Math.max(60, W * 0.08)), text: 'Your text', font: 'Inter', size: Math.round(Math.max(24, W * 0.05)), weight: 700, color: '#111111', align: 'left', dir: 'ltr' };
  if (type === 'line') return { ...base, w: Math.round(W * 0.4), h: 0, stroke: '#111111', sw: 4 };
  if (type === 'qr') return { ...base, w: Math.round(Math.min(W, H) * 0.2), h: Math.round(Math.min(W, H) * 0.2), data: 'https://example.com', fill: '#000000' };
  if (type === 'image') return { ...base, w: Math.round(W * 0.4), h: Math.round(W * 0.4), src: '' };
  if (type === 'shape') return { ...base, w: Math.round(W * 0.25), h: Math.round(W * 0.25), fill: '#2f6fb3', shape, name: SHAPES[shape]?.en };
  return { ...base, w: Math.round(W * 0.3), h: Math.round(W * 0.3), fill: '#2f6fb3', radius: 0 };
}

export function validateScene(s: Scene, W: number, H: number): string | null {
  if (!Number.isInteger(W) || !Number.isInteger(H) || W < MIN_SIDE || H < MIN_SIDE || W > MAX_SIDE || H > MAX_SIDE) return 'size';
  if (!s || !Array.isArray(s.pages) || s.pages.length < 1 || s.pages.length > MAX_PAGES) return 'pages';
  if (JSON.stringify(s).length > MAX_BYTES) return 'too_big';
  const ids = new Set<string>();
  for (const p of s.pages) {
    if (!isHex(p.bg) || (p.bg2 !== undefined && !isHex(p.bg2)) || (p.patc !== undefined && !isHex(p.patc)) || (p.pat !== undefined && !['dots', 'stripes', 'grid'].includes(p.pat)) || !Array.isArray(p.els) || p.els.length > MAX_ELS) return 'page';
    for (const e of p.els) {
      if (!e.id || ids.has(e.id) || !EL_TYPES.includes(e.type)) return 'element'; ids.add(e.id);
      if (![e.x, e.y, e.w, e.h].every((n) => Number.isFinite(n)) || Math.abs(e.x) > 20000 || Math.abs(e.y) > 20000 || e.w < 0 || e.h < 0 || e.w > 20000 || e.h > 20000) return 'geometry';
      if (e.opacity !== undefined && !(e.opacity >= 0 && e.opacity <= 1)) return 'opacity';
      for (const c of [e.fill, e.stroke, e.color, e.fill2, e.sc]) if (c !== undefined && c !== 'none' && !isHex(c)) return 'colour';
      if (e.type === 'shape' && !(e.shape && e.shape in SHAPES)) return 'element';
      for (const [k, lo, hi] of NUMS) { const v = e[k]; if (v !== undefined && !(typeof v === 'number' && v >= lo && v <= hi)) return 'number'; }
      if (e.text !== undefined && e.text.length > 2000) return 'text';
      if (e.alt !== undefined && (typeof e.alt !== 'string' || e.alt.length > 300)) return 'text';
      if (e.src !== undefined && e.src !== '' && !/^(data:image\/(png|jpeg|webp|svg\+xml);base64,|https:\/\/)/.test(e.src)) return 'image';
    }
  }
  return null;
}

const NUMS: [keyof El, number, number][] = [['sh', 0, 200], ['sx', -500, 500], ['sy', -500, 500], ['ls', -20, 200], ['lh', 0.5, 4], ['curve', -100, 100], ['fb', 0, 300], ['fc', 0, 300], ['fs', 0, 300], ['fg', 0, 100], ['fbl', 0, 100], ['ga', -360, 360], ['sw', 0, 1000], ['size', 1, 2000], ['rot', -360, 360]];

/** Colours and fonts the scene uses that the kit does not allow (white, black and none are always fine). */
export function brandViolations(s: Scene, palette: string[], fonts: string[]): string[] {
  const ok = new Set([...palette.map((c) => c.toLowerCase()), '#ffffff', '#000000']); const okf = new Set(fonts.map((f) => f.toLowerCase())); const out = new Set<string>();
  for (const p of s.pages) { for (const c of [p.bg, p.bg2, p.patc]) if (c && !ok.has(c.toLowerCase())) out.add(c.toLowerCase()); for (const e of p.els) { for (const c of [e.fill, e.stroke, e.color, e.fill2, e.sc]) if (c && c !== 'none' && !ok.has(c.toLowerCase())) out.add(c.toLowerCase()); if (e.type === 'text' && e.font && !okf.has(e.font.toLowerCase())) out.add(e.font); } }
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

const n2 = (v: number) => Math.round(v * 100) / 100;
const uid = (id: string) => id.replace(/[^a-zA-Z0-9]/g, '');
const grad = (e: El) => (e.fill && e.fill2 && e.fill !== 'none' ? `url(#g${uid(e.id)})` : esc(e.fill ?? 'none'));
const gradDef = (id: string, c1: string, c2: string, ang: number) => { const r = ((ang ?? 0) * Math.PI) / 180; const dx = Math.cos(r) / 2; const dy = Math.sin(r) / 2; return `<linearGradient id="${id}" x1="${n2(0.5 - dx)}" y1="${n2(0.5 - dy)}" x2="${n2(0.5 + dx)}" y2="${n2(0.5 + dy)}"><stop offset="0" stop-color="${esc(c1)}"/><stop offset="1" stop-color="${esc(c2)}"/></linearGradient>`; };
/** Line breaks for text: width per character grows with letter spacing. */
export function textLines(e: El): string[] { const size = e.size ?? 32; const t = e.upper ? (e.text ?? '').toUpperCase() : e.text ?? ''; return wrapText(t, e.w, size + (e.ls ?? 0) * 1.8); }
/** Visual height of a text block. */
export const textHeight = (e: El) => Math.max(e.h, textLines(e).length * (e.size ?? 32) * (e.lh ?? 1.2));

/** One page as an SVG string. `qr` turns a text into a dark/light matrix; without it QR codes draw as a plain box. */
export function pageToSvg(p: Page, W: number, H: number, qr?: QrMatrix, noBg = false): string {
  const defs: string[] = []; const body: string[] = [];
  if (p.bg2) defs.push(gradDef('pg', p.bg, p.bg2, p.bga ?? 90).replace('x1=', 'x1=').replace('<linearGradient', '<linearGradient'));
  if (!noBg) body.push(`<rect width="${W}" height="${H}" fill="${p.bg2 ? 'url(#pg)' : esc(p.bg)}"/>`);
  if (p.pat && !noBg) { const c = esc(p.patc ?? '#000000'); const u = Math.max(16, Math.round(Math.min(W, H) / 40));
    defs.push(p.pat === 'dots' ? `<pattern id="pp" width="${u}" height="${u}" patternUnits="userSpaceOnUse"><circle cx="${u / 2}" cy="${u / 2}" r="${n2(u / 10)}" fill="${c}"/></pattern>` : p.pat === 'stripes' ? `<pattern id="pp" width="${u}" height="${u}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="${u / 4}" height="${u}" fill="${c}"/></pattern>` : `<pattern id="pp" width="${u}" height="${u}" patternUnits="userSpaceOnUse"><path d="M${u} 0 H0 V${u}" fill="none" stroke="${c}" stroke-width="1"/></pattern>`);
    body.push(`<rect width="${W}" height="${H}" fill="url(#pp)" opacity="0.18"/>`); }
  for (const e of p.els) {
    const k = uid(e.id); const cx = e.x + e.w / 2; const cy = e.y + e.h / 2; const tf: string[] = [];
    if (e.rot) tf.push(`rotate(${e.rot} ${cx} ${cy})`); if (e.fx || e.fy) tf.push(`translate(${e.fx ? 2 * cx : 0} ${e.fy ? 2 * cy : 0}) scale(${e.fx ? -1 : 1} ${e.fy ? -1 : 1})`);
    const op = e.opacity !== undefined && e.opacity < 1 ? ` opacity="${e.opacity}"` : ''; let filt = '';
    if (e.sh || e.sx || e.sy) { defs.push(`<filter id="s${k}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="${e.sx ?? 0}" dy="${e.sy ?? 0}" stdDeviation="${n2((e.sh ?? 0) / 2)}" flood-color="${esc(e.sc ?? '#000000')}" flood-opacity="0.45"/></filter>`); filt = ` filter="url(#s${k})"`; }
    const g = `<g${tf.length ? ` transform="${tf.join(' ')}"` : ''}${op}${filt}>${e.alt ? `<title>${esc(e.alt)}</title>` : ''}`; const st = e.stroke ? ` stroke="${esc(e.stroke)}" stroke-width="${e.sw ?? 1}" stroke-linejoin="round"` : '';
    if (e.fill2 && e.fill && e.type !== 'text' && e.type !== 'line' && e.type !== 'image') defs.push(gradDef(`g${k}`, e.fill, e.fill2, e.ga ?? 90));
    if (e.type === 'rect') body.push(`${g}<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${e.radius ?? 0}" fill="${grad(e)}"${st}/></g>`);
    else if (e.type === 'ellipse') body.push(`${g}<ellipse cx="${cx}" cy="${cy}" rx="${e.w / 2}" ry="${e.h / 2}" fill="${grad(e)}"${st}/></g>`);
    else if (e.type === 'shape') { const sh = SHAPES[e.shape ?? '']; if (sh) body.push(`${g}<path d="${sh.d}" transform="translate(${e.x} ${e.y}) scale(${n2(e.w / 100)} ${n2(e.h / 100)})" fill="${grad(e)}" fill-rule="evenodd"${e.stroke ? ` stroke="${esc(e.stroke)}" stroke-width="${n2((e.sw ?? 1) / (Math.max(e.w, 1) / 100))}" stroke-linejoin="round"` : ''}/></g>`); }
    else if (e.type === 'line') body.push(`${g}<line x1="${e.x}" y1="${e.y}" x2="${e.x + e.w}" y2="${e.y + e.h}" stroke="${esc(e.stroke ?? '#000000')}" stroke-width="${e.sw ?? 2}" stroke-linecap="round"/></g>`);
    else if (e.type === 'image') {
      if (!e.src) { body.push(`${g}<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${e.radius ?? 0}" fill="#e5e7eb" stroke="#9ca3af" stroke-dasharray="8 6"/></g>`); continue; }
      const id = `c${k}`; const fl: string[] = [];
      if (e.fb !== undefined && e.fb !== 100) fl.push(`<feComponentTransfer><feFuncR type="linear" slope="${e.fb / 100}"/><feFuncG type="linear" slope="${e.fb / 100}"/><feFuncB type="linear" slope="${e.fb / 100}"/></feComponentTransfer>`);
      if (e.fc !== undefined && e.fc !== 100) { const c = e.fc / 100; const o = n2(0.5 - 0.5 * c); fl.push(`<feComponentTransfer><feFuncR type="linear" slope="${c}" intercept="${o}"/><feFuncG type="linear" slope="${c}" intercept="${o}"/><feFuncB type="linear" slope="${c}" intercept="${o}"/></feComponentTransfer>`); }
      if (e.fs !== undefined && e.fs !== 100) fl.push(`<feColorMatrix type="saturate" values="${e.fs / 100}"/>`); if (e.fg) fl.push(`<feColorMatrix type="saturate" values="${n2(1 - e.fg / 100)}"/>`); if (e.fbl) fl.push(`<feGaussianBlur stdDeviation="${n2(e.fbl / 4)}"/>`);
      if (fl.length) defs.push(`<filter id="f${k}" color-interpolation-filters="sRGB">${fl.join('')}</filter>`);
      const rx = Math.min(e.radius ?? 0, Math.min(e.w, e.h) / 2);
      body.push(`${g}<clipPath id="${id}"><rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${rx}"/></clipPath><image href="${esc(e.src)}" x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" preserveAspectRatio="xMidYMid ${e.fit === 'contain' ? 'meet' : 'slice'}" clip-path="url(#${id})"${fl.length ? ` filter="url(#f${k})"` : ''}/>${e.stroke ? `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${rx}" fill="none"${st}/>` : ''}</g>`);
    } else if (e.type === 'qr') {
      const m = qr?.(e.data ?? ''); if (!m) { body.push(`${g}<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="#ffffff" stroke="#000000"/></g>`); continue; }
      const u = Math.min(e.w, e.h) / (m.size + 2); const cells: string[] = []; for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.get(r, c)) cells.push(`<rect x="${n2(e.x + (c + 1) * u)}" y="${n2(e.y + (r + 1) * u)}" width="${n2(u + 0.2)}" height="${n2(u + 0.2)}"/>`);
      body.push(`${g}<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="#ffffff"/><g fill="${esc(e.fill ?? '#000000')}">${cells.join('')}</g></g>`);
    } else {
      const size = e.size ?? 32; const lines = textLines(e); const lh = e.lh ?? 1.2; const anchor = e.align === 'center' ? 'middle' : e.align === 'right' ? 'end' : 'start'; const x = e.align === 'center' ? e.x + e.w / 2 : e.align === 'right' ? e.x + e.w : e.x;
      const attrs = `font-family="${esc(e.font ?? 'Inter')}, sans-serif" font-size="${size}" font-weight="${e.weight ?? 400}"${e.italic ? ' font-style="italic"' : ''}${e.underline ? ' text-decoration="underline"' : ''}${e.ls ? ` letter-spacing="${e.ls}"` : ''} fill="${esc(e.color ?? '#111111')}"${e.stroke ? ` stroke="${esc(e.stroke)}" stroke-width="${e.sw ?? 1}" paint-order="stroke" stroke-linejoin="round"` : ''} direction="${e.dir ?? 'ltr'}" unicode-bidi="plaintext"`;
      if (e.curve) { const sag = Math.max(1, (Math.abs(e.curve) / 100) * (e.w / 2)); const r = (e.w * e.w / 4 + sag * sag) / (2 * sag); const up = e.curve > 0; const y0 = e.y + size + (up ? sag : -sag);
        defs.push(`<path id="t${k}" d="M${e.x} ${n2(y0)} A${n2(r)} ${n2(r)} 0 0 ${up ? 1 : 0} ${e.x + e.w} ${n2(y0)}"/>`); body.push(`${g}<text ${attrs} text-anchor="middle"><textPath href="#t${k}" startOffset="50%">${esc(lines.join(' '))}</textPath></text></g>`); }
      else body.push(`${g}<text x="${x}" y="${n2(e.y + size)}" ${attrs} text-anchor="${anchor}">${lines.map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : n2(size * lh)}">${esc(l)}</tspan>`).join('')}</text></g>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body.join('')}</svg>`;
}

export interface Box { x: number; y: number; w: number; h: number }
/** Box around an element after rotation (design pixels). */
export function bbox(e: El): Box {
  const h = e.type === 'text' ? textHeight(e) : e.h; const x0 = Math.min(e.x, e.x + e.w); const y0 = Math.min(e.y, e.y + h); const w = Math.abs(e.w); const hh = Math.abs(h);
  if (!e.rot) return { x: x0, y: y0, w, h: hh }; const r = (e.rot * Math.PI) / 180; const cs = Math.abs(Math.cos(r)); const sn = Math.abs(Math.sin(r)); const bw = w * cs + hh * sn; const bh = w * sn + hh * cs; const cx = x0 + w / 2; const cy = y0 + hh / 2;
  return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
}
export const unionBox = (bs: Box[]): Box => { const x1 = Math.min(...bs.map((b) => b.x)); const y1 = Math.min(...bs.map((b) => b.y)); const x2 = Math.max(...bs.map((b) => b.x + b.w)); const y2 = Math.max(...bs.map((b) => b.y + b.h)); return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }; };

/** Topmost unlocked element under a point (design pixels); rotation is taken into account. */
export function hit(p: Page, x: number, y: number, includeLocked = false): El | null {
  for (let i = p.els.length - 1; i >= 0; i--) {
    const e = p.els[i]!; if (e.locked && !includeLocked) continue; const b = bbox({ ...e, rot: 0 }); const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 }; let px = x; let py = y;
    if (e.rot) { const r = (-e.rot * Math.PI) / 180; px = c.x + (x - c.x) * Math.cos(r) - (y - c.y) * Math.sin(r); py = c.y + (x - c.x) * Math.sin(r) + (y - c.y) * Math.cos(r); }
    const pad = e.type === 'line' ? 10 : 0; if (px >= b.x - pad && px <= b.x + b.w + pad && py >= b.y - pad && py <= b.y + b.h + pad) return e;
  }
  return null;
}
/** Snaps a moving box to the page edges and centre and to other elements; returns the shift to apply and the guide lines to draw. */
export function snapBox(m: Box, others: Box[], W: number, H: number, thr: number): { dx: number; dy: number; gx: number[]; gy: number[] } {
  const xs = [0, W / 2, W, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])]; const ys = [0, H / 2, H, ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h])];
  const best = (pts: number[], cands: number[]) => { let d = Infinity; let at = NaN; for (const p of pts) for (const c of cands) if (Math.abs(c - p) < Math.abs(d) && Math.abs(c - p) <= thr) { d = c - p; at = c; } return Number.isFinite(d) ? { d, at } : null; };
  const bx = best([m.x, m.x + m.w / 2, m.x + m.w], xs); const by = best([m.y, m.y + m.h / 2, m.y + m.h], ys);
  return { dx: bx?.d ?? 0, dy: by?.d ?? 0, gx: bx ? [bx.at] : [], gy: by ? [by.at] : [] };
}
/** Evenly spaces three or more elements between the outer two. */
export function distribute(els: El[], ids: string[], axis: 'h' | 'v'): El[] {
  const sel = els.filter((e) => ids.includes(e.id)).map((e) => ({ e, b: bbox(e) })).sort((a, b) => (axis === 'h' ? a.b.x - b.b.x : a.b.y - b.b.y)); if (sel.length < 3) return els;
  const first = sel[0]!.b; const last = sel[sel.length - 1]!.b; const total = axis === 'h' ? last.x + last.w - first.x : last.y + last.h - first.y; const used = sel.reduce((s, o) => s + (axis === 'h' ? o.b.w : o.b.h), 0); const gap = (total - used) / (sel.length - 1);
  let pos = axis === 'h' ? first.x : first.y; const move = new Map<string, number>(); for (const o of sel) { const cur = axis === 'h' ? o.b.x : o.b.y; move.set(o.e.id, pos - cur); pos += (axis === 'h' ? o.b.w : o.b.h) + gap; }
  return els.map((e) => (move.has(e.id) ? { ...e, ...(axis === 'h' ? { x: n2(e.x + move.get(e.id)!) } : { y: n2(e.y + move.get(e.id)!) }) } : e));
}
/** Aligns each chosen element to the page (one element) or to the box around all of them (several). */
export function alignMany(els: El[], ids: string[], a: Align, W: number, H: number): El[] {
  const sel = els.filter((e) => ids.includes(e.id)); if (!sel.length) return els; const box = sel.length === 1 ? { x: 0, y: 0, w: W, h: H } : unionBox(sel.map(bbox));
  return els.map((e) => { if (!ids.includes(e.id)) return e; const b = bbox(e); const n = { ...e };
    if (a === 'left') n.x = n2(e.x + box.x - b.x); else if (a === 'hcenter') n.x = n2(e.x + box.x + box.w / 2 - (b.x + b.w / 2)); else if (a === 'right') n.x = n2(e.x + box.x + box.w - (b.x + b.w));
    else if (a === 'top') n.y = n2(e.y + box.y - b.y); else if (a === 'vcenter') n.y = n2(e.y + box.y + box.h / 2 - (b.y + b.h / 2)); else n.y = n2(e.y + box.y + box.h - (b.y + b.h)); return n; });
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
