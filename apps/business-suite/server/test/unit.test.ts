import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { sign, verify } from '../src/jwt.ts';
import { renderTicketMail, renderCampaign, renderExpiryReminder, renderLowStock, renderInvoiceReminder, renderOrderEmail } from '../src/emails.ts';
import { toSql } from '../src/query.ts';

describe('tokens', () => {
  const S = 'a-secret-of-sufficient-length-1234567890';
  it('round-trips and rejects tampering, wrong secret, expiry and the none algorithm', () => {
    const { token } = sign({ sub: 'u1', role: 'authenticated', sid: 's1' }, S, 60, 1_000_000); expect(verify(token, S, 1_000_000)?.sub).toBe('u1');
    expect(verify(token, 'other-secret-other-secret-other-secret', 1_000_000)).toBeNull(); expect(verify(token, S, 1_000_000 + 61_000)).toBeNull();
    const [h, b, g] = token.split('.'); const forged = Buffer.from(JSON.stringify({ sub: 'admin', role: 'authenticated', sid: 's1', exp: 9_999_999_999 })).toString('base64url'); expect(verify(`${h}.${forged}.${g}`, S, 1_000_000)).toBeNull();
    const none = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url'); expect(verify(`${none}.${b}.`, S, 1_000_000)).toBeNull(); expect(verify('garbage', S)).toBeNull();
  });
});
describe('query builder', () => {
  it('puts every value in a parameter and refuses odd identifiers', () => {
    const params: unknown[] = []; const sql = toSql({ table: 'lead', mode: 'select', filters: [{ op: 'eq', col: 'name', val: "x'; drop table lead; --" }, { op: 'in', col: 'id', val: ['a', 'b'] }], order: { col: 'created_at', asc: false }, limit: 5 }, params);
    expect(sql).not.toContain('drop'); expect(params).toEqual(["x'; drop table lead; --", ['a', 'b']]); expect(sql).toContain('limit 5');
    expect(() => toSql({ table: 'lead; drop table x', mode: 'select' }, [])).toThrow(); expect(() => toSql({ table: 'lead', mode: 'select', cols: 'id, (select 1)' }, [])).toThrow(); expect(() => toSql({ table: 'lead', mode: 'select', order: { col: 'a desc; --', asc: true } }, [])).toThrow();
  });
  it('caps the number of rows and handles an empty list', () => {
    expect(toSql({ table: 'lead', mode: 'select', limit: 999_999 }, [])).toContain('limit 10000'); expect(toSql({ table: 'lead', mode: 'select', filters: [{ op: 'in', col: 'id', val: [] }] }, [])).toContain('false');
  });
});
describe('settings', () => {
  it('needs real secrets in production and refuses the console mailer there', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'x' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'x', JWT_SECRET: 'short' })).toThrow(/32/);
    const ok = { NODE_ENV: 'production', DATABASE_URL: 'x', JWT_SECRET: 'x'.repeat(40), FIELD_MASTER_KEY: 'k', PSP_WEBHOOK_SECRET: 's', CRON_SECRET: 'c', FILES_DIR: '/data/files', SITE_URL: 'https://app.example.com' };
    expect(() => loadConfig({ ...ok, SITE_URL: 'http://x' })).toThrow(/SITE_URL/); expect(() => loadConfig({ ...ok })).toThrow(/MAIL_MODE/); expect(loadConfig({ ...ok, MAIL_MODE: 'webhook', MAIL_WEBHOOK_URL: 'https://relay.example' }).mailMode).toBe('webhook');
    expect(loadConfig({ DATABASE_URL: 'x' }).port).toBe(8787);
  });
  it('on Vercel: /api base path, files in the database, a small pool and body limit, no in-process schedule, no disk folder needed', () => {
    const c = loadConfig({ NODE_ENV: 'production', VERCEL: '1', DATABASE_URL: 'x', JWT_SECRET: 'x'.repeat(40), FIELD_MASTER_KEY: 'k', PSP_WEBHOOK_SECRET: 's', CRON_SECRET: 'c', SITE_URL: 'https://a.example', MAIL_MODE: 'webhook', MAIL_WEBHOOK_URL: 'https://m.example' });
    expect(c).toMatchObject({ basePath: '/api', fileStore: 'db', dbPoolMax: 3, jobs: false, serverless: true, maxFileBytes: 4 * 1024 * 1024, trustProxy: true });
    expect(loadConfig({ DATABASE_URL: 'x' })).toMatchObject({ basePath: '', fileStore: 'disk', jobs: true, serverless: false });
  });
});

import { checkType, sniff } from '../src/files.ts';
describe('file checks', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
  it('recognises real documents by their bytes and refuses programs, pages and SVG whatever they are called', () => {
    expect(sniff(Buffer.from('%PDF-1.7 rest'))).toBe('application/pdf'); expect(sniff(png)).toBe('image/png'); expect(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('image/jpeg');
    expect(sniff(Buffer.from('name,qty\nTea,2\n'))).toBe('text/plain'); expect(sniff(Buffer.from('MZ\u0090\u0000\u0003\u0000\u0000\u0000'))).toBeNull();
    expect(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull(); expect(sniff(Buffer.from('<!DOCTYPE html><script>x</script>'))).toBeNull();
  });
  it('the declared type must match the bytes', () => {
    expect(() => checkType('application/pdf', png)).toThrow(/MISMATCH/); expect(() => checkType('image/svg+xml', Buffer.from('<svg/>'))).toThrow(/NOT_ALLOWED/);
    expect(() => checkType('image/png', png)).not.toThrow(); expect(() => checkType('text/csv', Buffer.from('a,b\n1,2\n'))).not.toThrow();
    const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from('word/document.xml')]); expect(() => checkType('application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip)).not.toThrow(); expect(() => checkType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip)).toThrow(/MISMATCH/);
  });
});

import { MONEY_FIELDS, renderDigest } from '../src/digest.ts';
import { REPORT_FIELDS } from '../../src/core/reports.ts';
describe('report digests', () => {
  it('lists the money columns the same way as the report fields', () => {
    const fromFields = new Set(Object.values(REPORT_FIELDS).flatMap((f) => Object.entries(f).filter(([, t]) => t === 'money').map(([k]) => k))); expect([...MONEY_FIELDS].sort()).toEqual([...fromFields].sort());
  });
  it('summarises groups and rows in plain text, formats money, cuts long lists and never includes line breaks from data', () => {
    const g = renderDigest('Pipeline', { object: 'opportunity', columns: [], group_by: 'stage_id', aggregate: { fn: 'sum', field: 'amount' } }, { groups: Array.from({ length: 22 }, (_, i) => ({ key: `s${i}`, count: i + 1, value: 123_456 })) }, { s0: 'Qualify' }, 'https://app.example.com');
    expect(g.subject).toBe('Your report: Pipeline'); expect(g.body).toContain('Qualify: 1 record(s), AED 1,234.56'); expect(g.body).toContain('… and 2 more group(s)'); expect(g.body).toContain('https://app.example.com/crm/reports'); expect(g.body).toContain('Unsubscribe');
    const r = renderDigest('Leads', { object: 'lead', columns: ['last_name', 'annual_revenue'] }, { rows: [{ last_name: 'Ali\nInjected: x', annual_revenue: 500_000 }, ...Array.from({ length: 20 }, () => ({ last_name: 'N', annual_revenue: null }))] }, {}, '');
    expect(r.body).toContain('Ali Injected: x | AED 5,000.00'); expect(r.body).toContain('… and 6 more row(s)'); expect(renderDigest('E', { object: 'lead', columns: ['x'] }, { rows: [] }, {}, '').body).toContain('No records match');
  });
});

describe('expiry reminder email', () => {
  it('names the person, document and date in both languages, and never a number', () => {
    const m = renderExpiryReminder({ name: 'Maya Joseph', document: 'visa', expires_on: '2027-01-20', days_left: 19, emirates_id: '784-1999-1234567-1' }, 'https://suite.example');
    expect(m.body).toContain('Maya Joseph'); expect(m.body).toContain('2027-01-20'); expect(m.body).toContain('19'); expect(m.body).toContain('تنتهي'); expect(m.body).not.toContain('784'); expect(m.body).toContain('https://suite.example/hr/expiry');
    expect(renderExpiryReminder({ name: 'A', document: 'passport', expires_on: '2026-01-01', days_left: -3 }).body).toContain('expired');
  });
});

describe('low stock email', () => {
  it('lists sku, name and quantity, and caps the list', () => {
    const m = renderLowStock({ items: [{ sku: 'GEAR-1', name: 'Gear', left: 2 }] }, 'https://s.example'); expect(m.body).toContain('GEAR-1'); expect(m.body).toContain('Gear: 2'); expect(m.subject).toContain('1 item'); expect(m.body).toContain('/shop/inventory');
    expect(renderLowStock({ items: Array.from({ length: 80 }, (_, i) => ({ sku: `S${i}`, name: 'x', left: 0 })) }).body.split('\n- ').length - 1).toBe(50);
  });
});

describe('cash on delivery email', () => {
  it('says the order is confirmed and what to pay in cash, with no payment wording', () => {
    const m = renderOrderEmail('order_confirmed', { store: 'Gulf Coffee', customer: 'Rana', number: 'SO-2027-000001', total_fils: 12600, refunded_fils: 0, lines: [{ qty: 1, name: 'Beans' }], carrier: '', tracking: '', note: '' } as never)!;
    expect(m.subject).toContain('SO-2027-000001'); expect(m.body).toContain('in cash'); expect(m.body).not.toContain('received your payment');
  });
});

describe('campaign email', () => {
  it('has the marketer\'s text, why it was sent, and a working unsubscribe link', () => {
    const m = renderCampaign({ subject: 'Spring offer', body: '20 percent off.', token: 'a'.repeat(32) }, 'https://suite.example'); expect(m.subject).toBe('Spring offer'); expect(m.body).toContain('20 percent off.'); expect(m.body).toContain('https://suite.example/unsubscribe/' + 'a'.repeat(32)); expect(m.body).toContain('إلغاء الاشتراك');
    expect(renderCampaign({ subject: 's', body: 'b', token: '../../etc' }, 'https://x.example').body).not.toContain('/unsubscribe/'); expect(renderCampaign({ subject: 's', body: 'b', token: 'a'.repeat(32) }).body).toContain('reply with');
  });
});

describe('help portal emails', () => {
  it('carry the number and the private link, and never a link from an unchecked token', () => {
    const t = 'b'.repeat(32); const m = renderTicketMail('ticket_received', { slug: 'help-gulf', number: 7, token: t, subject: 'Printer' }, 'https://s.example'); expect(m.subject).toContain('#7'); expect(m.body).toContain(`https://s.example/help/help-gulf?number=7&token=${t}`);
    const r = renderTicketMail('ticket_reply', { slug: 'help-gulf', number: 7, token: t, subject: 'Printer', body: 'Try the left tray.' }, 'https://s.example'); expect(r.body).toContain('Try the left tray.'); expect(r.subject).toContain('Reply');
    expect(renderTicketMail('ticket_reply', { slug: 'x y', number: 7, token: 'short', subject: 's', body: 'b' }, 'https://s.example').body).not.toContain('/help/');
  });
  it('invoice reminder shows number, due date and balance in both languages', () => {
    const m = renderInvoiceReminder({ number: 'INV-2026-000001', customer: 'Late Co', company: 'Gulf', due: '2026-12-01', balance_fils: 105000 }); expect(m.subject).toContain('INV-2026-000001'); expect(m.body).toContain('AED 1050.00'); expect(m.body).toContain('2026-12-01'); expect(m.body).toContain('الفاتورة');
  });
});

import { renderProduct, renderShop, renderSitemap } from '../src/storefront.ts';
describe('server-rendered storefront', () => {
  const cat = { store_name: 'Gulf <Trading>', products: [{ id: 'p1', name_en: 'Tea "Gold"', name_ar: 'شاي', description_en: 'Fine tea', image_url: '/shop-image/g/p1', variants: [{ price_fils: 1250 }, { price_fils: 900 }] }, { id: 'p2', name_en: 'No variants', name_ar: 'x', variants: [] }] };
  it('escapes, lists only sellable products, adds canonical and structured data', () => {
    const shop = renderShop(cat, 'g', 'https://x.ae'); expect(shop).toContain('Gulf &lt;Trading&gt;'); expect(shop).toContain('from AED 9.00'); expect(shop).not.toContain('No variants'); expect(shop).toContain('rel="canonical" href="https://x.ae/s/g"');
    const p = renderProduct(cat, 'g', 'p1', 'https://x.ae')!; expect(p).toContain('Tea &quot;Gold&quot;'); expect(p).toContain('"lowPrice":"9.00"'); expect(p).toContain('https://x.ae/shop-image/g/p1'); expect(renderProduct(cat, 'g', 'p2', 'https://x.ae')).toBeNull(); expect(renderProduct(cat, 'g', 'nope', 'https://x.ae')).toBeNull();
    expect(renderSitemap(cat, 'g', 'https://x.ae')).toContain('<loc>https://x.ae/s/g/p/p1</loc>');
  });
});

import { stripQuoted } from '../src/inbound.ts';
describe('stripQuoted', () => {
  it('keeps only the new text of an emailed reply', () => {
    expect(stripQuoted('Still broken.\n\nOn Mon, 3 Dec 2026 at 10:00, Support <help@x.ae> wrote:\n> We replied\n> earlier')).toBe('Still broken.');
    expect(stripQuoted('Thanks\n\n-----Original Message-----\nFrom: a\nSent: b')).toBe('Thanks');
    expect(stripQuoted('Yes\n\nFrom: Support\nSent: Monday\nTo: me')).toBe('Yes');
    expect(stripQuoted('Fine\n> quoted line\n>\n> more')).toBe('Fine');
    expect(stripQuoted('> only a quote')).toBe('> only a quote');
    expect(stripQuoted('Line one\nLine two')).toBe('Line one\nLine two');
  });
});

import { arabicGlyphs, loadFonts, makeBilingualPdf, shapeWord, splitRuns } from '../src/pdf-ar.ts';
describe('Arabic in PDFs', () => {
  const fonts = loadFonts()!;
  it('the font files load', () => { expect(fonts).not.toBeNull(); expect(fonts.regular.glyph(0x628)).toBeGreaterThan(0); expect(fonts.regular.glyph(0xfe8f)).toBeGreaterThan(0); });
  it('letters take joined forms: a lam-alef ligature is one glyph, a dual-joining letter differs by position, a right-joining letter does not connect forward', () => {
    const f = fonts.regular; expect(shapeWord(f, [0x644, 0x627])).toEqual([f.glyph(0xfefb)]);   // لا
    const [a, b, c] = shapeWord(f, [0x628, 0x628, 0x628]); expect(a).toBe(f.glyph(0xfe91)); expect(b).toBe(f.glyph(0xfe92)); expect(c).toBe(f.glyph(0xfe90));   // initial, medial, final
    expect(shapeWord(f, [0x62f, 0x628])).toEqual([f.glyph(0xfea9), f.glyph(0xfe8f)]);   // after a right-joining dal the beh starts fresh (isolated)
    expect(shapeWord(f, [0x628, 0x64e, 0x627])).toHaveLength(2);   // vowel marks are dropped
  });
  it('a line is split into Latin and Arabic runs; numbers between Arabic words stay with them, trailing numbers stay Latin', () => {
    expect(splitRuns('Total / الإجمالي 5')).toEqual([{ ar: false, text: 'Total / ' }, { ar: true, text: 'الإجمالي' }, { ar: false, text: ' 5' }]);
    expect(splitRuns('عرض 12 سعر').map((r) => r.ar)).toEqual([true]);
  });
  it('an Arabic run is drawn right to left but its numbers keep their order', () => {
    const f = fonts.regular; const g = arabicGlyphs(f, 'ب 12'); expect(g.slice(0, 2)).toEqual([f.glyph(0x31), f.glyph(0x32)]); expect(g[g.length - 1]).toBe(f.glyph(0xfe8f));
  });
  it('a bilingual PDF embeds the font only when Arabic is used and is a well-formed file', () => {
    const en = makeBilingualPdf('t', [{ text: 'Only English' }], fonts).toString('latin1'); expect(en).not.toContain('/FontFile2');
    const ar = makeBilingualPdf('t', [{ text: 'Total / الإجمالي', bold: true, right: 'AED 5.00' }], fonts); const t = ar.toString('latin1');
    expect(t.startsWith('%PDF-1.4')).toBe(true); expect(t).toContain('/FontFile2'); expect(t.trimEnd().endsWith('%%EOF')).toBe(true);
    const x = Number(/startxref\n(\d+)/.exec(t)![1]); expect(t.slice(x, x + 4)).toBe('xref');   // the cross-reference table is where it says it is
  });
});
