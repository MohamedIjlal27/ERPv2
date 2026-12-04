import { describe, expect, it } from 'vitest';
import { allocate, pintAeInvoiceXml, validateEInvoice, type EInvoiceInput } from './einvoice';

const base: EInvoiceInput = {
  number: 'INV-2027-000001', uuid: '6a214c9a-4656-4cec-b020-f2725513fd10', issueDate: '2027-01-05', currency: 'AED', vatRateBp: 500,
  seller: { legalName: 'Harbour Lane Kitchen LLC', trn: '100000000000003', street: 'Harbour Lane 1', city: 'Dubai', emirate: 'DXB' },
  buyer: { legalName: 'Gulf Events FZ-LLC', trn: '100200300400503', street: 'Khalifa Street 12', city: 'Abu Dhabi', emirate: 'AUH' },
  paymentMeans: 'card',
  // 2 x halloumi 84.00 + lamb 145.00 = 229.00; 10% service 22.90; VAT incl = 251.90 x 5/105 = 12.00 (half-even)
  lines: [{ name: 'Grilled halloumi', qty: 2, amountMinor: 8400 }, { name: 'Slow-cooked lamb', qty: 1, amountMinor: 14500 }],
  chargesMinor: 2290, discountMinor: 0, vatMinor: 1200, totalMinor: 25190,
};
const tag = (xml: string, t: string) => [...xml.matchAll(new RegExp(`<cbc:${t}[^>]*>([^<]*)</cbc:${t}>`, 'g'))].map((m) => m[1]);
const cents = (s: string | undefined) => Math.round(Number(s) * 100);

describe('PINT AE e-invoice', () => {
  it('allocation always adds up exactly', () => {
    expect(allocate(1200, [8400, 14500, 2290]).reduce((s, x) => s + x, 0)).toBe(1200);
    expect(allocate(1, [1, 1, 1])).toEqual([1, 0, 0]);
  });
  it('identifiers, parties with TRN and emirate, type 380', () => {
    const x = pintAeInvoiceXml(base);
    expect(tag(x, 'CustomizationID')).toEqual(['urn:peppol:pint:billing-1@ae-1']);
    expect(tag(x, 'ProfileID')).toEqual(['urn:peppol:bis:billing']);
    expect(tag(x, 'InvoiceTypeCode')).toEqual(['380']);
    expect(tag(x, 'CompanyID')).toEqual(['100000000000003', '100200300400503']);
    expect(tag(x, 'EndpointID')).toEqual(['1000000000', '1002003004']);
    expect(tag(x, 'CountrySubentity')).toEqual(['DXB', 'AUH']);
    expect(tag(x, 'PaymentMeansCode')).toEqual(['48']);
  });
  it('VAT-inclusive bill becomes VAT-exclusive lines; every total reconciles to the bill', () => {
    const x = pintAeInvoiceXml(base);
    const lineExt = cents(tag(x, 'LineExtensionAmount')[0]);
    const lines = tag(x, 'LineExtensionAmount').slice(1).map(cents);
    expect(lines.reduce((s, v) => s + v, 0)).toBe(lineExt);
    const charge = cents(tag(x, 'ChargeTotalAmount')[0]);
    const excl = cents(tag(x, 'TaxExclusiveAmount')[0]);
    const vat = cents(tag(x, 'TaxAmount')[0]);
    expect(excl).toBe(lineExt + charge);
    expect(excl + vat).toBe(25190);
    expect(cents(tag(x, 'PayableAmount')[0])).toBe(25190);
    expect(cents(tag(x, 'TaxInclusiveAmount')[0])).toBe(25190);
  });
  it('3-decimal currency and discounts as allowances', () => {
    const x = pintAeInvoiceXml({ ...base, currency: 'KWD', lines: [{ name: 'Tea', qty: 1, amountMinor: 10_000 }], chargesMinor: 0, discountMinor: 1000, vatMinor: 0, totalMinor: 9000, vatRateBp: 0 });
    expect(tag(x, 'PayableAmount')).toEqual(['9.000']);
    expect(tag(x, 'AllowanceTotalAmount')).toEqual(['1.000']);
    expect(x).toContain('<cbc:AllowanceChargeReason>Discount</cbc:AllowanceChargeReason>');
  });
  it('refuses invalid TRNs and totals that do not add up; escapes XML', () => {
    expect(validateEInvoice({ ...base, buyer: { ...base.buyer, trn: '123' } })).toContain('BUYER_TRN');
    expect(() => pintAeInvoiceXml({ ...base, totalMinor: 1 })).toThrow('TOTALS_DO_NOT_ADD_UP');
    expect(pintAeInvoiceXml({ ...base, buyer: { ...base.buyer, legalName: 'A & B <Events>' } })).toContain('A &amp; B &lt;Events&gt;');
  });
});

import { pintAeCreditNoteXml, validateCreditNote, vatInside, type CreditNoteInput } from './einvoice';

const credit: CreditNoteInput = {
  number: 'CN-2027-000001', uuid: '0f6b5b52-8b2f-4a8e-9a79-0f0f1d1f0b11', issueDate: '2027-01-09', currency: 'AED', vatRateBp: 500,
  seller: base.seller, buyer: base.buyer,
  original: { number: 'INV-2027-000001', issueDate: '2027-01-05', totalMinor: 25190 }, alreadyCreditedMinor: 0,
  reason: 'Dish sent back', creditMinor: 10500,
};

describe('PINT AE credit note', () => {
  it('points at the original invoice, type 381, and splits VAT exactly', () => {
    const x = pintAeCreditNoteXml(credit);
    expect(x).toContain('<CreditNote ');
    expect(tag(x, 'CreditNoteTypeCode')).toEqual(['381']);
    expect(x).toContain('<cac:InvoiceDocumentReference><cbc:ID>INV-2027-000001</cbc:ID>');
    expect(vatInside(10500, 500)).toBe(500);
    expect(tag(x, 'TaxAmount')).toEqual(['5.00', '5.00']);
    expect(tag(x, 'TaxExclusiveAmount')).toEqual(['100.00']);
    expect(tag(x, 'PayableAmount')).toEqual(['105.00']);
    expect(cents(tag(x, 'TaxExclusiveAmount')[0]) + 500).toBe(10500);
  });
  it('rounds VAT half-even and always reconciles', () => {
    for (const g of [1, 7, 105, 1001, 12_345, 99_999]) {
      const v = vatInside(g, 500);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(g - v).toBeGreaterThanOrEqual(0);
    }
    expect(vatInside(21, 500)).toBe(1); // exactly 1.0
    expect(vatInside(10, 500)).toBe(0); // 0.476 -> 0
  });
  it('refuses more than the invoice, no reason, bad TRNs and zero', () => {
    expect(validateCreditNote({ ...credit, creditMinor: 25191 })).toEqual(['EXCEEDS_INVOICE']);
    expect(validateCreditNote({ ...credit, alreadyCreditedMinor: 20000, creditMinor: 6000 })).toEqual(['EXCEEDS_INVOICE']);
    expect(validateCreditNote({ ...credit, reason: ' ', creditMinor: 0 })).toEqual(['REASON', 'AMOUNT']);
    expect(validateCreditNote({ ...credit, buyer: { ...credit.buyer, trn: '12' } })).toEqual(['BUYER_TRN']);
    expect(() => pintAeCreditNoteXml({ ...credit, creditMinor: 0 })).toThrow(/CREDITNOTE_INVALID/);
  });
  it('escapes markup in the reason', () => {
    expect(pintAeCreditNoteXml({ ...credit, reason: 'Wrong <order> & "tip"' })).toContain('Wrong &lt;order&gt; &amp; &quot;tip&quot;');
  });
});
