import { describe, expect, it } from 'vitest';
import { assignOwner, findAccountDuplicates, findPersonDuplicates, normalizeName, normalizePhone, planConversion, websiteDomain, type ConvertOptions } from './leads';
import { DEFAULT_STAGES, daysInStage, expectedRevenue, isStuck, moveStage, pipelineTotals, type StageDef } from './pipeline';
import { canMoveQuote, isExpired, quoteEditable, quoteNumber, quoteTotals, validateQuote } from './quote';
import type { AssignmentRule, Lead, Opportunity } from './records';

const lead = (o: Partial<Lead> = {}): Lead => ({
  id: 'l1', company_id: 'c1', owner_id: 'u1', created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z', custom: {}, version: 1,
  first_name: 'Sara', last_name: 'Al Mansoori', company_name: 'Gulf Trading LLC', title: 'Buyer', email: 'sara@gulftrading.ae', phone: '050 123 4567', mobile: '',
  source: 'web', status: 'new', rating: null, industry: 'Retail', employees: 40, annual_revenue: 500_000_00, country: 'AE', city: 'Dubai', description: '', score: null,
  do_not_call: false, email_opt_out: false, converted_at: null, converted_account_id: null, converted_contact_id: null, converted_opportunity_id: null, ...o,
});

describe('duplicate detection', () => {
  it('normalises phones in every UAE form', () => {
    for (const p of ['050 123 4567', '0501234567', '+971 50 123 4567', '00971501234567', '٠٥٠١٢٣٤٥٦٧']) expect(normalizePhone(p)).toBe('501234567');
    expect(normalizePhone('12')).toBe('');
  });
  it('normalises company names (suffixes, case, Arabic letter variants)', () => {
    expect(normalizeName('Gulf Trading L.L.C.')).toBe('gulf');
    expect(normalizeName('GULF  trading llc')).toBe(normalizeName('Gulf Trading'));
    expect(normalizeName('أحمد')).toBe(normalizeName('احمد'));
    expect(websiteDomain('https://www.Gulf.ae/about')).toBe('gulf.ae');
    expect(websiteDomain('not a url')).toBe('');
  });
  it('people: email is certain, phone is very likely, same name at the same company is likely, same name alone is not enough', () => {
    const base = { id: 'x', first_name: 'Sara', last_name: 'Al Mansoori', email: 'SARA@gulftrading.ae', phone: '', mobile: '0501234567', company_name: 'Gulf Trading' };
    const ex = [
      { id: 'a', first_name: 'S', last_name: 'M', email: 'sara@gulftrading.ae', phone: '', mobile: '', company_name: '' },
      { id: 'b', first_name: 'Other', last_name: 'Person', email: '', phone: '+971501234567', mobile: '', company_name: '' },
      { id: 'c', first_name: 'Sara', last_name: 'Al Mansoori', email: 'x@y.com', phone: '', mobile: '', company_name: 'Gulf Trading LLC' },
      { id: 'd', first_name: 'Sara', last_name: 'Al Mansoori', email: 'q@z.com', phone: '', mobile: '', company_name: 'Different Co' },
      { id: 'e', first_name: 'Nobody', last_name: 'Else', email: 'n@n.com', phone: '', mobile: '', company_name: '' },
    ];
    const r = findPersonDuplicates(base, ex);
    expect(r.map((m) => [m.id, m.score])).toEqual([['a', 100], ['b', 90], ['c', 80]]);
    expect(r[0]!.reasons).toEqual(['email']);
    expect(findPersonDuplicates({ ...base, id: 'a' }, [ex[0]!]).length).toBe(0); // never matches itself
  });
  it('accounts: same name, same domain, or near-identical names', () => {
    const ex = [{ id: 'a', name: 'Gulf Trading LLC', website: 'gulf.ae' }, { id: 'b', name: 'Different', website: 'www.gulf.ae' }, { id: 'c', name: 'Gulf Trading Group Ltd', website: '' }, { id: 'd', name: 'Zed', website: '' }];
    const r = findAccountDuplicates({ name: 'gulf trading', website: 'https://gulf.ae', email: '' }, ex);
    expect(r.map((m) => m.id)).toEqual(['a', 'c', 'b'].filter((x) => r.some((m) => m.id === x)));
    expect(r.find((m) => m.id === 'a')!.score).toBe(100);
    expect(r.find((m) => m.id === 'b')!.reasons).toEqual(['domain']);
    expect(findAccountDuplicates({ name: 'X', website: '', email: 'a@gmail.com' }, [{ id: 'g', name: 'Y', website: 'gmail.com' }])).toEqual([]); // free mail never counts as a company domain
  });
});

describe('lead conversion plan', () => {
  const opts: ConvertOptions = { createOpportunity: true, opportunityName: 'Gulf Trading: first order', ownerId: 'u1' };
  it('builds account, contact and opportunity from the lead', () => {
    const r = planConversion(lead(), opts, [], []);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.createAccount?.name).toBe('Gulf Trading LLC');
      expect(r.plan.createContact?.email).toBe('sara@gulftrading.ae');
      expect(r.plan.createOpportunity).toEqual({ name: 'Gulf Trading: first order', lead_source: 'web' });
    }
  });
  it('reuses an existing account or contact instead of creating duplicates', () => {
    const r = planConversion(lead(), { ...opts, accountId: 'a1', contactId: 'k1' }, [{ id: 'a1' }], [{ id: 'k1' }]);
    expect(r.ok && r.plan.createAccount === null && r.plan.createContact === null).toBe(true);
  });
  it('refuses: second conversion, missing names, unknown ids, unnamed opportunity', () => {
    const err = (l: Lead, o = opts, a: { id: string }[] = [], c: { id: string }[] = []) => { const r = planConversion(l, o, a, c); return r.ok ? 'ok' : r.error; };
    expect(err(lead({ converted_at: '2026-12-02T00:00:00Z', status: 'converted' }))).toBe('ALREADY_CONVERTED');
    expect(err(lead({ last_name: ' ' }))).toBe('MISSING_LAST_NAME');
    expect(err(lead({ company_name: '' }))).toBe('MISSING_COMPANY');
    expect(err(lead({ company_name: '' }), { ...opts, accountId: 'a9' }, [{ id: 'a9' }])).toBe('ok'); // existing account makes company optional
    expect(err(lead(), { ...opts, accountId: 'nope' })).toBe('ACCOUNT_NOT_FOUND');
    expect(err(lead(), { ...opts, contactId: 'nope' })).toBe('CONTACT_NOT_FOUND');
    expect(err(lead(), { ...opts, opportunityName: ' ' })).toBe('OPPORTUNITY_NAME_REQUIRED');
    expect(err(lead(), { createOpportunity: false, ownerId: 'u1' })).toBe('ok');
  });
});

describe('assignment rules', () => {
  const rules: AssignmentRule[] = [
    { id: 'r1', company_id: 'c', position: 1, field: 'source', equals: 'Referral', owner_ids: ['u-senior'], active: true },
    { id: 'r2', company_id: 'c', position: 2, field: 'city', equals: 'Abu Dhabi', owner_ids: ['u-ad1', 'u-ad2'], active: true },
    { id: 'r3', company_id: 'c', position: 3, field: '*', equals: '', owner_ids: ['u-a', 'u-b', 'u-c'], active: true },
    { id: 'r4', company_id: 'c', position: 0, field: 'source', equals: 'web', owner_ids: ['u-off'], active: false },
  ];
  it('first matching active rule wins and round-robins its list; the inactive rule is skipped', () => {
    let c: Record<string, number> = {};
    const next = (l: Partial<Lead>) => { const r = assignOwner(rules, lead(l), c, 'fallback'); c = r.counters; return r.ownerId; };
    expect(next({ source: 'Referral' })).toBe('u-senior');
    expect([next({ city: 'Abu Dhabi', source: 'web' }), next({ city: 'Abu Dhabi', source: 'web' }), next({ city: 'Abu Dhabi', source: 'web' })]).toEqual(['u-ad1', 'u-ad2', 'u-ad1']);
    expect([next({ city: 'Dubai' }), next({ city: 'Dubai' }), next({ city: 'Dubai' }), next({ city: 'Dubai' })]).toEqual(['u-a', 'u-b', 'u-c', 'u-a']);
  });
  it('falls back when no rule matches', () => {
    expect(assignOwner([], lead(), {}, 'creator').ownerId).toBe('creator');
    expect(assignOwner([rules[0]!], lead({ source: 'web' }), {}, null).ownerId).toBeNull();
  });
});

const stages: StageDef[] = DEFAULT_STAGES.map((s, i) => ({ ...s, id: `s${i + 1}` }));
const opp = (o: Partial<Opportunity> = {}): Opportunity => ({
  id: 'o1', company_id: 'c1', owner_id: 'u1', created_at: '', updated_at: '', custom: {}, version: 3, account_id: 'a1', primary_contact_id: null, name: 'Deal', stage_id: 's1',
  amount: 100_000_00, expected_revenue: 10_000_00, close_date: '2026-12-31', probability: 10, forecast_category: 'pipeline', type: 'new', lead_source: 'web', next_step: '',
  is_closed: false, is_won: false, lost_reason: '', last_stage_change_at: '2026-12-01T08:00:00Z', price_list_id: null, synced_quote_id: null, ...o,
});
const NOW = new Date('2026-12-10T10:00:00Z');

describe('pipeline moves', () => {
  it('moving forward sets probability, forecast category and expected revenue, and writes history', () => {
    const r = moveStage(opp(), 's4', stages, 3, undefined, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.result.patch).toMatchObject({ stage_id: 's4', probability: 75, forecast_category: 'commit', is_closed: false, expected_revenue: 75_000_00, version: 4, lost_reason: '' });
      expect(r.result.history).toEqual({ from_stage_id: 's1', to_stage_id: 's4', amount: 100_000_00, close_date: '2026-12-31' });
    }
  });
  it('two people dragging the same card: the second one is refused, not overwritten', () => {
    const first = moveStage(opp(), 's2', stages, 3, undefined, NOW);
    expect(first.ok).toBe(true);
    const second = moveStage(opp(), 's3', stages, 3 /* read before the first move */, undefined, NOW);
    // the stored record now has version 4; the second client still sends 3
    const stored = first.ok ? opp({ ...first.result.patch }) : opp();
    expect(moveStage(stored, 's3', stages, 3, undefined, NOW)).toEqual({ ok: false, error: 'STALE_VERSION' });
    expect(second.ok).toBe(true); // against the old copy it would have worked: that is the lost-update the version check prevents
  });
  it('closing sets the close date to today; lost needs a reason; re-opening clears it', () => {
    const won = moveStage(opp({ stage_id: 's4' }), 's5', stages, 3, undefined, NOW);
    expect(won.ok && won.result.patch).toMatchObject({ is_closed: true, is_won: true, probability: 100, forecast_category: 'closed', close_date: '2026-12-10' });
    expect(moveStage(opp(), 's6', stages, 3, ' ', NOW)).toEqual({ ok: false, error: 'LOST_REASON_REQUIRED' });
    const lost = moveStage(opp(), 's6', stages, 3, 'Chose a competitor', NOW);
    expect(lost.ok && lost.result.patch).toMatchObject({ is_closed: true, is_won: false, probability: 0, lost_reason: 'Chose a competitor', expected_revenue: 0 });
    const reopened = moveStage(opp({ stage_id: 's6', is_closed: true, lost_reason: 'x', probability: 0 }), 's2', stages, 3, undefined, NOW);
    expect(reopened.ok && reopened.result.patch).toMatchObject({ is_closed: false, lost_reason: '', probability: 25 });
  });
  it('refuses unknown stages and no-op moves', () => {
    expect(moveStage(opp(), 'nope', stages, 3, undefined, NOW)).toEqual({ ok: false, error: 'UNKNOWN_STAGE' });
    expect(moveStage(opp(), 's1', stages, 3, undefined, NOW)).toEqual({ ok: false, error: 'SAME_STAGE' });
  });
  it('ageing, stuck deals and column totals', () => {
    expect(daysInStage(opp(), NOW)).toBe(9);
    expect(isStuck(opp(), NOW, 7)).toBe(true);
    expect(isStuck(opp(), NOW, 14)).toBe(false);
    expect(isStuck(opp({ is_closed: true }), NOW, 1)).toBe(false);
    expect(expectedRevenue(33_333, 25)).toBe(8_333); // 8333.25
    const t = pipelineTotals([opp(), opp({ id: 'o2', amount: 50_000_00 }), opp({ id: 'o3', stage_id: 's3', amount: 20_000_00 })], stages);
    expect(t[0]).toEqual({ stage_id: 's1', count: 2, amount: 150_000_00, weighted: 15_000_00 });
    expect(t[2]).toEqual({ stage_id: 's3', count: 1, amount: 20_000_00, weighted: 10_000_00 });
    expect(t.map((x) => x.stage_id)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6']);
  });
});

describe('quote totals (VAT 5%, half-even)', () => {
  it('simple quote: 2 x 100.00 less 10% line discount, 5% VAT', () => {
    const t = quoteTotals({ lines: [{ qty: 2, unit_price: 100_00, discount_bp: 1000 }], discount_bp: 0, shipping_fils: 0 });
    expect(t).toMatchObject({ subtotal: 180_00, discount_total: 0, net: 180_00, vat: 9_00, grand_total: 189_00 });
  });
  it('order discount then shipping, VAT on the net', () => {
    const t = quoteTotals({ lines: [{ qty: 1, unit_price: 1000_00, discount_bp: 0 }, { qty: 3, unit_price: 50_00, discount_bp: 0 }], discount_bp: 500, shipping_fils: 25_00 });
    expect(t.subtotal).toBe(1150_00);
    expect(t.discount_total).toBe(57_50);
    expect(t.net).toBe(1150_00 - 57_50 + 25_00);
    expect(t.vat).toBe(Math.round(t.net * 0.05));
    expect(t.grand_total).toBe(t.net + t.vat);
  });
  it('rounds half to even at the fil and the parts always add up', () => {
    expect(quoteTotals({ lines: [{ qty: 1, unit_price: 10_50, discount_bp: 0 }], discount_bp: 0, shipping_fils: 0 }).vat).toBe(52); // 52.5 -> 52
    expect(quoteTotals({ lines: [{ qty: 1, unit_price: 10_70, discount_bp: 0 }], discount_bp: 0, shipping_fils: 0 }).vat).toBe(54); // 53.5 -> 54
    for (const price of [1, 7, 99, 1234, 99_999]) for (const qty of [1, 3, 17]) {
      const t = quoteTotals({ lines: [{ qty, unit_price: price, discount_bp: 333 }], discount_bp: 777, shipping_fils: 13 });
      expect(t.grand_total).toBe(t.net + t.vat);
      expect(t.net).toBe(t.subtotal - t.discount_total + t.shipping);
      expect(t.line_nets.reduce((a, b) => a + b, 0)).toBe(t.subtotal);
    }
  });
  it('validates input', () => {
    expect(validateQuote({ lines: [], discount_bp: 0, shipping_fils: 0 })).toEqual(['NO_LINES']);
    expect(validateQuote({ lines: [{ qty: 0, unit_price: -1, discount_bp: 10_001 }], discount_bp: -1, shipping_fils: 1.5 }).sort()).toEqual(['BAD_DISCOUNT', 'BAD_PRICE', 'BAD_QTY', 'BAD_SHIPPING']);
    expect(validateQuote({ lines: [{ qty: 1, unit_price: 0, discount_bp: 10_000 }], discount_bp: 0, shipping_fils: 0 })).toEqual([]);
  });
  it('status rules, locking, expiry and numbering', () => {
    expect(canMoveQuote('draft', 'sent')).toBe(true);
    expect(canMoveQuote('draft', 'accepted')).toBe(false);
    expect(canMoveQuote('accepted', 'draft')).toBe(false);
    expect(quoteEditable('draft')).toBe(true);
    expect(quoteEditable('sent')).toBe(false);
    expect(quoteEditable('accepted')).toBe(false);
    expect(isExpired('2026-12-01', '2026-12-10', 'sent')).toBe(true);
    expect(isExpired('2026-12-01', '2026-12-10', 'accepted')).toBe(false);
    expect(quoteNumber(2026, 42)).toBe('Q-2026-000042');
  });
});
