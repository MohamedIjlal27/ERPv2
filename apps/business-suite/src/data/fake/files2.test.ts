import { beforeEach, describe, expect, it } from 'vitest';
import { fakeHr, resetHr } from './hr';
import { fakeApi, resetDb } from './index';
import { fakeShop, resetShop } from './shop';

const NOW = new Date('2026-12-05T08:00:00Z');
const as = async (u: string) => { await fakeApi.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const pdf = { name: 'a.pdf', type: 'application/pdf', data: new TextEncoder().encode('%PDF-1.4 x').buffer as ArrayBuffer };
const files = () => fakeApi.files!;
beforeEach(() => { const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; resetDb(NOW); resetHr(NOW); resetShop(NOW); });

describe('files on HR documents, receipts and products (demo)', () => {
  it('receipts: the claimant adds, a colleague sees nothing, the manager reads only', async () => {
    await as('u-maya'); const id = await fakeHr.saveClaim(null, 'Taxi', [{ category_id: null, spent_on: '2026-12-01', description: 'Taxi', amount_fils: 5000, vat_fils: 0, receipt_ref: '' }] as never);
    await files().add('hr_expense', id, pdf); expect((await files().list('hr_expense', id)).length).toBe(1);
    await as('u-omar'); expect(await files().list('hr_expense', id)).toEqual([]); expect(await code(files().add('hr_expense', id, pdf))).toBe('NOT_FOUND');
    await as('u-karim'); expect((await files().list('hr_expense', id)).length).toBe(1); expect(await code(files().add('hr_expense', id, pdf))).toBe('FORBIDDEN');
  });
  it('restricted HR document: HR and the person see its files, others none', async () => {
    await as('u-dana'); await files().add('hr_document', 'dc-1', pdf); expect((await files().list('hr_document', 'dc-1')).length).toBe(1);
    await as('u-maya'); expect((await files().list('hr_document', 'dc-1')).length).toBe(1); expect(await code(files().add('hr_document', 'dc-1', pdf))).toBe('FORBIDDEN');
    await as('u-omar'); expect(await files().list('hr_document', 'dc-1')).toEqual([]);
  });
  it('product files need the catalogue right', async () => {
    await as('u-sami'); await files().add('shop_product', 'sp-hb', pdf); expect((await files().list('shop_product', 'sp-hb')).length).toBe(1);
    await as('u-omar'); expect(await files().list('shop_product', 'sp-hb')).toEqual([]); void fakeShop;
  });
  it('the first image of a product becomes its public photo; a PDF does not', async () => {
    await as('u-sami'); const png = { name: 'p.png', type: 'image/png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).buffer as ArrayBuffer };
    await files().add('shop_product', 'sp-hb', pdf); expect((await fakeShop.catalog('gulf-trading')).products.find((p) => p.id === 'sp-hb')!.image_url).not.toMatch(/^data:/);
    await files().add('shop_product', 'sp-hb', png); expect((await fakeShop.catalog('gulf-trading')).products.find((p) => p.id === 'sp-hb')!.image_url).toMatch(/^data:image\/png;base64,/);
  });
});
