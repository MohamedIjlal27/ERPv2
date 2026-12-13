/** TEST SUPPORT ONLY. Starts the real Node server (server/) inside the test process, on the integration database, and gives the adapter tests an HTTP client to it. */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { b64u, randomKey } from '../../../server/src/shared/crypto.ts';
import { Auth } from '../../../server/src/auth.ts';
import { loadConfig } from '../../../server/src/config.ts';
import { Db } from '../../../server/src/db.ts';
import { makeClient } from '../../../server/src/exec.ts';
import { createApp } from '../../../server/src/http.ts';
import { Catalog } from '../../../server/src/query.ts';
import { DiskFileStore } from '../../../server/src/files.ts';
import { ApiError, type DataApi } from '../types';
import type { HrApi } from '../hrTypes';
import type { AccountingApi, MarketingApi, ManufacturingApi, ProjectsApi, WarehousesApi, AssetsApi, BankApi, InvoicingApi, EsignApi, PurchasingApi } from '../booksTypes';
import type { DeskApi, PortalApi } from '../deskTypes';
import type { ShopApi } from '../shopTypes';
import { makeSqlApi } from '../api/crm';
import { SbCtx } from '../api/ctx';
import { makeSqlHr } from '../api/hr';
import type { ExtrasApi } from '../extrasTypes';
import { makeSqlExtras } from '../api/extras';
import { makeSqlAccounting, makeSqlManufacturing, makeSqlMarketing, makeSqlProjects, makeSqlPurchasing, makeSqlWarehouses, makeSqlAssets, makeSqlBank, makeSqlInvoicing, makeSqlEsign } from '../api/books';
import { makeSqlDesk, makeSqlPortal } from '../api/desk';
import { makeSqlShop } from '../api/shop';
import { makeServerSb } from './client';

export interface HttpKit { extras: ExtrasApi; token: () => Promise<string>; sent: Map<string, string>; db: Db; cat: Catalog; cfg: ReturnType<typeof loadConfig>; api: DataApi; hr: HrApi; shop: ShopApi; desk: DeskApi; purchasing: PurchasingApi; accounting: AccountingApi; manufacturing: ManufacturingApi; warehouses: WarehousesApi; assets: AssetsApi; bank: BankApi; invoicing: InvoicingApi; esign: EsignApi; projects: ProjectsApi; marketing: MarketingApi; portal: PortalApi; ctx: SbCtx; svc: ReturnType<typeof makeClient>; env: Record<string, string>; base: () => Promise<string>; close: () => Promise<void>; as(email: string): Promise<void>; asCustomer(slug: string, email: string): Promise<void>; anon(): void; code(p: Promise<unknown>): Promise<string> }

export function makeHttpKit(port: number, extraEnv: Record<string, string> = {}): HttpKit {
  const env = { DATABASE_URL: `postgres://postgres@127.0.0.1:${port}/t`, JWT_SECRET: 'test-jwt-secret-test-jwt-secret-1234', FIELD_MASTER_KEY: b64u.encode(randomKey()), PSP_PROVIDER: 'fake', PSP_WEBHOOK_SECRET: 'test-secret', CRON_SECRET: 'cron-secret', NODE_ENV: 'test', AUTH_RATE_PER_MIN: '100000', MAIL_MODE: 'console', LOG_LEVEL: 'error', ...extraEnv };
  const cfg = loadConfig(env); const db = new Db(cfg.databaseUrl, 4); const cat = new Catalog(db); const sent = new Map<string, string>();
  const mailer = { send: async (m: { to: string; body: string }) => { sent.set(m.to, /is (\d{6})/.exec(m.body)?.[1] ?? ''); } };
  const auth = new Auth(db, cfg, mailer as never); let server: Server;
  const ready = (async () => { await cat.load(); server = createApp(cfg, db, cat, auth, () => undefined, new DiskFileStore(cfg.filesDir)); await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok)); return `http://127.0.0.1:${(server.address() as AddressInfo).port}`; })();
  const sb = makeServerSb('', async (url, init) => fetch(`${await ready}${String(url)}`, init));
  const ctx = new SbCtx(sb); const api = makeSqlApi(ctx); const hr = makeSqlHr(ctx); const extras = makeSqlExtras(ctx); const shop = makeSqlShop(ctx); const desk = makeSqlDesk(ctx); const purchasing = makeSqlPurchasing(ctx); const accounting = makeSqlAccounting(ctx); const manufacturing = makeSqlManufacturing(ctx); const warehouses = makeSqlWarehouses(ctx); const assets = makeSqlAssets(ctx); const bank = makeSqlBank(ctx); const invoicing = makeSqlInvoicing(ctx); const esign = makeSqlEsign(ctx); const projects = makeSqlProjects(ctx); const marketing = makeSqlMarketing(ctx); const portal = makeSqlPortal(ctx);
  return { token: async () => { const r = await sb.auth.getSession(); void r; return sb.currentToken(); }, sent, db, cat, cfg, api, hr, extras, shop, desk, purchasing, accounting, manufacturing, warehouses, assets, bank, invoicing, esign, projects, marketing, portal, ctx, svc: makeClient(db, cat, { role: 'service_role' }), env: { ...env, SITE_URL: '' }, base: () => ready,
    async close() { await new Promise<void>((ok) => server.close(() => ok())); await db.close(); },
    async as(email) {
      await api.signOut(); await db.owner((q) => q('delete from server.login_code where email = $1', [email.toLowerCase()]));
      await api.auth!.requestCode(email); await api.auth!.verifyCode(email, sent.get(email.toLowerCase()) ?? '');
    },
    async asCustomer(slug, email) {
      await api.signOut().catch(() => undefined); sb.forget(); await db.owner((q) => q('delete from server.login_code where email = $1', [`c:${slug}:${email.toLowerCase()}`]));
      await shop.account!.requestCode(slug, email); await shop.account!.verifyCode(slug, email, sent.get(email.toLowerCase()) ?? '');
    },
    anon() { sb.forget(); },
    async code(p) { try { await p; return 'OK'; } catch (e) { return e instanceof ApiError ? e.code : String(e); } } };
}
