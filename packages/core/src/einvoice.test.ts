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
