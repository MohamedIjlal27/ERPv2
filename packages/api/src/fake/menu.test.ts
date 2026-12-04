import { describe, expect, it, vi } from 'vitest';
import { fakeDashboard as d } from './dashboard';
import { fakeApi } from './index';
import { fakeOrders } from './orders';
import { fakeStaff as staffApi } from './staff';
import { fakePosApp as posApp } from './pos';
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

describe('tip pooling', () => {
  it('pooling keeps the total, lowers nobody below zero, and the guest sees who tips go to', async () => {
    resetDb();
    await d.signIn('st-mgr');
    const before = await d.tips('30d');
    const total = before.reduce((s, r) => s + r.tipsMinor, 0);
    expect(total).toBeGreaterThan(0);
    await d.saveTipRules({ mode: 'pooled_equal', weights: { owner: 0, manager: 0, cashier: 0.5, waiter: 1 } });
    const after = await d.tips('30d');
    expect(after.reduce((s, r) => s + r.tipsMinor, 0)).toBe(total);
    expect(after.every((r) => r.tipsMinor >= 0)).toBe(true);
    // everyone active shares; own-table tips still shown beside what they receive
    expect(after.length).toBeGreaterThan(before.length - 1);
    expect(after.reduce((s, r) => s + r.ownTipsMinor, 0)).toBe(total);
    expect((await fakeApi.guestSession('demo-12')).venue.tipMode).toBe('pooled');
    expect((await d.audit())[0]?.action).toBe('tips.rules');
  });
  it('only owner or manager can change the rule; bad rules are refused', async () => {
    resetDb();
    await d.signIn('st-cash');
    await expect(d.saveTipRules({ mode: 'pooled_equal', weights: { owner: 0, manager: 0, cashier: 1, waiter: 1 } })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await d.signIn('st-mgr');
    await expect(d.saveTipRules({ mode: 'pooled_weighted', weights: { owner: 0, manager: 0, cashier: 0, waiter: 0 } })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

describe('receipts and devices', () => {
  it('sends receipts by email or SMS, masks the recipient, and ignores a double click', async () => {
    resetDb();
    await d.signIn('st-cash');
    const [p] = (await d.listPayments({ range: '30d' })).filter((r) => r.status === 'captured');
    const r1 = await d.sendPaymentReceipt(p!.id, 'sms', '050 123 4567');
    expect(r1.to).toBe('+971 ••• ••• 567');
    expect(r1.status).toBe('queued');
    expect((await d.sendPaymentReceipt(p!.id, 'sms', '0501234567')).id).toBe(r1.id);
    await d.sendPaymentReceipt(p!.id, 'email', 'Sara@Example.com');
    expect((await d.receiptDeliveries(p!.id)).map((x) => x.channel).sort()).toEqual(['email', 'sms']);
    await expect(d.sendPaymentReceipt(p!.id, 'email', 'nope')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(d.sendPaymentReceipt('att-missing', 'email', 'a@b.co')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('a new device pairs once with its code; expired or wrong codes are refused', async () => {
    resetDb();
    await d.signIn('st-maya');
    await expect(d.registerDevice('Bar phone', 'softpos_phone')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await d.signIn('st-mgr');
    const dev = await d.registerDevice('Bar phone', 'softpos_phone');
    expect(dev.pairingCode).toMatch(/^\d{6}$/);
    await expect(staffApi.pairDevice('000000', 'android')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const paired = await staffApi.pairDevice(dev.pairingCode!, 'android');
    expect(paired.status).toBe('active');
    expect(paired.pairingCode).toBeNull();
    await expect(staffApi.pairDevice(dev.pairingCode!, 'android')).rejects.toMatchObject({ code: 'NOT_FOUND' }); // one use
    await d.setDeviceStatus(dev.id, 'disabled');
    expect((await d.devices()).find((x) => x.id === dev.id)?.status).toBe('disabled');
    await d.removeDevice(dev.id);
    expect((await d.devices()).some((x) => x.id === dev.id)).toBe(false);
    expect((await d.audit()).map((a) => a.action)).toEqual(expect.arrayContaining(['device.register', 'device.disable', 'device.remove']));
  });
});

describe('credit notes for business invoices', () => {
  const buyer = { legalName: 'Gulf Events FZ-LLC', trn: '100200300400503', street: 'Khalifa Street 12', city: 'Abu Dhabi', emirate: 'AUH' as const };
  it('a credit note follows a real refund and can never exceed it', async () => {
    resetDb();
    // a real, bill-backed payment through the register (seeded history has no bills to invoice)
    posApp.setDeviceVenue('venue-demo');
    await posApp.pinSignIn('2222');
    const t = await posApp.openTicket({ kind: 'dine_in', tableId: 'table-9', guests: 2 });
    const fish = (await fakeApi.getMenu('')).categories.flatMap((c) => c.items).find((i) => i.id === 'i-fish')!;
    const full = await posApp.addLine(t.id, { menuItemId: fish.id, modifierIds: [], qty: 1 });
    await posApp.payCard(t.id, full.totalMinor, 0, 'k-cn-pay', 'approved');
    await d.signIn('st-mgr');
    const p = (await d.listPayments({ range: '30d' })).find((r) => r.status === 'captured' && r.channel === 'pos')!;
    const inv = await d.issueBusinessInvoice(p.id, buyer);
    await expect(d.issueCreditNote(inv.number, 100, 'Dish sent back')).rejects.toMatchObject({ code: 'EXCEEDS_REMAINING' }); // nothing refunded yet
    await d.refund(p.id, 1000, 'Dish sent back', 'k-cn-1');
    await expect(d.issueCreditNote(inv.number, 1001, 'Dish sent back')).rejects.toMatchObject({ code: 'EXCEEDS_REMAINING' });
    const cn = await d.issueCreditNote(inv.number, 1000, 'Dish sent back');
    expect(cn.number).toMatch(/^CN-\d{4}-000001$/);
    expect(cn.xml).toContain('<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>');
    expect(cn.xml).toContain(inv.number);
    await expect(d.issueCreditNote(inv.number, 1, 'Again')).rejects.toMatchObject({ code: 'EXCEEDS_REMAINING' }); // already credited in full
    await d.refund(p.id, 500, 'Second refund', 'k-cn-2');
    expect((await d.issueCreditNote(inv.number, 500, 'Second refund')).number).toMatch(/000002$/);
    expect((await d.creditNotes()).map((c) => c.totalMinor)).toEqual([500, 1000]);
  });
  it('cashiers cannot issue credit notes', async () => {
    resetDb();
    await d.signIn('st-cash');
    await expect(d.issueCreditNote('INV-2027-000001', 100, 'x')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('pickup counters', () => {
  it('counter orders get a daily number and a ready step; table orders stay as they were', async () => {
    resetDb();
    await d.signIn('st-mgr');
    await d.addTable('Pool bar', 'Pool', 'counter');
    const tables = await d.listTables();
    const counter = tables.find((t) => t.label === 'Pool bar')!;
    expect(counter.kind).toBe('counter');
    const g = await fakeApi.guestSession(counter.qrToken);
    expect(g.table.kind).toBe('counter');
    const line = [{ menuItemId: 'i-lemon', modifierIds: [] as string[], qty: 1 }];
    const o1 = await fakeOrders.placeOrder(counter.id, line, 'now', 'k-p1');
    const o2 = await fakeOrders.placeOrder(counter.id, line, 'now', 'k-p2');
    expect([o1.pickupNumber, o2.pickupNumber]).toEqual([1, 2]);
    const tableOrder = await fakeOrders.placeOrder('table-3', line, 'later', 'k-p3');
    expect(tableOrder.pickupNumber).toBeNull();
    await fakeOrders.setOrderStatus(o1.id, 'accepted');
    await fakeOrders.setOrderStatus(o1.id, 'ready');
    expect((await fakeOrders.getOrder(o1.id)).status).toBe('ready');
    await expect(fakeOrders.setOrderStatus(o1.id, 'preparing')).rejects.toMatchObject({ code: 'BILL_NOT_PAYABLE' }); // cannot go backwards
    await fakeOrders.setOrderStatus(o1.id, 'served');
    expect((await fakeOrders.listOrders({ scope: 'active' })).some((o) => o.id === o1.id)).toBe(false);
  });
});
