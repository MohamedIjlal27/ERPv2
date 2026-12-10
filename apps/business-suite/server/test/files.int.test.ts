import { existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeHttpKit, type HttpKit } from '../../src/data/server/testkit';

const port = Number(process.env.SUITE_PGPORT ?? 0);
const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\n').buffer as ArrayBuffer;
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
describe.skipIf(!port || process.env.SUITE_KIT !== 'http')('file attachments through the Node server', () => {
  let k: HttpKit; let leadId = ''; let dir = '';
  beforeAll(async () => { dir = mkdtempSync(join(tmpdir(), 'suite-files-')); k = makeHttpKit(port, { FILES_DIR: dir }); await k.as('maya@demo.ae'); leadId = await k.api.create('lead', { last_name: 'Filey', company_name: 'Files LLC' }); });
  afterAll(async () => { await k.close(); });

  it('adds, lists, downloads the same bytes, and removes (file and row)', async () => {
    const f = k.api.files!; const id = await f.add('lead', leadId, { name: 'quote.pdf', type: 'application/pdf', data: PDF });
    expect((await f.list('lead', leadId)).map((x) => x.name)).toEqual(['quote.pdf']); const got = await f.download(id); expect(got.name).toBe('quote.pdf'); expect(Buffer.from(await got.blob.arrayBuffer()).equals(Buffer.from(PDF))).toBe(true);
    expect(walk(dir).length).toBe(1); await f.remove(id); expect(await f.list('lead', leadId)).toEqual([]); expect(walk(dir).length).toBe(0);
  });
  it('refuses programs, mislabelled files, SVG, empty and oversize files, and leaves nothing behind', async () => {
    const f = k.api.files!; const before = walk(dir).length;
    expect(await k.code(f.add('lead', leadId, { name: 'run.exe', type: 'application/pdf', data: new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]).buffer }))).toBe('FILE_TYPE_NOT_ALLOWED');
    expect(await k.code(f.add('lead', leadId, { name: 'p.png', type: 'image/png', data: PDF }))).toBe('FILE_TYPE_MISMATCH'); expect(await k.code(f.add('lead', leadId, { name: 'x.svg', type: 'image/svg+xml', data: new TextEncoder().encode('<svg/>').buffer as ArrayBuffer }))).toBe('FILE_TYPE_NOT_ALLOWED');
    expect(await k.code(f.add('lead', leadId, { name: 'e.pdf', type: 'application/pdf', data: new ArrayBuffer(0) }))).toBe('INVALID_INPUT'); const big = new Uint8Array(10 * 1024 * 1024 + 10); big.set(new TextEncoder().encode('%PDF-1.4'));
    expect(await k.code(f.add('lead', leadId, { name: 'big.pdf', type: 'application/pdf', data: big.buffer }))).toBe('TOO_LARGE'); expect(walk(dir).length).toBe(before);
  });
  it('follows the record: colleagues without access, read-only people and other companies cannot see, add, download or remove', async () => {
    const f = k.api.files!; const id = await f.add('lead', leadId, { name: 'private.pdf', type: 'application/pdf', data: PDF });
    await k.as('omar@demo.ae'); expect(await f.list('lead', leadId)).toEqual([]); expect(await k.code(f.download(id))).toBe('NOT_FOUND'); expect(await k.code(f.remove(id))).toBe('NOT_FOUND'); expect(await k.code(f.add('lead', leadId, { name: 'x.pdf', type: 'application/pdf', data: PDF }))).toBe('NOT_FOUND');
    await k.as('bea@other.ae'); expect(await k.code(f.download(id))).toBe('NOT_FOUND'); await k.as('karim@demo.ae'); expect((await f.list('lead', leadId)).length).toBe(1);   // the manager sees the team's records
    k.anon(); const r = await fetch(`${await k.base()}/files/${id}`); expect(r.status).toBe(401); await k.as('maya@demo.ae'); await f.remove(id);
  });
  it('downloads are never served inline or sniffed', async () => {
    const f = k.api.files!; const id = await f.add('lead', leadId, { name: 'a b.pdf', type: 'application/pdf', data: PDF }); const token = (k.ctx as unknown as { sb: { files: unknown } }).sb && '';
    void token; const r = await fetch(`${await k.base()}/files/${id}`, { headers: { authorization: `Bearer ${await k.token()}` } });
    expect(r.status).toBe(200); expect(r.headers.get('content-disposition')).toContain('attachment'); expect(r.headers.get('x-content-type-options')).toBe('nosniff'); expect(r.headers.get('content-security-policy')).toContain('sandbox'); expect(existsSync(dir)).toBe(true); await f.remove(id);
  });
  it('product photos: the first image of an active product is public and nothing else is', async () => {
    await k.as('karim@demo.ae'); const pid = await k.shop.saveProduct(null, { name_en: 'Photo beans', status: 'active', variants: [{ sku: 'PH-1', price_fils: 1000 }] }); const doc = await k.shop.saveProduct(null, { name_en: 'Only a sheet', status: 'active', variants: [{ sku: 'PH-2', price_fils: 1000 }] });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89]).buffer as ArrayBuffer;
    await k.api.files!.add('shop_product', pid, { name: 'photo.png', type: 'image/png', data: png }); await k.api.files!.add('shop_product', doc, { name: 'sheet.pdf', type: 'application/pdf', data: PDF });
    k.anon(); const slug = (await k.shop.catalog('gulf-trading')).products.find((p) => p.id === pid)!.image_url; expect(slug).toBe(`/shop-image/gulf-trading/${pid}`);
    const ok = await fetch(`${await k.base()}${slug}`); expect(ok.status).toBe(200); expect(ok.headers.get('content-type')).toBe('image/png'); expect(ok.headers.get('content-security-policy')).toContain('sandbox'); expect(ok.headers.get('x-content-type-options')).toBe('nosniff'); expect(Buffer.from(await ok.arrayBuffer()).equals(Buffer.from(png))).toBe(true);
    expect((await fetch(`${await k.base()}/shop-image/gulf-trading/${doc}`)).status).toBe(404); expect((await fetch(`${await k.base()}/shop-image/nope/${pid}`)).status).toBe(404); expect((await fetch(`${await k.base()}/shop-image/gulf-trading/not-a-uuid`)).status).toBe(404);
    await k.as('karim@demo.ae'); await k.shop.saveProduct(pid, { name_en: 'Photo beans', status: 'draft' }); await k.shop.saveProduct(doc, { name_en: 'Only a sheet', status: 'draft' });   // leave the shared catalogue as it was
  });
});
