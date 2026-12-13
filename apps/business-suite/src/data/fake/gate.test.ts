import { beforeEach, describe, expect, it } from 'vitest';
import { fakeHr, resetHr } from './hr';
import { gate, gateCore } from './gate';
import { fakeApi, resetDb } from './index';
import { fakeShop, resetShop } from './shop';

const NOW = new Date('2026-12-05T08:00:00Z');
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const mem = () => { const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
beforeEach(() => { mem(); resetDb(NOW); resetHr(NOW); resetShop(NOW); });
const OFF = { web: false, mobile: false, desktop: false };

describe('module gate (demo): a module off on every channel is closed for data', () => {
  it('blocks CRM data for everybody, including the administrator, and reopens', async () => {
    const api = gateCore(fakeApi); await api.signIn('u-noura'); expect((await api.list('lead')).length).toBeGreaterThan(0);
    await api.setCompanyModule('crm', { web: false, mobile: true, desktop: true }); expect((await api.list('lead')).length).toBeGreaterThan(0);   // one channel off: still open
    await api.setCompanyModule('crm', OFF); expect(await code(api.list('lead'))).toBe('FORBIDDEN'); expect(await code(api.create('lead', { first_name: 'No', last_name: 'Way' }))).toBe('FORBIDDEN'); expect(await code(api.inbox.threads())).toBe('FORBIDDEN'); expect(await code(api.stages())).toBe('FORBIDDEN'); expect(await code(api.teams())).toBe('FORBIDDEN'); expect(await code(api.layouts())).toBe('FORBIDDEN');
    expect(await code(api.roles())).toBe('OK');   // setup and people stay reachable so the switch can be flipped back
    await api.setCompanyModule('crm', { web: true, mobile: true, desktop: true }); expect((await api.list('lead')).length).toBeGreaterThan(0);
  });
  it('a personal switch closes the module for that person only; other modules are untouched', async () => {
    const api = gateCore(fakeApi); const hr = gate(fakeHr, 'hr'); const shop = gate(fakeShop, 'shop'); await api.signIn('u-noura');
    await api.setUserModule('u-omar', 'hr', OFF); await api.signIn('u-omar'); expect(await code(hr.me())).toBe('FORBIDDEN'); 
    await api.signIn('u-noura'); expect(await code(hr.me())).not.toBe('FORBIDDEN'); expect(await code(shop.products())).toBe('OK');
  });
});

describe('module gate (demo): public pages follow the company switch', () => {
  it('closes the storefront, booking page and key reads, but never the unsubscribe link', async () => {
    const api = gateCore(fakeApi); const shop = gate(fakeShop, 'shop'); await api.signIn('u-noura');
    await api.setCompanyModule('shop', OFF); await api.setCompanyModule('crm', OFF); await api.signOut();
    expect(await code(shop.products())).toBe('FORBIDDEN'); expect(await code(api.booking.catalog('x'))).toBe('FORBIDDEN'); expect(await code(api.automation.apiLeads('sk_x'))).toBe('FORBIDDEN');
    const mk = gate({ unsubscribe: async (_t: string) => undefined, campaigns: async () => [] }, (m) => (m === 'unsubscribe' ? null : 'marketing')); await api.signIn('u-noura'); await api.setCompanyModule('marketing', OFF); await api.signOut();
    expect(await code(mk.campaigns())).toBe('FORBIDDEN'); expect(await code(mk.unsubscribe('t'))).toBe('OK');
  });
});
