import { describe, expect, it, vi } from 'vitest';
import { fakeDashboard as d } from './dashboard';
import { fakeApi } from './index';
import { fakeOrders } from './orders';
import { resetDb } from './store';

const draft = {
  name: { en: 'Falafel wrap', ar: 'لفافة فلافل' }, priceMinor: 2600, upsellIds: ['i-lemon'],
  groups: [{ name: { en: 'Sauce' }, min: 1, max: 1, modifiers: [{ name: { en: 'Tahini' }, priceDeltaMinor: 0 }, { name: { en: 'Chilli' }, priceDeltaMinor: 200 }] }],
};

describe('menu manager', () => {
  it('waiters cannot edit the menu; managers create items guests can order', async () => {
    resetDb();
    await d.signIn('st-maya');
    await expect(d.saveMenuItem('c-mezze', draft)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await d.signIn('st-mgr');
    const { id } = await d.saveMenuItem('c-mezze', draft);
    const menu = await fakeApi.getMenu('venue-demo');
    const item = menu.categories.find((c) => c.id === 'c-mezze')!.items.find((i) => i.id === id)!;
    expect(item.name.en).toBe('Falafel wrap');
    expect(item.groups[0]!.modifiers).toHaveLength(2);
    const order = await fakeOrders.placeOrder('table-3', [{ menuItemId: id, modifierIds: [item.groups[0]!.modifiers[1]!.id], qty: 2 }], 'later', 'k-falafel');
    expect(order.lines[0]!.unitPriceMinor).toBe(2800);
    expect((await d.audit())[0]?.action).toBe('menu_item.create');
  });
  it('rejects bad drafts on the server, not just in the form', async () => {
    resetDb();
    await d.signIn('st-mgr');
    await expect(d.saveMenuItem('c-mezze', { ...draft, priceMinor: -5 })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(d.saveMenuItem('c-nope', draft)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('keeps modifier ids when an item is edited', async () => {
    resetDb();
    await d.signIn('st-mgr');
    const before = (await d.menuAdmin()).categories[0]!.items.find((i) => i.id === 'i-shakshuka')!;
    await d.saveMenuItem('c-breakfast', {
      id: 'i-shakshuka', name: before.name, priceMinor: 4500,
      groups: before.groups.map((g) => ({ name: g.name, min: g.min, max: g.max, modifiers: g.modifiers.map((m) => ({ name: m.name, priceDeltaMinor: m.priceDeltaMinor })) })),
    });
    const after = (await d.menuAdmin()).categories[0]!.items.find((i) => i.id === 'i-shakshuka')!;
    expect(after.priceMinor).toBe(4500);
    expect(after.groups.flatMap((g) => g.modifiers.map((m) => m.id))).toEqual(before.groups.flatMap((g) => g.modifiers.map((m) => m.id)));
    expect(after.groups[1]!.modifiers[1]!.available).toBe(false); // avocado stays sold out
  });
  it('category schedules reach guests and block orders outside the window', async () => {
    resetDb();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-07T15:00:00+04:00')); // Monday afternoon
      await d.signIn('st-mgr');
      await d.saveCategory({ id: 'c-breakfast', name: { en: 'Breakfast' }, schedule: [{ days: [0, 1, 2, 3, 4, 5, 6], from: '07:00', to: '11:30' }] });
      const menu = await fakeApi.getMenu('venue-demo');
      expect(menu.categories[0]!.items.find((i) => i.id === 'i-croissant')!.schedule).toHaveLength(1);
      // the brunch board keeps its own Fri/Sat schedule (item wins)
      expect(menu.categories[0]!.items.find((i) => i.id === 'i-brunch')!.schedule![0]!.days).toEqual([5, 6]);
      await expect(fakeOrders.placeOrder('table-3', [{ menuItemId: 'i-croissant', modifierIds: [], qty: 1 }], 'later', 'k-late')).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
      vi.setSystemTime(new Date('2026-12-08T09:00:00+04:00')); // Tuesday morning
      await expect(fakeOrders.placeOrder('table-3', [{ menuItemId: 'i-croissant', modifierIds: [], qty: 1 }], 'later', 'k-early')).resolves.toBeTruthy();
    } finally { vi.useRealTimers(); }
  });
  it('categories: only empty ones can be deleted; order can change', async () => {
    resetDb();
    await d.signIn('st-owner');
    await expect(d.deleteCategory('c-drinks')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const { id } = await d.saveCategory({ name: { en: 'Specials' }, schedule: null });
    await d.moveMenuEntry('category', id, -1);
    const cats = (await d.menuAdmin()).categories.map((c) => c.id);
    expect(cats.indexOf(id)).toBe(cats.length - 2);
    await d.deleteCategory(id);
    expect((await d.menuAdmin()).categories.some((c) => c.id === id)).toBe(false);
  });
  it('deleting an item removes it from other items’ suggestions', async () => {
    resetDb();
    await d.signIn('st-mgr');
    await d.deleteMenuItem('i-lemon');
    const items = (await d.menuAdmin()).categories.flatMap((c) => c.items);
    expect(items.some((i) => i.upsellIds?.includes('i-lemon'))).toBe(false);
  });
  it('branding: accent must keep white text readable; owner or manager only', async () => {
    resetDb();
    await d.signIn('st-maya');
    await expect(d.saveBranding({ accent: '#1d4ed8', tagline: null, coverUrl: null, logoUrl: null })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await d.signIn('st-mgr');
    await expect(d.saveBranding({ accent: '#fde047', tagline: null, coverUrl: null, logoUrl: null })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await d.saveBranding({ accent: '#1D4ED8', tagline: { en: 'Fresh daily' }, coverUrl: 'https://example.com/c.jpg', logoUrl: null });
    const g = await fakeApi.guestSession('demo-12');
    expect(g.venue.branding?.accent).toBe('#1d4ed8');
  });
});
