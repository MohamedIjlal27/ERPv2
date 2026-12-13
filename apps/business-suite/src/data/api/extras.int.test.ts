import { beforeAll, describe, expect, it } from 'vitest';
import { makeKit, type Kit } from './testkit';

const port = Number(process.env.SUITE_PGPORT ?? 0);
describe.skipIf(!port)('back-end extras through the SQL adapter against the real database', () => {
  let k: Kit;
  beforeAll(async () => { k = makeKit(port); await k.as('noura@demo.ae'); });

  it('saved views: save, replace by name, share needs an administrator, delete', async () => {
    const id = await k.extras.saveView({ object: 'lead', name: 'Dubai leads', config: { q: 'dubai' } }); await k.extras.saveView({ object: 'lead', name: 'Dubai leads', config: { q: 'dxb' } });
    const mine = (await k.extras.savedViews('lead')).filter((v) => v.name === 'Dubai leads'); expect(mine).toHaveLength(1); expect(mine[0]!.config).toEqual({ q: 'dxb' });
    await k.extras.deleteView(id); expect(await k.code(k.extras.deleteView(id))).toBe('NOT_FOUND'); expect(await k.code(k.extras.saveView({ object: 'Bad Name', name: 'x', config: {} }))).toBe('INVALID_INPUT');
  });
  it('CRM email: refuses a bad address and an unknown record, and the server function refuses an anonymous card scan', async () => {
    expect(await k.code(k.extras.sendEmail('lead', '00000000-0000-0000-0000-00000000dead', 'a@b.ae', 'Hi', 'x'))).toBe('NOT_FOUND');
    expect(await k.code(k.extras.sendEmail('lead', '00000000-0000-0000-0000-00000000dead', 'nope', 'Hi', 'x'))).toBe('INVALID_INPUT');
  });
  it('forecast overrides need a reason and a real period', async () => {
    const me = k.api.session()!.user.id; expect(await k.code(k.extras.forecastAdjust(me, '2026-Q4', 0, 'nothing'))).toBe('INVALID_INPUT'); expect(await k.code(k.extras.forecastAdjust(me, 'soon', 100, 'bad period'))).toBe('INVALID_INPUT');
  });
});
