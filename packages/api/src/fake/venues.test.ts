import { describe, expect, it } from 'vitest';
import { fakeDashboard as d } from './dashboard';
import { fakeApi } from './index';
import { resetDb } from './store';

describe('multi-venue', () => {
  it('owner works at both branches; manager Karim only at the first', async () => {
    resetDb();
    const noura = await d.signIn('st-owner');
    expect(noura.venues.map((v) => v.venueId)).toEqual(['venue-demo', 'venue-marina']);
    const karim = await d.signIn('st-mgr');
    expect(karim.venues).toHaveLength(1);
    await expect(d.switchVenue('venue-marina')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('data is scoped to the active venue and the role follows the venue', async () => {
    resetDb();
    await d.signIn('st-omar'); // waiter at both
    const a = await d.switchVenue('venue-marina');
    expect(a.role).toBe('waiter');
    await d.signIn('st-owner');
    const tablesDemo = (await d.listTables()).map((t) => t.label);
    await d.switchVenue('venue-marina');
    const tablesMarina = (await d.listTables()).map((t) => t.label);
    expect(tablesDemo).toContain('12');
    expect(tablesMarina).toEqual(['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
    const pays = await d.listPayments({ range: '30d' });
    expect(pays.every((p) => !p.tableLabel || p.tableLabel.startsWith('M'))).toBe(true);
  });

  it('a guest QR token decides the venue', async () => {
    resetDb();
    const g = await fakeApi.guestSession('marina-2');
    expect(g.venue.id).toBe('venue-marina');
    const bill = await fakeApi.getOpenBill(g.table.id);
    expect(bill?.venueId).toBe('venue-marina');
    await expect(fakeApi.guestSession('nope-1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('POS settings (S65)', () => {
  it('owner connects the demo POS; partner POSes are refused honestly; manager cannot connect', async () => {
    resetDb();
    await d.signIn('st-owner');
    await d.switchVenue('venue-marina');
    expect((await d.posSettings()).status).toBe('not_connected');
    await expect(d.posConnect('foodics', 'LOC-1')).rejects.toMatchObject({ code: 'PARTNER_REQUIRED' });
    expect((await d.posSettings()).status).toBe('not_connected');
    await expect(d.posConnect('fake', 'bad ref!')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const ok = await d.posConnect('fake', 'MARINA-01');
    expect(ok).toMatchObject({ provider: 'fake', status: 'connected', locationRef: 'MARINA-01' });
    const synced = await d.posSyncNow();
    expect(synced.log[0]?.text).toMatch(/Synced/);
    const off = await d.posDisconnect();
    expect(off.status).toBe('not_connected');
    await expect(d.posSyncNow()).rejects.toMatchObject({ code: 'POS_NOT_CONNECTED' });

    await d.signIn('st-mgr');
    await expect(d.posConnect('fake', 'X-123')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const opts = await d.posSetOptions({ autoCloseWhenPaid: false, postTipsToPos: true, syncMenu: true });
    expect(opts.options.autoCloseWhenPaid).toBe(false);
    await d.signIn('st-maya');
    await expect(d.posSettings()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
