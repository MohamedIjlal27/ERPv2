import { describe, expect, it } from 'vitest';
import { mapError, rangeToDates, supabaseOpsApi, toDraftJson, toMenu, type SbLike } from './ops';

/** A stand-in client: records rpc calls, answers with canned data, and records PostgREST filters. */
function fakeClient(answers: Record<string, unknown> = {}, fail?: { message: string; details?: string }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const queries: { table: string; select?: string; eq: [string, unknown][] }[] = [];
  const sb: SbLike = {
    rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve(fail ? { data: null, error: fail } : { data: answers[fn] ?? null, error: null }); },
    from: (table: string) => {
      const rec = { table, eq: [] as [string, unknown][] } as (typeof queries)[number];
      queries.push(rec);
      const b: any = {
        select: (s: string) => { rec.select = s; return b; }, eq: (k: string, v: unknown) => { rec.eq.push([k, v]); return b; }, order: () => b,
        update: () => b, single: () => Promise.resolve({ data: answers[table], error: null }), maybeSingle: () => Promise.resolve({ data: answers[table] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => res({ data: answers[table], error: null }),
      };
      return b;
    },
  };
  return { sb, calls, queries };
}

describe('Supabase ops adapter', () => {
  it('maps database errors to the codes the app already knows, with the validation codes from DETAIL', () => {
    const e = mapError({ message: 'INVALID_INPUT', details: 'NAME,PRICE' });
    expect(e.code).toBe('INVALID_INPUT');
    expect(e.detail).toEqual({ errors: ['NAME', 'PRICE'] });
    expect(mapError({ message: 'FORBIDDEN' }).code).toBe('FORBIDDEN');
    expect(mapError({ message: 'permission denied for function x' }).code).toBe('INTERNAL');
    expect(mapError({ message: 'INVALID_INPUT', details: 'Key (x)=(y) already exists' }).detail).toBeUndefined(); // free text is never trusted as codes
  });

  it('menu: draft goes to the function as JSON, ids come back', async () => {
    const { sb, calls } = fakeClient({ menu_save_item: 'item-1' });
    const ops = supabaseOpsApi(sb, () => 'v1');
    const r = await ops.saveMenuItem('cat-1', { name: { en: 'Wrap' }, priceMinor: 2600, schedule: [], groups: [{ name: { en: 'Sauce' }, min: 1, max: 1, modifiers: [{ name: { en: 'Tahini' }, priceDeltaMinor: 0 }] }] });
    expect(r).toEqual({ id: 'item-1' });
    expect(calls[0]).toMatchObject({ fn: 'menu_save_item', args: { p_category: 'cat-1', p_item: null } });
    expect((calls[0]!.args.p_draft as { schedule: unknown }).schedule).toBeNull(); // [] is stored as "always"
    expect(toDraftJson({ name: { en: 'x' }, priceMinor: 1, groups: [] }).upsellIds).toEqual([]);
  });

  it('menu: rows become a Menu with ordered categories, items, groups and options', async () => {
    const rows = [
      { id: 'c2', name_i18n: { en: 'Drinks' }, sort: 2, schedule: [], menu_items: [] },
      { id: 'c1', name_i18n: { en: 'Mains', ar: 'الرئيسية' }, sort: 1, schedule: [{ days: [5], from: '09:00', to: '15:00' }], menu_items: [
        { id: 'i2', name_i18n: { en: 'B' }, desc_i18n: {}, price_minor: '200', sort: 2, available: true, upsell_ids: ['i1'], modifier_groups: [] },
        { id: 'i1', name_i18n: { en: 'A' }, desc_i18n: { en: 'tasty' }, price_minor: 100, sort: 1, available: false, image_path: 'https://x/y.jpg', schedule: null, modifier_groups: [
          { id: 'g1', name_i18n: { en: 'Size' }, min_select: 1, max_select: 1, sort: 1, modifiers: [
            { id: 'm2', name_i18n: { en: 'Large' }, price_delta_minor: 300, available: true, sort: 2 }, { id: 'm1', name_i18n: { en: 'Small' }, price_delta_minor: 0, available: true, sort: 1 }] }] }] },
    ];
    const m = toMenu('v1', rows);
    expect(m.categories.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(m.categories[0]!.schedule).toHaveLength(1);
    expect(m.categories[1]!.schedule).toBeNull();
    expect(m.categories[0]!.items.map((i) => i.id)).toEqual(['i1', 'i2']);
    expect(m.categories[0]!.items[1]!.priceMinor).toBe(200); // bigint arrives as a string from PostgREST
    expect(m.categories[0]!.items[0]!.photoUrl).toBe('https://x/y.jpg');
    expect(m.categories[0]!.items[0]!.groups[0]!.modifiers.map((x) => x.id)).toEqual(['m1', 'm2']);
    const { sb, queries } = fakeClient({ menu_categories: rows });
    return supabaseOpsApi(sb, () => 'venue-9').menuAdmin().then(() => expect(queries[0]!.eq).toEqual([['menus.venue_id', 'venue-9']]));
  });

  it('tips: venue days run from 00:00 Dubai time; rate comes from the base', async () => {
    const { from, to } = rangeToDates('today', new Date('2026-12-07T21:30:00Z')); // 01:30 on the 8th in Dubai
    expect(from).toBe('2026-12-07T20:00:00.000Z'); // 00:00 on the 8th, Dubai
    expect(to).toBe('2026-12-08T20:00:00.000Z');
    expect(rangeToDates('7d', new Date('2026-12-07T12:00:00Z')).from).toBe('2026-11-30T20:00:00.000Z'); // 1 Dec 00:00 in Dubai: seven days ending on the 7th
    const { sb, calls } = fakeClient({ tips_report: [{ staff_id: 's1', name: 'Maya', payments: 3, tips_minor: 700, own_tips_minor: 500, base_minor: 5000 }, { staff_id: null, name: 'Team pool', payments: 0, tips_minor: 40, own_tips_minor: 40, base_minor: 0 }] });
    const rows = await supabaseOpsApi(sb, () => 'v1').tips('7d');
    expect(calls[0]!.args.p_venue).toBe('v1');
    expect(rows[0]).toMatchObject({ tipsMinor: 700, ownTipsMinor: 500, tipRateBp: 1000 });
    expect(rows[1]!.tipRateBp).toBe(0);
  });

  it('tip rules: defaults when none saved; saved through the function', async () => {
    const empty = fakeClient({});
    expect(await supabaseOpsApi(empty.sb, () => 'v1').tipRules()).toEqual({ mode: 'individual', weights: { owner: 0, manager: 0, cashier: 0.5, waiter: 1 } });
    const saved = fakeClient({});
    await supabaseOpsApi(saved.sb, () => 'v1').saveTipRules({ mode: 'pooled_equal', weights: { owner: 0, manager: 0, cashier: 0.5, waiter: 1 } });
    expect(saved.calls[0]).toMatchObject({ fn: 'tip_rules_save', args: { p_venue: 'v1', p_mode: 'pooled_equal' } });
  });

  it('devices: pairing code shown once, a wrong code is "not found", expired codes are hidden', async () => {
    const { sb, calls } = fakeClient({ device_register: [{ id: 'd1', pairing_code: '123456', expires_at: '2026-12-07T10:15:00Z' }] });
    const d = await supabaseOpsApi(sb, () => 'v1').registerDevice(' Terrace phone ', 'softpos_phone');
    expect(d).toMatchObject({ id: 'd1', name: 'Terrace phone', status: 'pairing', pairingCode: '123456' });
    expect(calls[0]!.args).toMatchObject({ p_kind: 'softpos_phone' });
    const wrong = fakeClient({ device_pair: null });
    await expect(supabaseOpsApi(wrong.sb, () => 'v1').pairDevice('000000', 'android')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const old = fakeClient({ terminal_devices: [{ id: 'd2', name: 'Late', kind: 'softpos_phone', platform: null, status: 'pairing', pairing_code: '654321', pairing_expires_at: '2020-01-01T00:00:00Z', created_at: '2020-01-01T00:00:00Z' }] });
    expect((await supabaseOpsApi(old.sb, () => 'v1').devices())[0]!.pairingCode).toBeNull();
    const refused = fakeClient({}, { message: 'FORBIDDEN' });
    await expect(supabaseOpsApi(refused.sb, () => 'v1').removeDevice('d1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('receipts: the log shows who sent it and a masked address, never the full one', async () => {
    const { sb, calls } = fakeClient({
      receipt_queue: 'r1',
      receipt_deliveries: { id: 'r1', created_at: '2026-12-07T10:00:00Z', channel: 'sms', to_masked: '+971 ••• ••• 567', status: 'queued', staff_members: { display_name: 'Aisha' } },
    });
    const r = await supabaseOpsApi(sb, () => 'v1').sendPaymentReceipt('pay-1', 'sms', '050 123 4567');
    expect(calls[0]).toMatchObject({ fn: 'receipt_queue', args: { p_attempt: 'pay-1', p_channel: 'sms' } });
    expect(r).toEqual({ id: 'r1', at: '2026-12-07T10:00:00Z', channel: 'sms', to: '+971 ••• ••• 567', by: 'Aisha', status: 'queued' });
  });
});
