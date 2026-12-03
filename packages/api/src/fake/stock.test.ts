import { describe, expect, it } from 'vitest';
import { fakeDashboard as d } from './dashboard';
import { fakeApi } from './index';
import { fakePosApp as pos } from './pos';
import { resetDb } from './store';

const dish = async (id: string) => (await fakeApi.getMenu('')).categories.flatMap((c) => c.items).find((i) => i.id === id)!;

describe('stock tracking', () => {
  it('sending food deducts stock; when it runs out the dish turns sold out everywhere, and comes back on delivery', async () => {
    resetDb();
    pos.setDeviceVenue('venue-demo');
    await pos.pinSignIn('2222');
    await d.signIn('st-mgr');
    // only 3 hammour portions in stock
    const t = await pos.openTicket({ kind: 'dine_in', tableId: 'table-8', guests: 3 });
    await pos.addLine(t.id, { menuItemId: 'i-fish', modifierIds: (await dish('i-fish')).groups.filter((g) => g.min).map((g) => g.modifiers[0]!.id), qty: 3 });
    await pos.send(t.id);
    const v = await d.stock();
    expect(v.items.find((i) => i.id === 'st-hammour')).toMatchObject({ onHand: 0, status: 'out' });
    expect(v.dishes.find((x) => x.menuItemId === 'i-fish')).toMatchObject({ portionsLeft: 0, autoSoldOut: true });
    expect((await dish('i-fish')).available).toBe(false);
    await expect(pos.addLine(t.id, { menuItemId: 'i-fish', modifierIds: [], qty: 1 })).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
    await d.stockAdjust('st-hammour', 'receive', 5, 'delivery');
    expect((await dish('i-fish')).available).toBe(true);
  });

  it('a manual sold-out is never switched back on by stock; seeded kibbeh returns when received', async () => {
    resetDb();
    await d.signIn('st-mgr');
    await d.setItemAvailable('i-hummus', false);
    await d.stockAdjust('st-chickpeas', 'receive', 1000, '');
    expect((await dish('i-hummus')).available).toBe(false);
    expect((await dish('i-kibbeh')).available).toBe(false);
    await d.stockAdjust('st-kibbeh', 'receive', 10, '');
    expect((await dish('i-kibbeh')).available).toBe(true);
  });

  it('waste and counts need a reason; counts set the real number; waiters can look but not adjust', async () => {
    resetDb();
    await d.signIn('st-mgr');
    await expect(d.stockAdjust('st-lemons', 'waste', 5, '')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    let v = await d.stockAdjust('st-lemons', 'waste', 5, 'mouldy');
    expect(v.items.find((i) => i.id === 'st-lemons')!.onHand).toBe(45);
    v = await d.stockAdjust('st-lemons', 'count', 40, 'weekly count');
    expect(v.moves[0]).toMatchObject({ kind: 'count', delta: -5 });
    v = await d.setRecipe('i-croissant', [{ stockItemId: 'st-croissant', qty: 1 }, { stockItemId: 'st-milk', qty: 10 }]);
    expect(v.dishes.find((x) => x.menuItemId === 'i-croissant')!.recipe).toHaveLength(2);
    await d.signIn('st-maya');
    await expect(d.stock()).resolves.toBeTruthy();
    await expect(d.stockAdjust('st-lemons', 'receive', 5, '')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
