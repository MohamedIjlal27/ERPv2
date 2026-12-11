/** TEST SUPPORT ONLY: one signed-in-able environment (stand-in client, the three adapters, and the edge-function handlers wired to the same database). */
import { makeHttpKit } from '../server/testkit';
import { randomKey, b64u } from '@kit/crypto';
import { hrPrivate, paymentFake, paymentSession, paymentWebhook, shopSweep, wpsExport, type Deps, type Client } from '../../../supabase/functions/_shared/handlers';
import { ApiError, type DataApi } from '../types';
import type { AccountingApi, MarketingApi, ManufacturingApi, ProjectsApi, WarehousesApi, AssetsApi, BankApi, InvoicingApi, EsignApi, PurchasingApi } from '../booksTypes';
import type { DeskApi, PortalApi } from '../deskTypes';
import type { HrApi } from '../hrTypes';
import type { ShopApi } from '../shopTypes';
import { SbCtx } from './ctx';
import { makeSupabaseApi } from './crm';
import { makeSupabaseAccounting, makeSupabaseManufacturing, makeSupabaseMarketing, makeSupabaseProjects, makeSupabasePurchasing, makeSupabaseWarehouses, makeSupabaseAssets, makeSupabaseBank, makeSupabaseInvoicing, makeSupabaseEsign } from './books';
import { makeSupabaseDesk, makeSupabasePortal } from './desk';
import { makeSupabaseHr } from './hr';
import { makeSupabaseShop } from './shop';
import { makeStandIn, type StandIn } from './pgStandIn';

export const USERS: Record<string, string> = {
  'noura@demo.ae': '00000000-0000-0000-0000-000000000a01', 'karim@demo.ae': '00000000-0000-0000-0000-000000000d01', 'dana@demo.ae': '00000000-0000-0000-0000-000000000d02', 'maya@demo.ae': '00000000-0000-0000-0000-000000000e01',
  'omar@demo.ae': '00000000-0000-0000-0000-000000000e02', 'sana@demo.ae': '00000000-0000-0000-0000-000000000f01', 'hamad@demo.ae': '00000000-0000-0000-0000-000000000c01', 'bea@other.ae': '00000000-0000-0000-0000-000000000b01',
};
export interface Kit { si: StandIn; svc: StandIn; ctx: SbCtx; api: DataApi; hr: HrApi; shop: ShopApi; desk: DeskApi; purchasing: PurchasingApi; accounting: AccountingApi; manufacturing: ManufacturingApi; warehouses: WarehousesApi; assets: AssetsApi; bank: BankApi; invoicing: InvoicingApi; esign: EsignApi; projects: ProjectsApi; marketing: MarketingApi; portal: PortalApi; env: Record<string, string>; deps: Deps; as(email: string): Promise<void>; anon(): void; code(p: Promise<unknown>): Promise<string> }

/** SUITE_KIT=http runs the same tests through the Node server (server/) instead of the psql stand-in. */
export function makeKit(port: number): Kit {
  if (process.env.SUITE_KIT === 'http') return makeHttpKit(port) as unknown as Kit;
  return makeStandInKit(port);
}
function makeStandInKit(port: number): Kit {
  const si = makeStandIn({ port }); const svc = makeStandIn({ port }); svc.as(null, 'service_role'); for (const [e, id] of Object.entries(USERS)) si.emails.set(e, id);
  const ctx = new SbCtx(si); const api = makeSupabaseApi(ctx); const hr = makeSupabaseHr(ctx); const shop = makeSupabaseShop(ctx); const desk = makeSupabaseDesk(ctx); const purchasing = makeSupabasePurchasing(ctx); const accounting = makeSupabaseAccounting(ctx); const manufacturing = makeSupabaseManufacturing(ctx); const warehouses = makeSupabaseWarehouses(ctx); const assets = makeSupabaseAssets(ctx); const bank = makeSupabaseBank(ctx); const invoicing = makeSupabaseInvoicing(ctx); const esign = makeSupabaseEsign(ctx); const projects = makeSupabaseProjects(ctx); const marketing = makeSupabaseMarketing(ctx); const portal = makeSupabasePortal(ctx);
  const env = { FIELD_MASTER_KEY: b64u.encode(randomKey()), PSP_PROVIDER: 'fake', PSP_WEBHOOK_SECRET: 'test-secret', SITE_URL: '', CRON_SECRET: 'cron-secret' };
  const deps: Deps = { user: si as unknown as Client, svc: svc as unknown as Client, env, now: () => new Date() };
  si.fnHandlers['hr-private'] = (b) => hrPrivate(b as never, deps); si.fnHandlers['wps-export'] = (b) => wpsExport(b as never, deps); si.fnHandlers['payment-session'] = (b) => paymentSession(b as never, deps);
  si.fnHandlers['payment-fake'] = (b) => paymentFake(b as never, deps); si.fnHandlers['payment-webhook'] = (b) => paymentWebhook(b as never, deps); si.fnHandlers['shop-sweep'] = () => shopSweep({}, deps);
  return { si, svc, ctx, api, hr, shop, desk, purchasing, accounting, manufacturing, warehouses, assets, bank, invoicing, esign, projects, marketing, portal, env, deps, async as(email) { await api.signOut(); await api.auth!.verifyCode(email, '123456'); }, anon() { si.as(null); },
    async code(p) { try { await p; return 'OK'; } catch (e) { return e instanceof ApiError ? e.code : String(e); } } };
}
