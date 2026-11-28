import { describe, expect, it } from 'vitest';
import { fakeDashboard } from './dashboard';
import { fakeStaff as st } from './staff';
import { read, resetDb } from './store';

describe('fake staff terminal flow', () => {
  it('takes a terminal payment against a table bill, idempotently, and notifies', async () => {
    resetDb();
    await fakeDashboard.signIn('st-ravi');
    const { bill } = await st.tableBill('table-12');
    expect(bill).not.toBeNull();
    const a = await st.terminalStart({ tableId: 'table-12', billVersion: bill!.version, mode: 'full', shareMinor: bill!.totalMinor, tipMinor: 2000, idempotencyKey: 'T1' });
    expect(a.status).toBe('pending');
    await st.terminalResult(a.id, 'approved');
    const again = await st.terminalResult(a.id, 'approved');
    expect(again.status).toBe('captured');
    const b = read((db) => Object.values(db.bills).find((x) => x.id === bill!.id)!);
    expect(b.paidMinor).toBe(bill!.totalMinor);
    expect(b.status).toBe('paid');
    const floor = await st.floor();
    expect(floor.find((t) => t.id === 'table-12')?.status).toBe('free');
    const notes = await st.notifications();
    expect(notes[0]?.title).toBe('Table 12 paid');
  });
  it('declined tap releases the hold; standalone amount works', async () => {
    resetDb();
    await fakeDashboard.signIn('st-maya');
    const { bill } = await st.tableBill('table-3');
    const a = await st.terminalStart({ tableId: 'table-3', billVersion: bill!.version, mode: 'full', shareMinor: bill!.totalMinor, tipMinor: 0, idempotencyKey: 'T2' });
    const r = await st.terminalResult(a.id, 'declined');
    expect(r.status).toBe('failed');
    expect(read((db) => db.bills[bill!.id]!.reservedMinor)).toBe(0);
    const s = await st.terminalStart({ tableId: null, billVersion: null, mode: 'standalone', shareMinor: 3500, tipMinor: 0, idempotencyKey: 'T3' });
    expect((await st.terminalResult(s.id, 'approved')).status).toBe('captured');
  });
});
