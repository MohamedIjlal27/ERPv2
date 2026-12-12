import { Platform } from 'react-native';
import { pageToSvg, type Scene } from '@/core/studio';
import { quantize } from '@/core/studioChecks';
import { qrMatrix } from './qr';

const svgOf = (s: Scene, i: number, w: number, h: number, noBg = false) => pageToSvg(s.pages[i]!, w, h, qrMatrix, noBg);
export interface ExportOpts { scale?: number; transparent?: boolean }
const dataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
function save(blob: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
const safe = (n: string) => (n.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'design');
function printPdf(svgs: string[], w: number, h: number, name: string) {
  const win = window.open('', '_blank'); if (!win) throw new Error('popup_blocked');
  win.document.write(`<!doctype html><title>${safe(name)}</title><style>@page{size:${w}px ${h}px;margin:0}html,body{margin:0}img{display:block;width:${w}px;height:${h}px;page-break-after:always}</style>${svgs.map((x) => `<img src="${dataUrl(x)}">`).join('')}`); win.document.close(); win.onload = () => win.print(); setTimeout(() => win.print(), 600);
}
/** One file per person (PNG) or one printable PDF with a page per person. */
export async function exportMerged(kind: 'png' | 'pdf', items: { scene: Scene; name: string }[], page: number, w: number, h: number, o: ExportOpts = {}): Promise<void> {
  if (!canExport()) throw new Error('web_only'); if (kind === 'pdf') { printPdf(items.map((x) => svgOf(x.scene, page, w, h)), w, h, items[0]?.name ?? 'design'); return; }
  for (const it of items) { await exportDesign('png', it.scene, page, w, h, it.name, o); await new Promise((r) => setTimeout(r, 250)); }
}
export const canExport = () => Platform.OS === 'web';

/** Downloads one page (or, for a PDF, every page) of a design. Web only. */
export async function exportDesign(kind: 'png' | 'jpg' | 'svg' | 'pdf', s: Scene, page: number, w: number, h: number, name: string, o: ExportOpts = {}): Promise<void> {
  if (!canExport()) throw new Error('web_only');
  if (kind === 'svg') { save(new Blob([svgOf(s, page, w, h)], { type: 'image/svg+xml' }), `${safe(name)}.svg`); return; }
  if (kind === 'pdf') { printPdf(s.pages.map((_, i) => svgOf(s, i, w, h)), w, h, name); return; }
  const img = new Image(); await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('render_failed')); img.src = dataUrl(svgOf(s, page, w, h, kind === 'png' && !!o.transparent)); });
  const k = Math.max(1, Math.min(4, o.scale ?? 1)); const cw = Math.min(8000, Math.round(w * k)); const ch = Math.min(8000, Math.round(h * k)); const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d')!; if (kind === 'jpg') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, cw, ch); } g.drawImage(img, 0, 0, cw, ch);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, kind === 'jpg' ? 'image/jpeg' : 'image/png', 0.92)); if (!blob) throw new Error('render_failed'); save(blob, `${safe(name)}-${page + 1}${k > 1 ? `@${k}x` : ''}.${kind}`);
}
/** Up to five main colours of a picture, read in the browser (nothing is uploaded). */
export async function pictureColors(src: string): Promise<string[]> {
  if (Platform.OS !== 'web') return []; const im = new Image(); await new Promise<void>((ok, bad) => { im.onload = () => ok(); im.onerror = () => bad(new Error('render_failed')); im.src = src; });
  const c = document.createElement('canvas'); const k = Math.min(1, 120 / Math.max(im.width, im.height)); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); const g = c.getContext('2d')!; g.drawImage(im, 0, 0, c.width, c.height); return quantize(g.getImageData(0, 0, c.width, c.height).data, 5);
}
/** Reads a picture the person picked, shrinks it to at most 1200 px and returns a data URL small enough to store in the design. */
export function pickImage(): Promise<string | null> {
  return new Promise((ok) => {
    if (Platform.OS !== 'web') return ok(null); const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/jpeg,image/webp';
    i.onchange = () => { const f = i.files?.[0]; if (!f) return ok(null); const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, 1200 / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.85)); }; im.onerror = () => ok(null); im.src = String(r.result); }; r.readAsDataURL(f); };
    i.click();
  });
}
