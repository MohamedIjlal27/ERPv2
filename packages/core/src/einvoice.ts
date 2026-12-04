/**
 * UAE e-invoice (PINT AE, Peppol UBL 2.1) for BUSINESS customers. Guest (B2C) sales are outside the UAE
 * mandate until a further ministerial decision (MoF guidelines); business sales are in scope from
 * 1 Jan 2027 (revenue ≥ AED 50m) / 1 Jul 2027 (others) and must be sent through an Accredited Service
 * Provider. This builds the XML an ASP accepts; it has NOT been validated by an ASP yet.
 */
import { currencyInfo } from './currency';
import type { Minor } from './money';

export type Emirate = 'AUH' | 'DXB' | 'SHJ' | 'AJM' | 'UAQ' | 'RAK' | 'FUJ';
export const EMIRATES: Record<Emirate, string> = { AUH: 'Abu Dhabi', DXB: 'Dubai', SHJ: 'Sharjah', AJM: 'Ajman', UAQ: 'Umm Al Quwain', RAK: 'Ras Al Khaimah', FUJ: 'Fujairah' };

export interface EInvoiceParty {
  legalName: string;
  /** 15-digit UAE Tax Registration Number */
  trn: string;
  street: string;
  city: string;
  emirate: Emirate;
}

export interface EInvoiceInput {
  number: string;
  uuid: string;
  issueDate: string; // YYYY-MM-DD
  currency: string;
  vatRateBp: number;
  seller: EInvoiceParty;
  buyer: EInvoiceParty;
  paymentMeans: 'cash' | 'card';
  /** VAT-inclusive amounts, as on the restaurant bill */
  lines: { name: string; qty: number; amountMinor: Minor }[];
  chargesMinor: Minor;
  discountMinor: Minor;
  vatMinor: Minor;
  totalMinor: Minor;
}

export const isTrn = (s: string) => /^\d{15}$/.test(s);

/** Splits `total` across `weights` so the parts add up exactly (largest remainder). */
export function allocate(total: Minor, weights: readonly Minor[]): Minor[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map((r) => Math.floor(r));
  let left = total - out.reduce((s, x) => s + x, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; out[i]! += 1; left--; }
  return out;
}

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

export function validateEInvoice(i: EInvoiceInput): string[] {
  const e: string[] = [];
  if (!isTrn(i.seller.trn)) e.push('SELLER_TRN');
  if (!isTrn(i.buyer.trn)) e.push('BUYER_TRN');
  if (i.buyer.legalName.trim().length < 2) e.push('BUYER_NAME');
  if (i.buyer.street.trim().length < 2 || i.buyer.city.trim().length < 2) e.push('BUYER_ADDRESS');
  if (!i.lines.length) e.push('NO_LINES');
  if (i.lines.reduce((s, l) => s + l.amountMinor, 0) - i.discountMinor + i.chargesMinor !== i.totalMinor) e.push('TOTALS_DO_NOT_ADD_UP');
  return e;
}

/** PINT AE UBL 2.1 invoice (type 380). Every monetary total reconciles exactly to the bill. */
export function pintAeInvoiceXml(i: EInvoiceInput): string {
  const errors = validateEInvoice(i);
  if (errors.length) throw new Error(`EINVOICE_INVALID:${errors.join(',')}`);
  const dp = currencyInfo(i.currency).decimals;
  const amt = (m: Minor) => (m / 10 ** dp).toFixed(dp);
  const cur = `currencyID="${i.currency}"`;
  const pct = (i.vatRateBp / 100).toString();
  // VAT is included in restaurant prices: split it over lines, discount and charges so nets add up exactly
  const gross = [...i.lines.map((l) => l.amountMinor), -i.discountMinor, i.chargesMinor];
  const vatParts = allocate(i.vatMinor, gross.map((g) => Math.abs(g))).map((v, k) => (gross[k]! < 0 ? -v : v));
  const net = gross.map((g, k) => g - vatParts[k]!);
  const lineNets = net.slice(0, i.lines.length);
  const discountNet = -net[i.lines.length]!;
  const chargeNet = net[i.lines.length + 1]!;
  const lineExt = lineNets.reduce((s, x) => s + x, 0);
  const taxExcl = lineExt - discountNet + chargeNet;
  const party = (p: EInvoiceParty) => `
    <cac:Party>
      <cbc:EndpointID schemeID="0235">${esc(p.trn.slice(0, 10))}</cbc:EndpointID>
      <cac:PostalAddress>
        <cbc:StreetName>${esc(p.street)}</cbc:StreetName>
        <cbc:CityName>${esc(p.city)}</cbc:CityName>
        <cbc:CountrySubentity>${p.emirate}</cbc:CountrySubentity>
        <cac:Country><cbc:IdentificationCode>AE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme><cbc:CompanyID>${esc(p.trn)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
      <cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.legalName)}</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>`;
  const taxCat = `<cbc:ID>S</cbc:ID><cbc:Percent>${pct}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>`;
  const allowanceCharge = (charge: boolean, reason: string, m: Minor) => `
  <cac:AllowanceCharge>
    <cbc:ChargeIndicator>${charge}</cbc:ChargeIndicator>
    <cbc:AllowanceChargeReason>${esc(reason)}</cbc:AllowanceChargeReason>
    <cbc:Amount ${cur}>${amt(m)}</cbc:Amount>
    <cac:TaxCategory>${taxCat}</cac:TaxCategory>
  </cac:AllowanceCharge>`;
  const lines = i.lines.map((l, k) => `
  <cac:InvoiceLine>
    <cbc:ID>${k + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="H87">${l.qty}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount ${cur}>${amt(lineNets[k]!)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${esc(l.name)}</cbc:Name>
      <cac:ClassifiedTaxCategory>${taxCat}</cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount ${cur}>${amt(Math.round(lineNets[k]! / l.qty))}</cbc:PriceAmount><cbc:BaseQuantity unitCode="H87">1</cbc:BaseQuantity></cac:Price>
  </cac:InvoiceLine>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>
  <cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>
  <cbc:ProfileExecutionID>00000000</cbc:ProfileExecutionID>
  <cbc:ID>${esc(i.number)}</cbc:ID>
  <cbc:UUID>${esc(i.uuid)}</cbc:UUID>
  <cbc:IssueDate>${i.issueDate}</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>${i.currency}</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>${party(i.seller)}
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>${party(i.buyer)}
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans><cbc:PaymentMeansCode name="${i.paymentMeans === 'cash' ? 'In cash' : 'Bank card'}">${i.paymentMeans === 'cash' ? '10' : '48'}</cbc:PaymentMeansCode></cac:PaymentMeans>${discountNet ? allowanceCharge(false, 'Discount', discountNet) : ''}${chargeNet ? allowanceCharge(true, 'Service charge', chargeNet) : ''}
  <cac:TaxTotal>
    <cbc:TaxAmount ${cur}>${amt(i.vatMinor)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount ${cur}>${amt(taxExcl)}</cbc:TaxableAmount>
      <cbc:TaxAmount ${cur}>${amt(i.vatMinor)}</cbc:TaxAmount>
      <cac:TaxCategory>${taxCat}</cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount ${cur}>${amt(lineExt)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount ${cur}>${amt(taxExcl)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount ${cur}>${amt(taxExcl + i.vatMinor)}</cbc:TaxInclusiveAmount>
    <cbc:AllowanceTotalAmount ${cur}>${amt(discountNet)}</cbc:AllowanceTotalAmount>
    <cbc:ChargeTotalAmount ${cur}>${amt(chargeNet)}</cbc:ChargeTotalAmount>
    <cbc:PayableAmount ${cur}>${amt(i.totalMinor)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${lines}
</Invoice>
`;
}

// ---------------------------------------------------------------- credit notes (type 381)
export interface CreditNoteInput {
  number: string;
  uuid: string;
  issueDate: string;
  currency: string;
  vatRateBp: number;
  seller: EInvoiceParty;
  buyer: EInvoiceParty;
  /** the invoice being credited */
  original: { number: string; issueDate: string; totalMinor: Minor };
  /** what was already credited by earlier credit notes on the same invoice */
  alreadyCreditedMinor: Minor;
  reason: string;
  /** VAT-inclusive amount handed back */
  creditMinor: Minor;
}

export type CreditNoteError = 'SELLER_TRN' | 'BUYER_TRN' | 'REASON' | 'AMOUNT' | 'EXCEEDS_INVOICE';

export function validateCreditNote(i: CreditNoteInput): CreditNoteError[] {
  const e: CreditNoteError[] = [];
  if (!isTrn(i.seller.trn)) e.push('SELLER_TRN');
  if (!isTrn(i.buyer.trn)) e.push('BUYER_TRN');
  if (i.reason.trim().length < 3) e.push('REASON');
  if (!Number.isInteger(i.creditMinor) || i.creditMinor <= 0) e.push('AMOUNT');
  else if (i.alreadyCreditedMinor + i.creditMinor > i.original.totalMinor) e.push('EXCEEDS_INVOICE');
  return e;
}

/** VAT inside a VAT-inclusive amount, rounded half-even like the rest of the app. */
export const vatInside = (grossMinor: Minor, rateBp: number): Minor => {
  const n = grossMinor * rateBp;
  const d = 10_000 + rateBp;
  const q = Math.floor(n / d);
  const r = n - q * d;
  return r * 2 < d ? q : r * 2 > d ? q + 1 : q % 2 === 0 ? q : q + 1;
};

/** PINT AE credit note (type 381) that points at the original invoice. Amounts reconcile exactly. */
export function pintAeCreditNoteXml(i: CreditNoteInput): string {
  const errors = validateCreditNote(i);
  if (errors.length) throw new Error(`CREDITNOTE_INVALID:${errors.join(',')}`);
  const dp = currencyInfo(i.currency).decimals;
  const amt = (m: Minor) => (m / 10 ** dp).toFixed(dp);
  const cur = `currencyID="${i.currency}"`;
  const vat = vatInside(i.creditMinor, i.vatRateBp);
  const net = i.creditMinor - vat;
  const pct = (i.vatRateBp / 100).toString();
  const taxCat = `<cbc:ID>S</cbc:ID><cbc:Percent>${pct}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>`;
  const party = (p: EInvoiceParty) => `
    <cac:Party>
      <cbc:EndpointID schemeID="0235">${esc(p.trn.slice(0, 10))}</cbc:EndpointID>
      <cac:PostalAddress>
        <cbc:StreetName>${esc(p.street)}</cbc:StreetName>
        <cbc:CityName>${esc(p.city)}</cbc:CityName>
        <cbc:CountrySubentity>${p.emirate}</cbc:CountrySubentity>
        <cac:Country><cbc:IdentificationCode>AE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme><cbc:CompanyID>${esc(p.trn)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
      <cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.legalName)}</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>
  <cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>
  <cbc:ProfileExecutionID>00000000</cbc:ProfileExecutionID>
  <cbc:ID>${esc(i.number)}</cbc:ID>
  <cbc:UUID>${esc(i.uuid)}</cbc:UUID>
  <cbc:IssueDate>${i.issueDate}</cbc:IssueDate>
  <cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>
  <cbc:Note>${esc(i.reason)}</cbc:Note>
  <cbc:DocumentCurrencyCode>${i.currency}</cbc:DocumentCurrencyCode>
  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(i.original.number)}</cbc:ID><cbc:IssueDate>${i.original.issueDate}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>
  <cac:AccountingSupplierParty>${party(i.seller)}
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>${party(i.buyer)}
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount ${cur}>${amt(vat)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount ${cur}>${amt(net)}</cbc:TaxableAmount>
      <cbc:TaxAmount ${cur}>${amt(vat)}</cbc:TaxAmount>
      <cac:TaxCategory>${taxCat}</cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount ${cur}>${amt(net)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount ${cur}>${amt(net)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount ${cur}>${amt(i.creditMinor)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount ${cur}>${amt(i.creditMinor)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:CreditNoteLine>
    <cbc:ID>1</cbc:ID>
    <cbc:CreditedQuantity unitCode="H87">1</cbc:CreditedQuantity>
    <cbc:LineExtensionAmount ${cur}>${amt(net)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${esc(i.reason)}</cbc:Name>
      <cac:ClassifiedTaxCategory>${taxCat}</cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount ${cur}>${amt(net)}</cbc:PriceAmount><cbc:BaseQuantity unitCode="H87">1</cbc:BaseQuantity></cac:Price>
  </cac:CreditNoteLine>
</CreditNote>
`;
}
