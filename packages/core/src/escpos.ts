/**
 * ESC/POS encoder (Epson-compatible receipt and kitchen printers). Pure: builds bytes, sends nothing.
 * Text is printed in code page 437 (ASCII-safe). Arabic needs a raster image or a printer with an
 * Arabic code page; that is noted in replica/pos.md, not faked here.
 */
import { formatMoney } from './money';
import type { Minor } from './money';

const ESC = 0x1b;
const GS = 0x1d;

export class EscPos {
  private out: number[] = [];
  constructor(readonly width = 42) { this.raw(ESC, 0x40); } // ESC @ initialise

  raw(...bytes: number[]) { this.out.push(...bytes); return this; }
  text(s: string) { for (const ch of ascii(s)) this.out.push(ch.charCodeAt(0)); return this; }
  line(s = '') { return this.text(s).raw(0x0a); }
  align(a: 'left' | 'center' | 'right') { return this.raw(ESC, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2); }
  bold(on: boolean) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  /** 1 = normal, 2 = double width and height */
  size(n: 1 | 2) { return this.raw(GS, 0x21, n === 2 ? 0x11 : 0x00); }
  rule(ch = '-') { return this.line(ch.repeat(this.width)); }
  /** left text and right text on one line, truncating the left side if needed */
  cols(left: string, right: string) {
    const r = ascii(right);
    const room = Math.max(1, this.width - r.length - 1);
    const l = ascii(left);
    return this.line(`${(l.length > room ? l.slice(0, room - 1) + '~' : l).padEnd(room)} ${r}`);
  }
  feed(n = 1) { return this.raw(ESC, 0x64, n); }
  /** partial cut after feeding past the cutter */
  cut() { return this.raw(GS, 0x56, 0x42, 0x00); }
  /** cash drawer pulse on pin 2: ESC p 0 t1 t2 */
  kickDrawer() { return this.raw(ESC, 0x70, 0x00, 0x19, 0xfa); }
  /** QR code (model 2, size 6, error level M) */
  qr(data: string) {
    const d = [...ascii(data)].map((c) => c.charCodeAt(0));
    const len = d.length + 3;
    return this
      .raw(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00) // model 2
      .raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06) // module size
      .raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31) // error correction M
      .raw(GS, 0x28, 0x6b, len & 0xff, len >> 8, 0x31, 0x50, 0x30, ...d) // store
      .raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30); // print
  }
  bytes(): Uint8Array { return Uint8Array.from(this.out); }
}

/** Replace what code page 437 can't print (curly quotes, isolates, non-Latin) with safe ASCII. */
export function ascii(s: string): string {
  return s
    .replace(/[⁨⁩‎‏]/g, '')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/ /g, ' ').replace(/×/g, 'x').replace(/·/g, '-')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '?');
}

const m = (minor: Minor, currency: string) => formatMoney(minor, { currency, isolate: false });

export interface ReceiptDoc {
  venueName: string;
  legalName: string;
  trn: string;
  receiptNo: string;
  at: string;
  label: string;
  currency: string;
  lines: { qty: number; name: string; amountMinor: Minor; notes?: string[] }[];
  subtotalMinor: Minor;
  discountMinor: Minor;
  chargesMinor: Minor;
  vatMinor: Minor;
  vatRateBp: number;
  totalMinor: Minor;
  paid: { method: string; amountMinor: Minor; tipMinor: Minor }[];
  changeMinor?: Minor;
  footer?: string;
  qrUrl?: string;
}

/** Customer receipt with TRN, receipt number and the VAT line (tax invoice fields). */
export function receiptBytes(r: ReceiptDoc, opts: { width?: number; kickDrawer?: boolean } = {}): Uint8Array {
  const p = new EscPos(opts.width ?? 42);
  p.align('center').bold(true).size(2).line(r.venueName).size(1).bold(false)
    .line(r.legalName).line(`TRN ${r.trn}`).line('TAX INVOICE').align('left').rule()
    .cols(`Receipt ${r.receiptNo}`, r.label).line(new Date(r.at).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' })).rule();
  for (const l of r.lines) {
    p.cols(`${l.qty} x ${l.name}`, m(l.amountMinor, r.currency));
    for (const n of l.notes ?? []) p.line(`   ${n}`);
  }
  p.rule().cols('Items', m(r.subtotalMinor, r.currency));
  if (r.discountMinor) p.cols('Discount', `-${m(r.discountMinor, r.currency)}`);
  if (r.chargesMinor) p.cols('Service charge', m(r.chargesMinor, r.currency));
  p.cols(`VAT ${r.vatRateBp / 100}% (included)`, m(r.vatMinor, r.currency))
    .bold(true).cols('TOTAL', m(r.totalMinor, r.currency)).bold(false).rule();
  for (const x of r.paid) {
    p.cols(`Paid - ${x.method}`, m(x.amountMinor, r.currency));
    if (x.tipMinor) p.cols('  of which tip', m(x.tipMinor, r.currency));
  }
  if (r.changeMinor) p.cols('Change', m(r.changeMinor, r.currency));
  p.feed(1).align('center');
  if (r.qrUrl) p.qr(r.qrUrl).feed(1);
  p.line(r.footer ?? 'Nothing added for paying by phone.').feed(3).cut();
  if (opts.kickDrawer) p.kickDrawer();
  return p.bytes();
}

export interface KitchenDoc {
  station: string;
  label: string;
  course: number;
  server: string;
  at: string;
  items: { qty: number; name: string; modifiers: string[]; note: string | null; seat: number | null }[];
}

/** Kitchen/bar ticket: big, high-contrast, no prices. */
export function kitchenBytes(k: KitchenDoc, opts: { width?: number } = {}): Uint8Array {
  const p = new EscPos(opts.width ?? 42);
  p.align('center').bold(true).size(2).line(k.label).size(1).line(`${k.station.toUpperCase()} - COURSE ${k.course}`).bold(false)
    .line(`${k.server} - ${new Date(k.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' })}`)
    .align('left').rule('=');
  for (const it of k.items) {
    p.size(2).bold(true).line(`${it.qty} ${it.name}`).size(1).bold(false);
    for (const mod of it.modifiers) p.line(`  + ${mod}`);
    if (it.seat) p.line(`  seat ${it.seat}`);
    if (it.note) p.bold(true).line(`  !! ${it.note}`).bold(false);
  }
  return p.rule('=').feed(4).cut().bytes();
}

/** Drawer only (no-sale). */
export function drawerKickBytes(): Uint8Array { return new EscPos().kickDrawer().bytes(); }

/**
 * Turns ESC/POS bytes back into readable text: used by the virtual printer in the demo and in tests,
 * and handy for debugging a real printer's output.
 */
export function previewEscPos(bytes: Uint8Array): { text: string; cut: boolean; drawerKicked: boolean; qr: string[] } {
  let text = '';
  let cut = false;
  let drawerKicked = false;
  const qr: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b === ESC) {
      const c = bytes[i + 1];
      if (c === 0x40) i += 1;
      else if (c === 0x61 || c === 0x45 || c === 0x64) i += 2;
      else if (c === 0x70) { drawerKicked = true; i += 4; }
      else i += 1;
    } else if (b === GS) {
      const c = bytes[i + 1];
      if (c === 0x21) i += 2;
      else if (c === 0x56) { cut = true; i += 3; }
      else if (c === 0x28 && bytes[i + 2] === 0x6b) {
        const len = bytes[i + 3]! + (bytes[i + 4]! << 8);
        if (bytes[i + 6] === 0x50) qr.push(String.fromCharCode(...bytes.slice(i + 8, i + 5 + len)));
        i += 4 + len;
      } else i += 1;
    } else if (b === 0x0a) text += '\n';
    else text += String.fromCharCode(b);
  }
  return { text, cut, drawerKicked, qr };
}
