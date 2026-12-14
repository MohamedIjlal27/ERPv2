/** A small PDF writer for documents made of text lines (quotes, invoices): A4, Helvetica, several pages. No images, no Arabic glyphs: base PDF fonts have only Latin letters, so other characters print as "?" (the printable page in the app carries the Arabic version). */
const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');
export interface PdfLine { text: string; bold?: boolean; size?: number; right?: string }
export function makePdf(title: string, lines: PdfLine[]): Uint8Array {
  const W = 595, H = 842, M = 50, pages: string[] = []; let y = H - M, buf: string[] = [];
  const flush = () => { pages.push(buf.join('\n')); buf = []; y = H - M; };
  for (const l of lines) {
    const size = l.size ?? 10; const lead = size + 5; if (y - lead < M) flush();
    buf.push(`BT /${l.bold ? 'F2' : 'F1'} ${size} Tf ${M} ${y - size} Td (${esc(l.text).slice(0, 110)}) Tj ET`);
    if (l.right) buf.push(`BT /${l.bold ? 'F2' : 'F1'} ${size} Tf ${W - M - 6 * size * 0.55 * Math.min(l.right.length, 24)} ${y - size} Td (${esc(l.right).slice(0, 24)}) Tj ET`);
    y -= lead;
  }
  flush();
  const objs: string[] = []; const add = (s: string) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>'); add(''); add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const kids: number[] = [];
  for (const c of pages) { const cid = add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`); kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`)); }
  objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`;
  const info = add(`<< /Title (${esc(title).slice(0, 100)}) /Producer (business-suite) >>`);
  let out = '%PDF-1.4\n'; const off: number[] = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Uint8Array.from(out, (ch) => ch.charCodeAt(0) & 0xff);   // every character is ASCII after esc(), so one byte each
}
