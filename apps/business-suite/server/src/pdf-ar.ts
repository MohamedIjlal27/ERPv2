// A PDF writer for documents that mix English and Arabic (quotes, invoices). Arabic runs are shaped (letters take their joined forms), put in visual order and drawn with an
// embedded Noto Naskh Arabic (SIL Open Font License 1.1, see server/assets/fonts/OFL.txt); everything else uses the built-in Helvetica. No dependencies.
// shortcut: Arabic letters outside the basic Arabic block (Persian pe, che, gaf...) print in their isolated form and vowel marks are dropped; lines are not wrapped, so keep lines short.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import type { PdfLine } from './shared/pdf.ts';

// ---------------------------------------------------------------- the font file (TrueType, glyph outlines)
export interface Face { data: Buffer; upem: number; ascent: number; descent: number; bbox: [number, number, number, number]; glyph(code: number): number; advance(g: number): number }
export function parseFace(data: Buffer): Face {
  if (data.readUInt32BE(0) !== 0x00010000) throw new Error('not a TrueType font');
  const n = data.readUInt16BE(4); const T: Record<string, number> = {};
  for (let i = 0; i < n; i++) { const o = 12 + i * 16; T[data.toString('latin1', o, o + 4)] = data.readUInt32BE(o + 8); }
  for (const t of ['head', 'hhea', 'hmtx', 'maxp', 'cmap']) if (T[t] === undefined) throw new Error(`font has no ${t} table`);
  const upem = data.readUInt16BE(T.head! + 18); const bbox: Face['bbox'] = [data.readInt16BE(T.head! + 36), data.readInt16BE(T.head! + 38), data.readInt16BE(T.head! + 40), data.readInt16BE(T.head! + 42)];
  const nh = data.readUInt16BE(T.hhea! + 34); const hm = T.hmtx!; const cm = T.cmap!; let sub = -1;
  for (let i = 0, k = data.readUInt16BE(cm + 2); i < k; i++) { const r = cm + 4 + i * 8; if (data.readUInt16BE(r) === 3 && data.readUInt16BE(r + 2) === 1) sub = cm + data.readUInt32BE(r + 4); }
  if (sub < 0 || data.readUInt16BE(sub) !== 4) throw new Error('font has no format 4 character map');
  const sc = data.readUInt16BE(sub + 6) / 2; const end = sub + 14, start = end + sc * 2 + 2, delta = start + sc * 2, range = delta + sc * 2;
  const glyph = (u: number): number => {
    if (u > 0xffff) return 0;
    for (let i = 0; i < sc; i++) {
      if (u > data.readUInt16BE(end + i * 2)) continue; const s = data.readUInt16BE(start + i * 2); if (u < s) return 0;
      const d = data.readUInt16BE(delta + i * 2), r = data.readUInt16BE(range + i * 2); if (r === 0) return (u + d) & 0xffff;
      const g = data.readUInt16BE(range + i * 2 + r + (u - s) * 2); return g === 0 ? 0 : (g + d) & 0xffff;
    }
    return 0;
  };
  return { data, upem, ascent: data.readInt16BE(T.hhea! + 4), descent: data.readInt16BE(T.hhea! + 6), bbox, glyph, advance: (g) => data.readUInt16BE(hm + 4 * Math.min(g, nh - 1)) };
}

// ---------------------------------------------------------------- shaping: letter -> isolated, final, initial, medial forms (Arabic Presentation Forms-B)
// [letter, isolated form, number of forms]: two-form letters join only to the letter before them
const LETTERS: [number, number, 1 | 2 | 4][] = [[0x621, 0xfe80, 1], [0x622, 0xfe81, 2], [0x623, 0xfe83, 2], [0x624, 0xfe85, 2], [0x625, 0xfe87, 2], [0x626, 0xfe89, 4], [0x627, 0xfe8d, 2], [0x628, 0xfe8f, 4], [0x629, 0xfe93, 2], [0x62a, 0xfe95, 4], [0x62b, 0xfe99, 4], [0x62c, 0xfe9d, 4], [0x62d, 0xfea1, 4], [0x62e, 0xfea5, 4], [0x62f, 0xfea9, 2], [0x630, 0xfeab, 2], [0x631, 0xfead, 2], [0x632, 0xfeaf, 2], [0x633, 0xfeb1, 4], [0x634, 0xfeb5, 4], [0x635, 0xfeb9, 4], [0x636, 0xfebd, 4], [0x637, 0xfec1, 4], [0x638, 0xfec5, 4], [0x639, 0xfec9, 4], [0x63a, 0xfecd, 4], [0x641, 0xfed1, 4], [0x642, 0xfed5, 4], [0x643, 0xfed9, 4], [0x644, 0xfedd, 4], [0x645, 0xfee1, 4], [0x646, 0xfee5, 4], [0x647, 0xfee9, 4], [0x648, 0xfeed, 2], [0x649, 0xfeef, 2], [0x64a, 0xfef1, 4]];
const FORM = new Map(LETTERS.map(([u, iso, k]) => [u, { iso, k }]));
const TATWEEL = 0x640, LAM = 0x644, ALEF: Record<number, number> = { 0x622: 0xfef5, 0x623: 0xfef7, 0x625: 0xfef9, 0x627: 0xfefb };   // lam + alef joins into one ligature glyph (isolated form; final form is +1)
const isMark = (u: number) => (u >= 0x64b && u <= 0x65f) || u === 0x670;
const isLetter = (u: number) => FORM.has(u) || u === TATWEEL || (u >= 0x600 && u <= 0x6ff && !isMark(u) && !(u >= 0x660 && u <= 0x669) && u !== 0x60c && u !== 0x61b && u !== 0x61f);
const joinsPrev = (u: number) => u === TATWEEL || (FORM.get(u)?.k ?? 1) >= 2;         // a letter that connects to the letter before it
const joinsNext = (u: number) => u === TATWEEL || FORM.get(u)?.k === 4;               // a letter that connects to the letter after it

/** the glyph ids of one word of Arabic letters in reading order (first letter first) */
export function shapeWord(face: Face, word: number[]): number[] {
  const w = word.filter((u) => !isMark(u)); const out: number[] = [];
  const pick = (u: number, form: 0 | 1 | 2 | 3) => { const f = FORM.get(u); if (!f) return face.glyph(u); const g = face.glyph(f.iso + (f.k === 1 ? 0 : f.k === 2 ? Math.min(form, 1) : form === 0 ? 0 : form)); return g || face.glyph(u); };
  for (let i = 0; i < w.length; i++) {
    const u = w[i]!, prev = w[i - 1], next = w[i + 1]; const before = prev !== undefined && joinsNext(prev) && joinsPrev(u);
    if (u === LAM && next !== undefined && ALEF[next]) { const lig = ALEF[next]! + (before ? 1 : 0); out.push(face.glyph(lig) || face.glyph(u)); i++; continue; }
    const after = next !== undefined && joinsNext(u) && joinsPrev(next); out.push(pick(u, before && after ? 3 : before ? 1 : after ? 2 : 0));
  }
  return out;
}

// ---------------------------------------------------------------- splitting a line into Latin and Arabic runs, in the order they are drawn left to right
const NEUTRAL = (u: number) => u === 0x20 || (u >= 0x30 && u <= 0x39) || u === 0x2e || u === 0x2c || u === 0x3a || (u >= 0x660 && u <= 0x669) || u === 0x60c || u === 0x61b || u === 0x61f;
interface Run { ar: boolean; text: string }
export function splitRuns(text: string): Run[] {
  const cp = [...text].map((c) => c.codePointAt(0)!); const ar = cp.map((u) => isLetter(u) || isMark(u));
  // a stretch of neutral characters between two Arabic letters belongs to the Arabic run; at the edges it stays with the Latin text
  const mark = ar.slice(); let i = 0;
  while (i < cp.length) { if (!ar[i] && NEUTRAL(cp[i]!)) { let j = i; while (j < cp.length && !ar[j] && NEUTRAL(cp[j]!)) j++; if (i > 0 && j < cp.length && ar[i - 1] && ar[j]) for (let k = i; k < j; k++) mark[k] = true; i = j; } else i++; }
  const runs: Run[] = []; for (let k = 0; k < cp.length; k++) { const a = mark[k]!; const ch = String.fromCodePoint(cp[k]!); const last = runs[runs.length - 1]; if (last && last.ar === a) last.text += ch; else runs.push({ ar: a, text: ch }); }
  return runs;
}
/** glyphs of an Arabic run in drawing order (left to right): words are shaped, then the whole run is reversed; numbers inside keep their own order */
export function arabicGlyphs(face: Face, text: string): number[] {
  const cp = [...text].map((c) => c.codePointAt(0)!); const tokens: { kind: 'w' | 'd' | 'n'; g: number[] }[] = [];
  for (let i = 0; i < cp.length;) {
    const u = cp[i]!;
    if (isLetter(u) || isMark(u)) { let j = i; while (j < cp.length && (isLetter(cp[j]!) || isMark(cp[j]!))) j++; tokens.push({ kind: 'w', g: shapeWord(face, cp.slice(i, j)) }); i = j; }
    else if ((u >= 0x30 && u <= 0x39) || (u >= 0x660 && u <= 0x669)) { let j = i; while (j < cp.length && ((cp[j]! >= 0x30 && cp[j]! <= 0x39) || (cp[j]! >= 0x660 && cp[j]! <= 0x669))) j++; tokens.push({ kind: 'd', g: cp.slice(i, j).map((c) => face.glyph(c)) }); i = j; }
    else { tokens.push({ kind: 'n', g: [face.glyph(u)] }); i++; }
  }
  return tokens.reverse().flatMap((t) => (t.kind === 'w' ? t.g.slice().reverse() : t.g));
}

// ---------------------------------------------------------------- Helvetica widths (thousandths of an em) for the printable ASCII range, to place the runs next to each other
const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const latin = (s: string) => s.replace(/[^\x20-\x7e]/g, '?');
const latinWidth = (s: string, bold: boolean, size: number) => [...latin(s)].reduce((w, ch) => w + (bold ? HB : HW)[ch.charCodeAt(0) - 32]!, 0) * size / 1000;

// ---------------------------------------------------------------- fonts on disk
const here = dirname(fileURLToPath(import.meta.url));
export interface Fonts { regular: Face; bold: Face }
let cached: Fonts | null | undefined;
/** the embedded Arabic fonts, or null when the files are not there (callers then fall back to the English-only writer) */
export function loadFonts(): Fonts | null {
  if (cached !== undefined) return cached;
  for (const dir of [join(here, '../assets/fonts'), join(process.cwd(), 'server/assets/fonts'), join(process.cwd(), 'apps/business-suite/server/assets/fonts')]) {
    try { cached = { regular: parseFace(readFileSync(join(dir, 'NotoNaskhArabic-Regular.ttf'))), bold: parseFace(readFileSync(join(dir, 'NotoNaskhArabic-Bold.ttf'))) }; return cached; } catch { /* try the next place */ }
  }
  return (cached = null);
}

// ---------------------------------------------------------------- the writer
export function makeBilingualPdf(title: string, lines: PdfLine[], fonts: Fonts): Buffer {
  const W = 595, H = 842, M = 50; const used = { regular: new Map<number, number>(), bold: new Map<number, number>() }; let usesReg = false, usesBold = false;
  const hex = (g: number[]) => `<${g.map((x) => x.toString(16).padStart(4, '0')).join('')}>`;
  const draw = (text: string, bold: boolean, size: number, x: number, y: number, align: 'left' | 'right'): string => {
    const runs = splitRuns(text).map((r) => {
      if (!r.ar) return { ...r, w: latinWidth(r.text, bold, size), op: (px: number) => `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${px.toFixed(2)} ${y} Td (${latin(r.text).replace(/([\\()])/g, '\\$1')}) Tj ET` };
      const face = bold ? fonts.bold : fonts.regular; const g = arabicGlyphs(face, r.text); const u = bold ? used.bold : used.regular; for (const id of g) u.set(id, face.advance(id)); if (bold) usesBold = true; else usesReg = true;
      return { ...r, w: g.reduce((s, id) => s + face.advance(id), 0) * size / face.upem, op: (px: number) => `BT /${bold ? 'F4' : 'F3'} ${size} Tf ${px.toFixed(2)} ${y} Td ${hex(g)} Tj ET` };
    });
    const total = runs.reduce((s, r) => s + r.w, 0); let px = align === 'right' ? W - M - total : x; const out: string[] = [];
    for (const r of runs) { out.push(r.op(px)); px += r.w; }
    return out.join('\n');
  };
  const pages: string[] = []; let y = H - M, buf: string[] = []; const flush = () => { pages.push(buf.join('\n')); buf = []; y = H - M; };
  for (const l of lines) {
    const size = l.size ?? 10, lead = size + 5; if (y - lead < M) flush();
    const hasLatinLetters = /[A-Za-z]/.test(l.text); const rtlOnly = !hasLatinLetters && splitRuns(l.text).some((r) => r.ar);   // an all-Arabic line starts at the right margin
    if (l.text) buf.push(draw(l.text.slice(0, 110), !!l.bold, size, M, y - size, rtlOnly ? 'right' : 'left'));
    if (l.right) buf.push(draw(l.right.slice(0, 40), !!l.bold, size, M, y - size, 'right'));
    y -= lead;
  }
  flush();
  // objects: catalog, pages, Helvetica, Helvetica-Bold, then (when used) the Arabic fonts, info, pages
  const objs: (string | Buffer)[] = []; const add = (s: string | Buffer) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>'); add(''); add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const fontRes = ['/F1 3 0 R', '/F2 4 0 R'];
  const embed = (name: string, face: Face, u: Map<number, number>, key: string) => {
    const file = deflateSync(face.data); const fid = add(Buffer.concat([Buffer.from(`<< /Length ${file.length} /Length1 ${face.data.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), file, Buffer.from('\nendstream', 'latin1')]));
    const k = (v: number) => Math.round((v * 1000) / face.upem);
    const fd = add(`<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${face.bbox.map(k).join(' ')}] /ItalicAngle 0 /Ascent ${k(face.ascent)} /Descent ${k(face.descent)} /CapHeight ${k(face.ascent)} /StemV 80 /FontFile2 ${fid} 0 R >>`);
    const widths = [...u.entries()].sort((a, b) => a[0] - b[0]).map(([g, a]) => `${g} [${k(a)}]`).join(' ');
    const cid = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${fd} 0 R /DW 0 /W [${widths}] /CIDToGIDMap /Identity >>`);
    const t0 = add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] >>`); fontRes.push(`/${key} ${t0} 0 R`);
  };
  if (usesReg) embed('NotoNaskhArabic', fonts.regular, used.regular, 'F3'); if (usesBold) embed('NotoNaskhArabic-Bold', fonts.bold, used.bold, 'F4');
  const kids: number[] = [];
  for (const c of pages) { const cid = add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`); kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << ${fontRes.join(' ')} >> >> /Contents ${cid} 0 R >>`)); }
  objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k2) => `${k2} 0 R`).join(' ')}] >>`;
  const info = add(`<< /Title (${latin(title).replace(/([\\()])/g, '\\$1').slice(0, 100)}) /Producer (business-suite) >>`);
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; const off: number[] = []; let len = parts[0]!.length;
  objs.forEach((o, i) => { off.push(len); const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), typeof o === 'string' ? Buffer.from(o, 'latin1') : o, Buffer.from('\nendobj\n', 'latin1')]); parts.push(b); len += b.length; });
  parts.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${len}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}
