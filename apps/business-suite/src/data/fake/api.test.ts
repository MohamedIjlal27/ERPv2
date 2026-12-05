import { beforeEach, describe, expect, it } from 'vitest';
import { dubaiDate, quarterOf } from '@kit/dates';
import { ApiError } from '../types';
import { fakeApi as api, resetDb, setLlm } from './index';
import { fakeLlm } from '@/core/scoring';

const as = (id: string) => api.signIn(id);
const code = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return e instanceof ApiError ? e.code : `other:${String(e)}`; } };
const detail = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return e instanceof ApiError ? (e.detail ?? e.code) : 'other'; } };
beforeEach(() => { resetDb(); setLlm(fakeLlm); });

describe('sessions and visibility', () => {
  it('nothing works signed out', async () => {
    expect(api.session()).toBeNull();
    expect(await code(api.list('lead'))).toBe('FORBIDDEN');
  });
  it('a rep sees their own records; a manager sees the team; peers and other branches are private', async () => {
    await as('u-maya'); const maya = (await api.list('lead')).map((r) => r.owner_id);
    expect(maya.length).toBeGreaterThan(0); expect(new Set(maya)).toEqual(new Set(['u-maya']));
    await as('u-karim'); const karim = new Set((await api.list('lead')).map((r) => r.owner_id));
    expect(karim).toEqual(new Set(['u-maya', 'u-omar', 'u-karim']));
    await as('u-layla'); expect(new Set((await api.list('lead')).map((r) => r.owner_id))).toEqual(new Set(['u-layla']));
    await as('u-hamad'); expect((await api.list('lead')).length).toBe(8);
    await as('u-sana'); expect((await api.list('lead')).length).toBe(8); // read-only with view_all
  });
  it('reading an invisible record is NOT_FOUND, not FORBIDDEN (no existence leak)', async () => {
    await as('u-maya'); expect(await code(api.get('lead', 'ld-3'))).toBe('NOT_FOUND');
  });
  it('field-level security: read-only users see no money fields; reps and managers do', async () => {
    await as('u-sana'); const lead = await api.get('lead', 'ld-1');
    expect('annual_revenue' in lead).toBe(false); expect('rating' in lead).toBe(false); expect(lead.last_name).toBe('Al Mansoori');
    const opp = await api.get('opportunity', 'op-1'); expect('amount' in opp).toBe(false); expect('expected_revenue' in opp).toBe(false);
    const q = await api.get('quote', 'qt-1'); expect('grand_total' in q).toBe(false); expect('net' in q).toBe(false);
    expect((await api.quoteLines('qt-1')).every((l) => l.unit_price === undefined)).toBe(true);
    await as('u-maya'); expect((await api.get('opportunity', 'op-1')).amount).toBe(480_000_00);
    expect('cost' in (await api.get('product', 'pr-1'))).toBe(false); // reps never see product cost
    await as('u-karim'); expect((await api.get('product', 'pr-1')).cost).toBe(52_000_00);
  });
  it('sensitive custom fields are hidden from users without the grant and absent from the field list', async () => {
    await as('u-karim'); await api.update('lead', 'ld-6', { custom: { budget_aed: 5_000_000 } }, 1).catch(() => undefined);
    await as('u-noura'); await api.update('lead', 'ld-6', { custom: { budget_aed: 5_000_000 } }, 1);
    expect((await api.get('lead', 'ld-6')).custom.budget_aed).toBe(5_000_000);
    await as('u-sana'); expect((await api.get('lead', 'ld-6')).custom).toEqual({});
    expect((await api.customFields('lead')).some((d) => d.key === 'budget_aed')).toBe(false);
  });
});

describe('writes', () => {
  it('creates with the owner set, audits it, and refuses what the role cannot do', async () => {
    await as('u-sana'); expect(await code(api.create('lead', { last_name: 'X' }))).toBe('FORBIDDEN');
    await as('u-maya');
    const lid = await api.create('lead', { last_name: 'Nasser', company_name: 'Nasser Co', email: 'n@nasser.example' });
    expect((await api.get('lead', lid)).owner_id).toBe('u-maya');
    await as('u-noura'); expect((await api.audit({ object: 'lead', recordId: lid }))[0]).toMatchObject({ action: 'create', actorId: 'u-maya' });
  });
  it('rejects unknown and protected fields instead of ignoring them', async () => {
    await as('u-maya');
    expect(await detail(api.update('lead', 'ld-1', { company_id: 'x' }, 1))).toBe('protected:company_id');
    expect(await detail(api.update('lead', 'ld-1', { converted_at: '2020-01-01' }, 1))).toBe('protected:converted_at');
    expect(await detail(api.update('lead', 'ld-1', { status: 'converted' }, 1))).toBe('protected:status');
    expect(await detail(api.update('lead', 'ld-1', { bogus: 1 }, 1))).toBe('unknown:bogus');
    expect(await detail(api.update('opportunity', 'op-1', { stage_id: 'st-1' }, 1))).toBe('protected:stage_id');
  });
  it('stale versions are refused; a good edit bumps the version and the audit shows only what changed', async () => {
    await as('u-maya');
    expect(await code(api.update('lead', 'ld-1', { title: 'CFO' }, 99))).toBe('STALE_VERSION');
    expect(await api.update('lead', 'ld-1', { title: 'CFO' }, 1)).toBe(2);
    expect(await code(api.update('lead', 'ld-1', { title: 'COO' }, 1))).toBe('STALE_VERSION');
    await as('u-noura'); const e = (await api.audit({ object: 'lead', recordId: 'ld-1' }))[0]!;
    expect(e.after).toEqual({ title: 'CFO' }); expect(e.before).toEqual({ title: 'Procurement lead' });
  });
  it('a peer cannot edit or delete; field security blocks writing hidden fields', async () => {
    await as('u-omar'); expect(await code(api.update('lead', 'ld-1', { title: 'x' }, 1))).toBe('NOT_FOUND'.replace('NOT_FOUND', 'FORBIDDEN'));
    await as('u-maya'); expect(await code(api.remove('lead', 'ld-1'))).toBe('FORBIDDEN'); // reps have no delete permission
    await as('u-karim'); expect(await code(api.remove('lead', 'ld-1'))).toBe('ok');
    expect(await code(api.get('lead', 'ld-1'))).toBe('NOT_FOUND');
  });
  it('custom fields are validated and picklist values enforced', async () => {
    await as('u-maya');
    expect(await detail(api.update('account', 'ac-1', { custom: { tier: 'platinum' } }, 1))).toBe('tier:NOT_IN_OPTIONS');
    expect(await detail(api.update('account', 'ac-1', { custom: { nope: 1 } }, 1))).toBe('nope:UNKNOWN_FIELD');
    await api.update('account', 'ac-1', { custom: { tier: 'silver' } }, 1);
    expect((await api.get('account', 'ac-1')).custom.tier).toBe('silver');
  });
  it('only admins can add custom fields; types cannot change once data exists', async () => {
    await as('u-karim'); expect(await code(api.saveCustomField({ object: 'account', key: 'seats', label: { en: 'Seats', ar: 'مقاعد' }, type: 'number', required: false, sensitive: false }))).toBe('FORBIDDEN');
    await as('u-noura');
    await api.saveCustomField({ object: 'account', key: 'seats', label: { en: 'Seats', ar: 'مقاعد' }, type: 'number', required: false, sensitive: false });
    expect(await code(api.saveCustomField({ object: 'account', key: 'owner_id', label: { en: 'x', ar: 'x' }, type: 'text', required: false, sensitive: false }))).toBe('INVALID_INPUT');
    const tier = (await api.customFields('account')).find((d) => d.key === 'tier')!;
    expect(await code(api.saveCustomField({ ...tier, type: 'date' }))).toBe('FIELD_IN_USE');
    expect(await code(api.deleteCustomField(tier.id))).toBe('FIELD_IN_USE');
  });
});

describe('lead conversion', () => {
  it('creates account, contact and opportunity once; history follows the person', async () => {
    await as('u-maya');
    await api.logActivity({ kind: 'call', subject: 'Call Ahmed', related_type: 'lead', related_id: 'ld-2' });
    const r = await api.convertLead('ld-2', { createOpportunity: true, opportunityName: 'Falcon first order', ownerId: 'u-maya' });
    expect((await api.get('lead', 'ld-2')).status).toBe('converted');
    expect((await api.get('account', r.account_id)).name).toBe('Falcon Logistics LLC');
    expect((await api.get('contact', r.contact_id)).last_name).toBe('Al Ali');
    const opp = await api.get('opportunity', r.opportunity_id!); expect(opp.stage_id).toBe('st-1'); expect(opp.probability).toBe(10);
    expect((await api.timeline('contact', r.contact_id)).activities.map((a) => a.subject)).toContain('Call Ahmed');
    expect(await code(api.convertLead('ld-2', { createOpportunity: false, ownerId: 'u-maya' }))).toBe('ALREADY_CONVERTED');
    await as('u-noura'); expect((await api.audit({ object: 'lead', recordId: 'ld-2' })).some((a) => a.action === 'convert')).toBe(true);
  });
  it('a peer cannot convert; a refused conversion creates nothing', async () => {
    await as('u-omar'); expect(await code(api.convertLead('ld-1', { createOpportunity: false, ownerId: 'u-omar' }))).toBe('FORBIDDEN');
    await as('u-maya'); const before = (await api.list('account')).length;
    expect(await code(api.convertLead('ld-1', { createOpportunity: true, opportunityName: ' ', ownerId: 'u-maya' }))).toBe('OPPORTUNITY_NAME_REQUIRED');
    expect((await api.list('account')).length).toBe(before);
  });
  it('finds duplicates by email and phone before a lead is created', async () => {
    await as('u-maya');
    const d = await api.duplicates('lead', { first_name: 'S', last_name: 'M', email: 'SARA@desertrose.example', phone: '', mobile: '' });
    expect(d[0]).toMatchObject({ id: 'ld-1', score: 100 });
    expect((await api.duplicates('lead', { first_name: 'X', last_name: 'Y', email: '', phone: '+971 50 000 0101', mobile: '' }))[0]).toMatchObject({ id: 'ld-1', score: 90 });
  });
});

describe('pipeline', () => {
  it('moves a deal, recalculates probability and forecast category, and records history', async () => {
    await as('u-maya'); const o = await api.get('opportunity', 'op-2');
    const moved = await api.moveStage('op-2', 'st-4', o.version);
    expect(moved).toMatchObject({ probability: 75, forecast_category: 'commit', version: o.version + 1 });
    expect((await api.timeline('opportunity', 'op-2')).history.length).toBe(2);
  });
  it('two people dragging the same card: the second is refused', async () => {
    await as('u-karim'); const o = await api.get('opportunity', 'op-2');
    await api.moveStage('op-2', 'st-4', o.version);
    expect(await code(api.moveStage('op-2', 'st-3', o.version))).toBe('STALE_VERSION');
  });
  it('closing lost needs a reason; won sets close date to today and the amount survives', async () => {
    await as('u-maya'); const o = await api.get('opportunity', 'op-2');
    expect(await code(api.moveStage('op-2', 'st-6', o.version, ''))).toBe('LOST_REASON_REQUIRED');
    const won = await api.moveStage('op-2', 'st-5', o.version);
    expect(won.close_date).toBe(dubaiDate()); expect(won.is_won).toBe(true); expect(won.amount).toBe(210_000_00);
  });
  it('a peer cannot move another rep\'s deal', async () => {
    await as('u-omar'); expect(await code(api.moveStage('op-2', 'st-3', 1))).toBe('NOT_FOUND'.replace('NOT_FOUND', 'FORBIDDEN'));
  });
});

describe('quotes', () => {
  it('totals are computed by the server, VAT 5% half-even, and a sent quote is locked', async () => {
    await as('u-maya');
    const qid = await api.saveQuote(null, { opportunity_id: 'op-3'.replace('op-3', 'op-1'), discount_bp: 0, shipping_fils: 0, lines: [{ description: 'x', qty: 1, unit_price: 1050, discount_bp: 0 }] });
    expect((await api.get('quote', qid)).vat).toBe(52);
    const v = (await api.get('quote', qid)).version;
    await api.saveQuote(qid, { discount_bp: 500, shipping_fils: 2500, lines: [{ description: 'a', qty: 1, unit_price: 100_000, discount_bp: 0 }, { description: 'b', qty: 3, unit_price: 5000, discount_bp: 0 }] }, v);
    expect((await api.get('quote', qid))).toMatchObject({ subtotal: 115_000, discount_total: 5750, net: 111_750, vat: 5588, grand_total: 117_338 });
    const v2 = (await api.get('quote', qid)).version;
    await api.setQuoteStatus(qid, 'sent', v2);
    expect(await code(api.saveQuote(qid, { discount_bp: 0, shipping_fils: 0, lines: [{ description: 'a', qty: 1, unit_price: 1, discount_bp: 0 }] }, v2 + 1))).toBe('QUOTE_LOCKED');
    expect(await code(api.setQuoteStatus(qid, 'draft', v2 + 1)) ).toBe('ok');
  });
  it('accepting a quote sets the opportunity amount to its net and links it', async () => {
    await as('u-maya'); const q = await api.get('quote', 'qt-1');
    await api.setQuoteStatus('qt-1', 'accepted', q.version);
    const o = await api.get('opportunity', 'op-1'); expect(o.amount).toBe(q.net); expect(o.synced_quote_id).toBe('qt-1');
    expect(await code(api.setQuoteStatus('qt-1', 'draft', q.version + 1))).toBe('BAD_TRANSITION');
  });
  it('refuses bad input', async () => {
    await as('u-maya');
    expect(await code(api.saveQuote(null, { opportunity_id: 'op-1', discount_bp: 0, shipping_fils: 0, lines: [] }))).toBe('NO_LINES');
    expect(await code(api.saveQuote(null, { opportunity_id: 'op-1', discount_bp: 0, shipping_fils: 0, lines: [{ description: '', qty: 0, unit_price: 1, discount_bp: 0 }] }))).toBe('BAD_QTY');
    await as('u-omar'); expect(await code(api.saveQuote(null, { opportunity_id: 'op-1', discount_bp: 0, shipping_fils: 0, lines: [{ description: '', qty: 1, unit_price: 1, discount_bp: 0 }] }))).toBe('NOT_FOUND');
  });
});

describe('forecast and reports', () => {
  it('rolls up through the hierarchy and refuses users who cannot see amounts', async () => {
    const period = quarterOf(dubaiDate());
    await as('u-hamad'); const rows = await api.forecast(period);
    const ceo = rows.find((r) => r.user_id === 'u-hamad')!;
    expect(ceo.team.closed + ceo.team.commit + ceo.team.best_case + ceo.team.pipeline).toBeGreaterThan(0);
    await as('u-maya'); expect((await api.forecast(period)).map((r) => r.user_id)).toEqual(['u-maya']);
    await as('u-sana'); expect(await code(api.forecast(period))).toBe('FORBIDDEN_FIELD');
    await as('u-maya'); expect(await code(api.forecast('nonsense'))).toBe('INVALID_PERIOD');
  });
  it('reports run on what the caller can see and refuse hidden or unknown fields', async () => {
    await as('u-maya');
    const mine = await api.runReport({ object: 'lead', columns: ['last_name'], filters: [] });
    expect(mine.total).toBe((await api.list('lead')).length);
    expect(await code(api.runReport({ object: 'lead', columns: ['password'], filters: [] }))).toBe('UNKNOWN_FIELD');
    await as('u-sana');
    expect(await code(api.runReport({ object: 'lead', columns: ['annual_revenue'], filters: [] }))).toBe('FIELD_NOT_ALLOWED');
    expect(await code(api.runReport({ object: 'opportunity', columns: ['name'], filters: [{ field: 'amount', op: 'gt', value: 1 }] }))).toBe('FIELD_NOT_ALLOWED');
    expect((await api.runReport({ object: 'opportunity', columns: [], filters: [], group_by: 'stage_id', aggregate: { fn: 'count' } })).groups.length).toBeGreaterThan(0);
  });
  it('the saved dashboard reports only use allowed fields for the viewer', async () => {
    await as('u-sana');
    expect(await code(api.runReport((await api.reports())[0]!.definition))).toBe('FIELD_NOT_ALLOWED'); // pipeline-by-stage sums amount
    expect(await code(api.runReport((await api.reports())[1]!.definition))).toBe('ok'); // leads by source does not
  });
});

describe('import and export', () => {
  it('dry run, then commit creates only the valid rows; the audit log records the import', async () => {
    await as('u-maya');
    const csv = 'Last name,Company,Email\nOmari,Omari Co,omari@omari.example\n,No Name,\nDup,Dup Co,sara@desertrose.example\n';
    const v = await api.importValidate('lead', csv);
    expect(v.report.valid.length).toBe(1); expect(v.report.errors.map((e) => e.code).sort()).toEqual(['DUPLICATE_EXISTING', 'REQUIRED']);
    const before = (await api.list('lead')).length;
    expect(await api.importCommit('lead', csv, v.mapping)).toEqual({ created: 1, skipped: 2 });
    expect((await api.list('lead')).length).toBe(before + 1);
    await as('u-noura'); expect((await api.audit({ object: 'lead' })).some((a) => a.action === 'import')).toBe(true);
  });
  it('export respects field security, defuses formulas, and is audited', async () => {
    await as('u-maya'); await api.update('lead', 'ld-1', { title: '=HYPERLINK("http://x","y")' }, 1);
    const maya = await api.exportCsv('lead');
    expect(maya).toContain("'=HYPERLINK"); expect(maya).toContain('annual_revenue');
    await as('u-sana'); const sana = await api.exportCsv('lead');
    expect(sana).not.toContain('annual_revenue'); expect(sana).not.toContain('18000000');
    await as('u-noura'); expect((await api.audit({ object: 'lead' })).filter((a) => a.action === 'export').length).toBe(2);
  });
  it('an empty file is refused', async () => { await as('u-maya'); expect(await code(api.importValidate('lead', 'Last name\n'))).toBe('EMPTY_FILE'); });
});

describe('AI behind the adapter', () => {
  it('is off until the company switches it on, then scores with reasons and suggests next actions', async () => {
    await as('u-maya'); expect(await code(api.scoreLead('ld-1'))).toBe('AI_DISABLED');
    await as('u-noura'); await api.saveSettings({ ai_enabled: true, email_logging: true, commerce_crm_link: false });
    await as('u-maya');
    const r = await api.scoreLead('ld-1'); expect(r.score).toBeGreaterThan(50); expect(r.reasons.length).toBeGreaterThan(2);
    expect((await api.get('lead', 'ld-1')).score).toBe(r.score);
    expect((await api.suggestions('opportunity', 'op-1')).length).toBeGreaterThan(0);
    await as('u-omar'); expect(await code(api.scoreLead('ld-1'))).toBe('NOT_FOUND');
  });
  it('the adapter is swappable and receives no personal data', async () => {
    let seen = '';
    setLlm({ id: 'spy', scoreLead: async (f) => { seen = JSON.stringify(f); return { score: 42, reasons: [], confidence: 1 }; }, nextActions: async () => [] });
    await as('u-noura'); await api.saveSettings({ ai_enabled: true, email_logging: true, commerce_crm_link: false });
    await as('u-maya'); await api.scoreLead('ld-1');
    for (const secret of ['Sara', 'Mansoori', 'desertrose', '0500000101', 'Desert Rose']) expect(seen).not.toContain(secret);
    expect((await api.get('lead', 'ld-1')).score).toBe(42);
  });
});

describe('admin, audit and privacy', () => {
  it('non-admins cannot read the audit log or change permissions', async () => {
    await as('u-karim');
    expect(await code(api.audit())).toBe('FORBIDDEN'); expect(await code(api.permissionSets())).toBe('FORBIDDEN'); expect(await code(api.assignSets('u-maya', ['ps-mgr']))).toBe('FORBIDDEN');
  });
  it('permission changes take effect at once and are audited', async () => {
    await as('u-maya'); expect(await code(api.remove('lead', 'ld-1'))).toBe('FORBIDDEN');
    await as('u-noura'); const sets = await api.permissionSets();
    const rep = sets.find((s) => s.id === 'ps-rep')!;
    await api.saveSetGrants('ps-rep', { ...rep.grants, lead: { ...rep.grants.lead, delete: true } }, rep.fields);
    await as('u-maya'); expect(await code(api.remove('lead', 'ld-1'))).toBe('ok');
    await as('u-noura'); expect((await api.audit({ object: 'permission_set' }))[0]!.action).toBe('permission_change');
  });
  it('an admin cannot deactivate themself; a deactivated user cannot sign in', async () => {
    await as('u-noura'); expect(await code(api.setUserActive('u-noura', false))).toBe('INVALID_INPUT');
    await api.setUserActive('u-omar', false); expect(await code(api.signIn('u-omar'))).toBe('FORBIDDEN');
  });
  it('consent needs proof, is withdrawable and keeps history', async () => {
    await as('u-maya'); expect(await code(api.setConsent('lead', 'ld-1', 'marketing', true, ' '))).toBe('PROOF_REQUIRED');
    await api.setConsent('lead', 'ld-1', 'marketing', false, '');
    const c = await api.consents('lead', 'ld-1'); expect(c.length).toBe(2); expect(c[0]!.granted).toBe(false);
    await as('u-omar'); expect(await code(api.setConsent('lead', 'ld-1', 'marketing', true, 'x'))).toBe('NOT_FOUND');
  });
  it('erasure anonymises the person everywhere and scrubs old audit entries, but keeps the record and logs the erasure', async () => {
    await as('u-maya'); await api.update('contact', 'ct-1', { title: 'Director' }, 1); await api.addNote('contact', 'ct-1', 'Private note about Khalid');
    await as('u-karim'); expect(await code(api.requestDeletion('contact', 'ct-1'))).toBe('FORBIDDEN');
    await as('u-noura'); const ex = await api.exportSubject('contact', 'ct-1') as { subject: { email: string }; notes: unknown[]; emails: unknown[] };
    expect(ex.subject.email).toContain('@'); expect(ex.emails.length).toBe(1);
    await api.requestDeletion('contact', 'ct-1');
    const c = await api.get('contact', 'ct-1');
    expect(c).toMatchObject({ last_name: 'Deleted person', email: '', first_name: '' }); expect(c.account_id).toBe('ac-1');
    const t = await api.timeline('contact', 'ct-1'); expect(t.notes.every((n) => n.body === '[removed on request]')).toBe(true); expect(t.emails[0]!.body).toBe('');
    const log = await api.audit({ object: 'contact', recordId: 'ct-1' });
    expect(log.some((a) => a.after && ('title' in a.after || 'email' in a.after || 'first_name' in a.after))).toBe(false);
    expect(log.some((a) => a.action === 'privacy')).toBe(true);
    expect((await api.deletionRequests())[0]!.status).toBe('done');
  });
});

describe('deleting an account removes what depends on it', () => {
  it('opportunities, quotes and their lines go with it; contacts stay unlinked', async () => {
    await as('u-karim'); await api.remove('account', 'ac-2');
    expect(await code(api.get('opportunity', 'op-2'))).toBe('NOT_FOUND'); expect(await code(api.get('quote', 'qt-2'))).toBe('NOT_FOUND');
    expect((await api.get('contact', 'ct-3')).account_id).toBeNull();
  });
});
