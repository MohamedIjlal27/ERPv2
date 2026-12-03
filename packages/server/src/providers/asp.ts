/**
 * UAE e-invoicing: invoices go to the buyer through Accredited Service Providers (Peppol, 5-corner model).
 * Each ASP has its own API and contract, so this is the seam: implement `submit` for your chosen ASP from
 * the MoF list. FakeAsp accepts anything that passed our own validation (demo only; it is not the FTA).
 */
export interface AspProvider {
  readonly id: string;
  submit(i: { invoiceNumber: string; xml: string; sellerTrn: string; buyerTrn: string }): Promise<{ status: 'accepted' | 'submitted' | 'rejected'; ref: string | null; message: string | null }>;
}

export class FakeAsp implements AspProvider {
  readonly id = 'fake_asp';
  async submit(i: { invoiceNumber: string; xml: string }) {
    const ok = i.xml.includes('urn:peppol:pint:billing-1@ae-1');
    return { status: ok ? 'accepted' as const : 'rejected' as const, ref: ok ? `DEMO-${i.invoiceNumber}` : null, message: ok ? 'Accepted by the demo ASP (not the FTA)' : 'Not a PINT AE document' };
  }
}
