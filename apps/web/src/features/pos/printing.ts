import { drawerKickBytes, kitchenBytes, previewEscPos, receiptBytes, type ReceiptDoc } from '@app/core';
import type { KdsTicket, PrinterConfig } from '@app/api';

/**
 * Sends ESC/POS bytes from this register to a printer. Runs on the device, because printers sit on the
 * restaurant's own network or USB port.
 *  - virtual: on-screen printer (demo, tests)
 *  - browser: the system print dialog (any printer the device has, no drawer kick)
 *  - usb / serial: Chrome's WebUSB / Web Serial (user picks the device once; NOT tested on real hardware)
 *  - epos: Epson ePOS-Print over HTTP on the local network (printer must allow it; NOT tested on hardware)
 */
export interface PrintJob { at: string; printer: string; role: PrinterConfig['role']; text: string; cut: boolean; drawerKicked: boolean; ok: boolean; error?: string }

const LOG_KEY = 'pos-print-log:v1';
const listeners = new Set<() => void>();
export function onPrintLog(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function printLog(): PrintJob[] {
  try { return JSON.parse(window.localStorage.getItem(LOG_KEY) ?? '[]') as PrintJob[]; } catch { return []; }
}
function logJob(j: PrintJob) {
  try { window.localStorage.setItem(LOG_KEY, JSON.stringify([j, ...printLog()].slice(0, 30))); } catch { /* memory only */ }
  listeners.forEach((l) => l());
}

type UsbDevice = { open(): Promise<void>; selectConfiguration(n: number): Promise<void>; claimInterface(n: number): Promise<void>; configuration: { interfaces: { alternate: { endpoints: { direction: string; endpointNumber: number }[] } }[] } | null; transferOut(ep: number, data: Uint8Array): Promise<unknown>; opened: boolean };
type SerialPortLike = { open(o: { baudRate: number }): Promise<void>; writable: WritableStream<Uint8Array> | null };
const usbDevices = new Map<string, UsbDevice>();
const serialPorts = new Map<string, SerialPortLike>();

async function sendUsb(p: PrinterConfig, bytes: Uint8Array) {
  const usb = (navigator as unknown as { usb?: { requestDevice(o: { filters: unknown[] }): Promise<UsbDevice> } }).usb;
  if (!usb) throw new Error('This browser has no WebUSB. Use Chrome or Edge on a computer or Android tablet.');
  let dev = usbDevices.get(p.id);
  if (!dev) { dev = await usb.requestDevice({ filters: [] }); usbDevices.set(p.id, dev); }
  if (!dev.opened) { await dev.open(); await dev.selectConfiguration(1); await dev.claimInterface(0); }
  const ep = dev.configuration?.interfaces.flatMap((i) => i.alternate.endpoints).find((e) => e.direction === 'out');
  if (!ep) throw new Error('No output endpoint on this USB device.');
  await dev.transferOut(ep.endpointNumber, bytes);
}

async function sendSerial(p: PrinterConfig, bytes: Uint8Array) {
  const serial = (navigator as unknown as { serial?: { requestPort(): Promise<SerialPortLike> } }).serial;
  if (!serial) throw new Error('This browser has no Web Serial. Use Chrome or Edge on a computer.');
  let port = serialPorts.get(p.id);
  if (!port) { port = await serial.requestPort(); await port.open({ baudRate: 9600 }); serialPorts.set(p.id, port); }
  const w = port.writable!.getWriter();
  try { await w.write(bytes); } finally { w.releaseLock(); }
}

async function sendEpos(p: PrinterConfig, bytes: Uint8Array) {
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  const body = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>`
    + `<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print"><command>${hex}</command></epos-print></s:Body></s:Envelope>`;
  const scheme = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'https' : 'http';
  const res = await fetch(`${scheme}://${p.address}/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000`, {
    method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8' }, body,
  });
  const xml = await res.text();
  if (!res.ok || !/success="true"/.test(xml)) throw new Error(`Printer answered ${res.status}`);
}

function sendBrowser(text: string) {
  const f = document.createElement('iframe');
  f.style.position = 'fixed'; f.style.width = '0'; f.style.height = '0'; f.style.border = '0';
  document.body.appendChild(f);
  const doc = f.contentDocument!;
  doc.open();
  doc.write(`<pre style="font:12px/1.3 ui-monospace,Menlo,monospace;margin:0">${text.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</pre>`);
  doc.close();
  f.contentWindow!.focus();
  f.contentWindow!.print();
  setTimeout(() => f.remove(), 1000);
}

export async function sendToPrinter(p: PrinterConfig, bytes: Uint8Array): Promise<PrintJob> {
  const pv = previewEscPos(bytes);
  const job: PrintJob = { at: new Date().toISOString(), printer: p.name, role: p.role, text: pv.text, cut: pv.cut, drawerKicked: pv.drawerKicked, ok: true };
  try {
    if (p.connection === 'usb') await sendUsb(p, bytes);
    else if (p.connection === 'serial') await sendSerial(p, bytes);
    else if (p.connection === 'epos') await sendEpos(p, bytes);
    else if (p.connection === 'browser') sendBrowser(pv.text);
    // virtual: the log is the printer
  } catch (e) {
    job.ok = false;
    job.error = e instanceof Error ? e.message : String(e);
  }
  logJob(job);
  return job;
}

const pick = (printers: PrinterConfig[], role: PrinterConfig['role']) => printers.find((p) => p.role === role) ?? (role === 'bar' ? printers.find((p) => p.role === 'kitchen') : undefined);

/** Kitchen/bar tickets after Send or Fire course (station printer, falls back to the kitchen printer). */
export async function printKitchen(printers: PrinterConfig[], tickets: KdsTicket[]) {
  const jobs: PrintJob[] = [];
  for (const k of tickets) {
    const p = pick(printers, k.station === 'bar' ? 'bar' : 'kitchen');
    if (!p || !p.autoPrint) continue;
    jobs.push(await sendToPrinter(p, kitchenBytes({ station: k.station, label: k.label, course: k.course, server: k.server, at: k.createdAt, items: k.items }, { width: p.width })));
  }
  return jobs;
}

/** Customer receipt; opens the drawer for cash if this printer has one. */
export async function printReceipt(printers: PrinterConfig[], doc: ReceiptDoc, opts: { cash?: boolean; manual?: boolean } = {}) {
  const p = pick(printers, 'receipt');
  if (!p || (!p.autoPrint && !opts.manual)) return null;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return sendToPrinter(p, receiptBytes({ ...doc, qrUrl: doc.qrUrl ? `${origin}${doc.qrUrl}` : undefined }, { width: p.width, kickDrawer: !!opts.cash && p.drawer }));
}

/** No-sale: drawer only. */
export async function kickDrawer(printers: PrinterConfig[]) {
  const p = printers.find((x) => x.role === 'receipt' && x.drawer);
  return p ? sendToPrinter(p, drawerKickBytes()) : null;
}
