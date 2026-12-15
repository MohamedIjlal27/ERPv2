import { beforeEach, describe, expect, it } from 'vitest';
import { fakeApi, resetDb } from './index';
import { fakeExtras as x, resetExtras } from './extras';
import { fakeShop, resetShop } from './shop';

const NOW = new Date('2026-12-05T08:00:00Z');
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
beforeEach(async () => { resetDb(NOW); resetShop(NOW); resetExtras(); await fakeApi.signIn('u-maya'); });

describe('demo extras', () => {
  it('views: shared ones are for administrators and others see them; reviews wait for approval and then count; wishlist and recent keep names', async () => {
    expect(await code(x.saveView({ object: 'lead', name: 'Team', config: {}, shared: true }))).toBe('FORBIDDEN');
    await x.saveView({ object: 'lead', name: 'A', config: { q: '1' } }); await x.saveView({ object: 'lead', name: 'A', config: { q: '2' } }); expect((await x.savedViews('lead')).filter((v) => v.name === 'A')).toHaveLength(1); expect((await x.savedViews('lead')).some((v) => v.shared)).toBe(true);
    const p = (await fakeShop.catalog('gulf-trading')).products[0]!; const before = (await x.publicReviews('s', p.id)).count; const r = await x.addReview(p.id, 4, 'ok', ''); expect((await x.publicReviews('s', p.id)).count).toBe(before);
    await x.moderateReview(r, 'approved'); expect((await x.publicReviews('s', p.id)).count).toBe(before + 1); expect(await code(x.addReview(p.id, 5, '', ''))).toBe('ALREADY_REVIEWED'); expect(await code(x.addReview(p.id, 9, '', ''))).toBe('INVALID_INPUT');
    expect(await x.toggleWishlist(p.id)).toBe(true); expect((await x.wishlist())[0]!.name_en).toBe(p.name_en); expect(await x.toggleWishlist(p.id)).toBe(false); await x.addRecent(p.id); expect(await x.recent()).toHaveLength(1);
  });
  it('forecast overrides: administrators add them, with a reason; a card is read from text; an email is logged and an opted-out person is refused', async () => {
    const me = fakeApi.session()!; expect(await code(x.forecastAdjust(me.user.id, '2026-Q4', 100, 'slip'))).toBe('FORBIDDEN');
    await fakeApi.signIn('u-noura'); const rep = fakeApi.demoUsers().find((u) => !u.isAdmin)!; const b0 = (await x.forecastAdjusted('2026-Q4')).find((a) => a.user_id === rep.id) ?? { delta_fils: 0, changes: 0 }; await x.forecastAdjust(rep.id, '2026-Q4', 1000, 'slip'); await x.forecastAdjust(rep.id, '2026-Q4', -300, 'lost one'); expect((await x.forecastAdjusted('2026-Q4')).find((a) => a.user_id === rep.id)).toMatchObject({ delta_fils: b0.delta_fils + 700, changes: b0.changes + 2 });
    expect(await code(x.forecastAdjust(rep.id, '2026-Q4', 5, 'x'))).toBe('INVALID_INPUT'); expect((await x.scanCard({ text: 'Omar Said\nomar@said.ae' })).email).toBe('omar@said.ae'); expect(await code(x.scanCard({}))).toBe('NO_TEXT');
    const c = (await fakeApi.list('contact'))[0]!; await x.sendEmail('contact', c.id as string, 'a@b.ae', 'Hello', 'Body'); expect((await fakeApi.timeline('contact', c.id as string)).emails.some((e) => e.subject === 'Hello' && e.direction === 'out')).toBe(true);
    await fakeApi.update('contact', c.id as string, { email_opt_out: true }, Number(c.version)); expect(await code(x.sendEmail('contact', c.id as string, 'a@b.ae', 'Hi', 'x'))).toBe('EMAIL_OPT_OUT'); expect(await x.simulateInbound('nobody@x.ae', 'Hi', 'x')).toBe('unmatched');
  });
  it('the system self-check is for administrators and passes in the demo', async () => { expect(await code(x.systemCheck())).toBe('FORBIDDEN'); await fakeApi.signIn('u-noura'); const r = await x.systemCheck(); expect(r).toHaveLength(6); expect(r.every((c) => c.ok)).toBe(true); });
  it('an API key can get an end date and an address list; bad values are refused', async () => {
    await fakeApi.signIn('u-noura'); const a = (await import('./index')).fakeApi.automation; await a.createKey('limited', ['read_leads']); const k = (await a.keys()).find((x) => x.name === 'limited')!;
    expect(await code(a.setKeyLimits(k.id, '2020-01-01', []))).toBe('INVALID_INPUT'); expect(await code(a.setKeyLimits(k.id, null, ['nope']))).toBe('INVALID_INPUT');
    await a.setKeyLimits(k.id, '2099-12-31', ['203.0.113.0/24']); const after = (await a.keys()).find((x) => x.id === k.id)!; expect(after.allowed_ips).toEqual(['203.0.113.0/24']); expect(after.expires_at).toContain('2099-12-31');
  });
  it('a quote PDF is a real PDF', async () => { const q = (await fakeApi.list('quote'))[0]; if (!q) return; const f = await x.quotePdf(q.id as string); expect(atob(f.base64).startsWith('%PDF-1.4')).toBe(true); });
});
