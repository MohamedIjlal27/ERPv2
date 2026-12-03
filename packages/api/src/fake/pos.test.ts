import { describe, expect, it } from 'vitest';
import { fakeApi } from './index';
import { fakePosApp as pos } from './pos';
import { resetDb } from './store';

const item = (name: string) => async (ticketId: string) => {
  const menu = await fakeApi.getMenu('');
  const it = menu.categories.flatMap((c) => c.items).find((i) => i.name.en === name)!;
  const mods = it.groups.filter((g) => g.min > 0).map((g) => g.modifiers.find((m) => m.available)!.id);
  return { menuItemId: it.id, modifierIds: mods, qty: 1, ticketId };
};

async function start(pin = '4444') {
  resetDb();
  pos.setDeviceVenue('venue-demo');
  return pos.pinSignIn(pin);
}

describe('Halabill POS', () => {
  it('PIN sign-in; wrong PIN refused; PINs are per venue', async () => {
    await start();
    expect(pos.session()?.name).toBe('Maya');
    await expect(pos.pinSignIn('0000')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    pos.setDeviceVenue('venue-marina');
    await expect(pos.pinSignIn('4444')).rejects.toMatchObject({ code: 'FORBIDDEN' }); // Maya doesn't work at Marina
    expect((await pos.pinSignIn('9999')).name).toBe('Zain');
  });

  it('a dine-in ticket is the table bill guests pay by QR', async () => {
    await start();
    const t = await pos.openTicket({ kind: 'dine_in', tableId: 'table-5', guests: 2 });
    const add = await item('Hummus')(t.id);
    const after = await pos.addLine(t.id, add);
    expect(after.totalMinor).toBeGreaterThan(0);
    const g = await fakeApi.guestSession('demo-5');
    const guestBill = await fakeApi.getOpenBill(g.table.id);
    expect(guestBill?.id).toBe(t.id);
    expect(guestBill?.totalMinor).toBe(after.totalMinor);
  });

  it('send routes drinks to the bar and food to the kitchen; course 2 waits until fired', async () => {
    await start();
    const t = await pos.openTicket({ kind: 'dine_in', tableId: 'table-6', guests: 2 });
    await pos.addLine(t.id, await item('Hummus')(t.id));
    await pos.addLine(t.id, await item('Karak tea')(t.id));
    await pos.addLine(t.id, { ...(await item('Grilled hammour')(t.id)), course: 2 });
    const sent = await pos.send(t.id);
    expect(sent.kitchenTickets).toBe(2);
    expect((await pos.kds('kitchen')).active.flatMap((k) => k.items.map((i) => i.name))).toEqual(['Hummus']);
    expect((await pos.kds('bar')).active[0]?.items[0]?.name).toBe('Karak tea');
    expect(sent.ticket.lines.find((l) => l.name === 'Grilled hammour')?.state).toBe('held');
    const fired = await pos.fireCourse(t.id, 2);
    expect(fired.kitchenTickets).toBe(1);
    const k = await pos.kds('kitchen');
    expect(k.allDay.map((a) => a.name).sort()).toEqual(['Grilled hammour', 'Hummus']);
    await pos.bump(k.active[0]!.id);
    expect((await pos.kds('kitchen')).active).toHaveLength(1);
  });

  it('voiding a sent line needs a manager PIN; discounts over 10% too; reasons required', async () => {
    await start('4444'); // waiter
    const t = await pos.openTicket({ kind: 'dine_in', tableId: 'table-8', guests: 1 });
    const t1 = await pos.addLine(t.id, await item('Hummus')(t.id));
    const line = t1.lines.at(-1)!;
    await pos.send(t.id);
    await expect(pos.voidLine(t.id, line.id, 'guest changed mind')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(pos.voidLine(t.id, line.id, 'guest changed mind', '3333')).rejects.toMatchObject({ code: 'FORBIDDEN' }); // cashier can't approve
    await expect(pos.voidLine(t.id, line.id, 'x', '2222')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const v = await pos.voidLine(t.id, line.id, 'guest changed mind', '2222');
    expect(v.lines.find((l) => l.id === line.id)?.state).toBe('void');
    expect(v.totalMinor).toBe(0);
    const t2 = await pos.addLine(t.id, await item('Hummus')(t.id));
    const l2 = t2.lines.at(-1)!;
    await expect(pos.discountLine(t.id, l2.id, { kind: 'pct', value: 1000, reason: 'regular' })).rejects.toMatchObject({ code: 'FORBIDDEN' }); // waiter: none
    const d = await pos.discountLine(t.id, l2.id, { kind: 'comp', value: 0, reason: 'birthday' }, '2222');
    expect(d.lines.find((l) => l.id === l2.id)?.netMinor).toBe(0);
  });

  it('cash needs an open shift; change and the blind count are right', async () => {
    await start('3333'); // cashier
    const t = await pos.openTicket({ kind: 'takeaway', name: 'Ali' });
    const tk = await pos.addLine(t.id, await item('Karak tea')(t.id));
    await expect(pos.payCash(t.id, tk.totalMinor, 5000, 'k1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await pos.openShift(50_000);
    const r = await pos.payCash(t.id, tk.totalMinor, 5000, 'k1');
    expect(r.changeMinor).toBe(5000 - tk.totalMinor);
    expect(r.ticket.status).toBe('paid');
    expect(r.receiptNo).toMatch(/^HLK-/);
    const again = await pos.payCash(t.id, tk.totalMinor, 5000, 'k1'); // retried tap: same payment
    expect(again.receiptNo).toBe(r.receiptNo);
    await expect(pos.cashMove('paid_out', 2000, 'ice delivery')).resolves.toBeTruthy(); // cashier may pay out
    const sh = await pos.currentShift();
    expect(sh?.expectedCashMinor).toBe(50_000 + tk.totalMinor - 2000);
    const closed = await pos.closeShift(50_000 + tk.totalMinor - 2000 - 100);
    expect(closed.varianceMinor).toBe(-100);
    expect(closed.sales.cashMinor).toBe(tk.totalMinor);
  });

  it('card decline leaves the ticket payable; split payments add up', async () => {
    await start('2222');
    const t = await pos.openTicket({ kind: 'dine_in', tableId: 'table-9', guests: 2 });
    const tk = await pos.addLine(t.id, { ...(await item('Grilled hammour')(t.id)), qty: 2 });
    const half = Math.floor(tk.totalMinor / 2);
    const d = await pos.payCard(t.id, half, 0, 'c1', 'declined');
    expect(d.result).toBe('declined');
    expect(d.ticket.remainingMinor).toBe(tk.totalMinor);
    const a = await pos.payCard(t.id, half, 500, 'c2');
    expect(a.ticket.remainingMinor).toBe(tk.totalMinor - half);
    const b = await pos.payCard(t.id, tk.totalMinor - half, 0, 'c3');
    expect(b.ticket.status).toBe('paid');
    expect(b.ticket.payments).toHaveLength(2);
  });

  it('move a ticket to a free table; busy tables refused', async () => {
    await start('2222');
    const t = await pos.openTicket({ kind: 'takeaway', name: 'walk-in' });
    await expect(pos.moveTicket(t.id, 'table-12')).rejects.toMatchObject({ code: 'INVALID_INPUT' }); // table 12 has a bill
    const m = await pos.moveTicket(t.id, 'table-10');
    expect(m.label).toBe('Table 10');
    expect(m.guestPayPath).toBe('/t/demo-10');
  });
});
