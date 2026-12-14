import { describe, expect, it } from 'vitest';
import { makePdf } from '../src/shared/pdf.ts';
import { makeProviders, parseCard, slackText } from '../src/providers.ts';
import { hmacHex, isPrivateAddress } from '../src/webhooks.ts';
import { renderAbandonedCart, renderCrmEmail } from '../src/emails.ts';

describe('business card parsing', () => {
  it('picks name, company, title, email, phone and website out of card text', () => {
    const c = parseCard('Layla Al Mansoori\nSales Director\nDesert Trading LLC\nlayla@desert-trading.ae\n+971 50 123 4567\nwww.desert-trading.ae');
    expect(c).toMatchObject({ first_name: 'Layla', last_name: 'Al Mansoori', company_name: 'Desert Trading LLC', title: 'Sales Director', email: 'layla@desert-trading.ae', mobile: '+971501234567' });
    expect(c.website).toContain('desert-trading.ae');
  });
  it('gives empty fields, not errors, for text with nothing in it', () => { expect(parseCard('???')).toMatchObject({ email: '', mobile: '', first_name: '' }); });
});
describe('pdf', () => {
  it('writes a valid multi-page file with a correct xref and Latin-only text', () => {
    const lines = Array.from({ length: 120 }, (_, i) => ({ text: `Line ${i} مرحبا (x)`, right: 'AED 1.00' })); const b = Buffer.from(makePdf('Quote', lines)).toString('latin1');
    expect(b.startsWith('%PDF-1.4')).toBe(true); expect(b.trimEnd().endsWith('%%EOF')).toBe(true); expect(b.match(/\/Type \/Page /g)!.length).toBeGreaterThan(1);
    const start = Number(/startxref\n(\d+)/.exec(b)![1]); expect(b.slice(start, start + 4)).toBe('xref'); expect(b).toContain('Line 5 ?????'); expect(b).toContain('\\(x\\)');
  });
});
describe('adapters and mail text', () => {
  it('stand-ins send nothing, and a number ending 0000 is refused', async () => {
    const p = makeProviders({}); await expect(p.sms.send('+971501234567', 'hi')).resolves.toBeUndefined(); await expect(p.sms.send('+971500000000', 'hi')).rejects.toThrow('refused'); expect(await p.ocr.text('x', 'image/png')).toBe('');
  });
  it('mail text', () => { expect(renderCrmEmail({ subject: 'S', body: 'B' })).toEqual({ subject: 'S', body: 'B' }); expect(renderAbandonedCart({ name: 'Sara', items: ['SKU-1'] }, 'https://x.ae').body).toContain('SKU-1'); });
});

describe('webhook safety', () => {
  it('refuses loopback, private, link-local and metadata addresses but not public ones', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '172.32.0.1', '93.184.216.34', '2606:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it('signs the exact body', () => { expect(hmacHex('k', 'abc')).not.toBe(hmacHex('k', 'abd')); expect(hmacHex('k', 'abc')).toHaveLength(64); });
});

describe('slack text', () => { it('says what happened in one line', () => { expect(slackText('order.paid', { number: 'SO-1', total_fils: 12345 })).toBe('Paid order SO-1: AED 123.45'); expect(slackText('lead.created', { first_name: 'A', last_name: 'B', company_name: 'C' })).toBe('New lead: A B (C)'); }); });
