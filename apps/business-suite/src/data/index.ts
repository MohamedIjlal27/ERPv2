import type { LlmAdapter } from '@/core/scoring';
import type { AccountingApi, MarketingApi, ManufacturingApi, ProjectsApi, PurchasingApi, WarehousesApi, AssetsApi, BankApi, InvoicingApi, EsignApi } from './booksTypes';
import type { DeskApi, PortalApi } from './deskTypes';
import type { HrApi } from './hrTypes';
import type { ShopApi } from './shopTypes';
import type { DataApi } from './types';

export * from './types';
export * from './booksTypes';
export * from './deskTypes';
export * from './hrTypes';
export * from './growthTypes';
export * from './shopTypes';

/**
 * EXPO_PUBLIC_DATA=server uses the business-suite Node server over PostgreSQL (see server/). EXPO_PUBLIC_DATA=supabase uses the real database through the Supabase adapter (see supabase/migrations and supabase/functions).
 * Anything else (the default) uses the in-browser demo data. The choice is made when the app is built, so the unused one is left out.
 */
interface Kit { api: DataApi; hr: HrApi; shop: ShopApi; desk: DeskApi; purchasing: PurchasingApi; accounting: AccountingApi; manufacturing: ManufacturingApi; warehouses: WarehousesApi; assets: AssetsApi; bank: BankApi; invoicing: InvoicingApi; esign: EsignApi; projects: ProjectsApi; marketing: MarketingApi; portal: PortalApi; setLlm: (a: LlmAdapter) => void; reset: (now?: Date) => void }
function build(): Kit {
  // a literal comparison in an if/else lets the bundler drop the branch that is not used
  if (process.env.EXPO_PUBLIC_DATA === 'server') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const k = (require('./server/client') as typeof import('./server/client')).createServerKit();
    return { ...k, reset: () => undefined };
  } else if (process.env.EXPO_PUBLIC_DATA === 'supabase') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const k = (require('./supabase/client') as typeof import('./supabase/client')).createSupabaseKit();
    return { ...k, reset: () => undefined };
  } else {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const f = require('./fake') as typeof import('./fake'); const h = require('./fake/hr') as typeof import('./fake/hr'); const s = require('./fake/shop') as typeof import('./fake/shop'); const d = require('./fake/desk') as typeof import('./fake/desk'); const b = require('./fake/books') as typeof import('./fake/books'); const w = require('./fake/warehouses') as typeof import('./fake/warehouses'); const fa = require('./fake/assets') as typeof import('./fake/assets'); const bk = require('./fake/bank') as typeof import('./fake/bank'); const iv = require('./fake/invoicing') as typeof import('./fake/invoicing'); const es = require('./fake/esign') as typeof import('./fake/esign');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const g = require('./fake/gate') as typeof import('./fake/gate');
    return { api: g.gateCore(f.fakeApi), hr: g.gate(h.fakeHr, 'hr', { talent: 'hr' }), shop: g.gate(s.fakeShop, 'shop'), desk: g.gate(d.fakeDesk, 'desk'), purchasing: g.gate(b.fakePurchasing, 'buy'), accounting: g.gate(b.fakeAccounting, 'books'), manufacturing: g.gate(b.fakeManufacturing, 'make'), warehouses: g.gate(w.fakeWarehouses, 'shop'), assets: g.gate(fa.fakeAssets, 'books'), bank: g.gate(bk.fakeBank, 'books'), invoicing: g.gate(iv.fakeInvoicing, 'books'), esign: g.gate(es.fakeEsign, 'crm'), projects: g.gate(b.fakeProjects, 'projects'), marketing: g.gate(b.fakeMarketing, (m) => (m === 'unsubscribe' ? null : 'marketing')), portal: g.gate(d.fakePortal, 'desk'), setLlm: f.setLlm, reset: (now = new Date()) => { f.resetDb(now); h.resetHr(now); s.resetShop(now); d.resetDesk(now); b.resetBooks(now); w.resetWarehouses(); fa.resetAssets(); bk.resetBank(); iv.resetInvoicing(); es.resetEsign(); } };
  }
}
const kit = build();

/** The one data layer every screen imports. */
export const api: DataApi = kit.api;
/** The HR module's data layer. */
export const hr: HrApi = kit.hr;
/** The shop's data layer: public storefront calls need no sign-in, back office calls need the right permissions. */
export const shop: ShopApi = kit.shop;
/** The service desk's data layer (tickets, replies, reply-by times). */
export const desk: DeskApi = kit.desk;
/** Purchasing: suppliers, purchase orders, receiving and supplier payments. */
export const purchasing: PurchasingApi = kit.purchasing;
/** Accounting: the double-entry ledger and its reports. */
export const accounting: AccountingApi = kit.accounting;
/** Manufacturing: bills of materials and production orders. */
export const manufacturing: ManufacturingApi = kit.manufacturing;
export const warehouses: WarehousesApi = kit.warehouses;
export const assets: AssetsApi = kit.assets;
export const bank: BankApi = kit.bank;
export const invoicing: InvoicingApi = kit.invoicing;
export const esign: EsignApi = kit.esign;
/** Projects, tasks and time tracking. */
export const projects: ProjectsApi = kit.projects;
/** Marketing: consent-based email campaigns with an unsubscribe link. */
export const marketing: MarketingApi = kit.marketing;
/** The public help portal (no sign-in). */
export const portal: PortalApi = kit.portal;
export const setLlm = kit.setLlm;
/** resets the whole demo (does nothing against a real database) */
export const resetDb = kit.reset;
