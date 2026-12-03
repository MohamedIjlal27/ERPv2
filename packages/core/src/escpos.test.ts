import { describe, expect, it } from 'vitest';
import { ascii, drawerKickBytes, EscPos, kitchenBytes, previewEscPos, receiptBytes } from './escpos';

const receipt = {
  venueName: 'Harbour Lane Kitchen', legalName: 'Harbour Lane Kitchen LLC', trn: '100000000000003', receiptNo: 'HLK-000123', at: '2026-12-03T10:00:00Z',
  label: 'Table 4', currency: 'AED', subtotalMinor: 7000, discountMinor: 700, chargesMinor: 630, vatMinor: 330, vatRateBp: 500, totalMinor: 6930,
  lines: [{ qty: 2, name: 'Grilled halloumi', amountMinor: 8400 - 1400, notes: ['Discount (regular)'] }],
  paid: [{ method: 'Cash', amountMinor: 6930, tipMinor: 0 }], changeMinor: 3070, qrUrl: 'https://pay.example/r/HLK-000123',
};

describe('ESC/POS', () => {
  it('initialises, aligns columns to the paper width and cuts', () => {
    const b = new EscPos(32).cols('Hummus', 'AED 28.00').cut().bytes();
    expect([...b.slice(0, 2)]).toEqual([0x1b, 0x40]);
    const p = previewEscPos(b);
    expect(p.text.split('\n')[0]).toHaveLength(32);
    expect(p.cut).toBe(true);
  });
  it('receipt carries tax-invoice fields, VAT, change, QR; drawer only when asked', () => {
    const p = previewEscPos(receiptBytes(receipt));
    expect(p.text).toContain('TRN 100000000000003');
    expect(p.text).toContain('TAX INVOICE');
    expect(p.text).toContain('VAT 5% (included)');
    expect(p.text).toMatch(/TOTAL\s+AED 69\.30/);
    expect(p.text).toMatch(/Change\s+AED 30\.70/);
    expect(p.qr).toEqual(['https://pay.example/r/HLK-000123']);
    expect(p.drawerKicked).toBe(false);
    expect(previewEscPos(receiptBytes(receipt, { kickDrawer: true })).drawerKicked).toBe(true);
    expect(previewEscPos(drawerKickBytes()).drawerKicked).toBe(true);
  });
  it('3-decimal currencies print 3 decimals', () => {
    const p = previewEscPos(receiptBytes({ ...receipt, currency: 'KWD', totalMinor: 6930 }));
    expect(p.text).toMatch(/TOTAL\s+KWD 6\.930/);
  });
  it('kitchen ticket: no prices, modifiers, seat, notes', () => {
    const p = previewEscPos(kitchenBytes({ station: 'kitchen', label: 'Table 4', course: 1, server: 'Maya', at: '2026-12-03T10:00:00Z',
      items: [{ qty: 1, name: 'Shakshuka', modifiers: ['No chilli'], note: 'nut allergy', seat: 2 }] }));
    expect(p.text).toContain('KITCHEN - COURSE 1');
    expect(p.text).toContain('1 Shakshuka');
    expect(p.text).toContain('+ No chilli');
    expect(p.text).toContain('seat 2');
    expect(p.text).toContain('!! nut allergy');
    expect(p.text).not.toContain('AED');
  });
  it('non-ASCII is made printable, never sent raw', () => {
    expect(ascii('Café “special” — ×2 ⁨AED 1.00⁩')).toBe('Cafe "special" - x2 AED 1.00');
    expect(ascii('حمص')).toBe('???');
  });
});
