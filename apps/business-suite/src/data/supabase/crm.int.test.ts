import { beforeAll, describe, expect, it } from 'vitest';
import { quoteTotals } from '@/core/quote';
import { ApiError, type DataApi } from '../types';
import { SbCtx } from './ctx';
import { makeSupabaseApi } from './crm';
import { makeStandIn, type StandIn } from './pgStandIn';

const port = Number(process.env.SUITE_PGPORT ?? 0);
const USERS: Record<string, string> = { 'noura@demo.ae': '00000000-0000-0000-0000-000000000a01', 'karim@demo.ae': '00000000-0000-0000-0000-000000000d01', 'maya@demo.ae': '00000000-0000-0000-0000-000000000e01', 'omar@demo.ae': '00000000-0000-0000-0000-000000000e02', 'sana@demo.ae': '00000000-0000-0000-0000-000000000f01', 'bea@other.ae': '00000000-0000-0000-0000-000000000b01' };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return e instanceof ApiError ? e.code : String(e); } };

describe.skipIf(!port)('Supabase adapter (CRM and administration) against the real database', () => {
  let si: StandIn; let api: DataApi;
  const as = async (email: string) => { await api.signOut(); await api.auth!.verifyCode(email, '123456'); };
  beforeAll(() => { si = makeStandIn({ port }); for (const [e, id] of Object.entries(USERS)) si.emails.set(e, id); api = makeSupabaseApi(new SbCtx(si)); });

  it('signs in with an emailed code, refuses a wrong code and unknown people, restores the session and signs out', async () => {
    expect(await code(api.auth!.requestCode('nobody@example.com'))).toBe('BAD_CODE'); await api.auth!.requestCode('maya@demo.ae');
    expect(await code(api.auth!.verifyCode('maya@demo.ae', '000000'))).toBe('BAD_CODE');
    const s = await api.auth!.verifyCode('maya@demo.ae', '123456'); expect(s.user.name).toBe('Maya'); expect(s.roleName).toBe('Sales rep'); expect(s.can.lead.create).toBe(true); expect(s.can.opportunity.view_all).toBeFalsy(); expect(s.isAdmin).toBe(false);
    expect((await api.auth!.restore())?.user.name).toBe('Maya'); await api.signOut(); expect(api.session()).toBeNull(); expect(await code(api.list('lead'))).toBe('FORBIDDEN');
    expect(await api.auth!.restore()).toBeNull();
    await as('noura@demo.ae'); expect(api.session()?.isAdmin).toBe(true); expect(api.session()?.can.lead.delete).toBe(true);
  });

  it('creates, reads, updates with the version, refuses stale edits and protects what a role may not do', async () => {
    await as('maya@demo.ae'); const id = await api.create('lead', { first_name: 'Zainab', last_name: 'Al Mazrouei', company_name: 'Desert Rose Trading', email: 'zainab@desertrose.example', source: 'web' });
    const row = await api.get('lead', id); expect(row.last_name).toBe('Al Mazrouei'); expect(row.version).toBe(1); expect((await api.list('lead')).some((r) => r.id === id)).toBe(true);
    const v = await api.update('lead', id, { title: 'Buyer' }, 1); expect(v).toBe(2); expect(await code(api.update('lead', id, { title: 'x' }, 1))).toBe('STALE_VERSION');
    expect(await code(api.update('lead', id, { company_id: 'x' }, 2))).toBe('INVALID_INPUT'); expect(await code(api.remove('lead', id))).toBe('FORBIDDEN');
    expect((await api.duplicates('lead', { first_name: 'Zainab', last_name: 'Al Mazrouei', email: 'zainab@desertrose.example', phone: '', mobile: '' })).length).toBeGreaterThan(0);
    expect(await code(api.get('lead', '00000000-0000-0000-0000-0000000000aa'))).toBe('NOT_FOUND');
  });

  it('field-level security: a read-only role sees no amounts, a rep does', async () => {
    await as('karim@demo.ae'); const acc = await api.create('account', { name: 'Marina Bay Hotels' }); const opp = await api.create('opportunity', { name: 'Lobby refit', account_id: acc, amount: 34_000_000, close_date: '2026-12-20' });
    expect((await api.get('opportunity', opp)).amount).toBe(34_000_000);
    await as('sana@demo.ae'); const seen = (await api.list('opportunity')).find((o) => o.id === opp); expect(seen === undefined || seen.amount === null).toBe(true);   // they may see the deal (if shared) but never its amount
    await as('noura@demo.ae'); expect((await api.get('opportunity', opp)).amount).toBe(34_000_000);
  });

  it('converts a lead and moves a deal along the pipeline, refusing stale moves', async () => {
    await as('maya@demo.ae'); const lid = await api.create('lead', { first_name: 'Ahmed', last_name: 'Al Ali', company_name: 'Falcon Logistics', email: 'ahmed@falcon.ae', source: 'web', industry: 'Logistics' });
    const r = await api.convertLead(lid, { createOpportunity: true, opportunityName: 'Falcon: first order', ownerId: api.session()!.user.id });
    expect(r.opportunity_id).toBeTruthy(); expect((await api.get('lead', lid)).status).toBe('converted'); expect((await api.get('account', r.account_id)).name).toContain('Falcon');
    const stages = await api.stages(); expect(stages).toHaveLength(6); expect(stages[0]!.name.en).toBe('Prospecting');
    const opp = await api.get('opportunity', r.opportunity_id!); const moved = await api.moveStage(opp.id, stages[3]!.id, opp.version); expect(moved.stage_id).toBe(stages[3]!.id);
    expect(await code(api.moveStage(opp.id, stages[1]!.id, opp.version))).toBe('STALE_VERSION');
    const closedLost = stages.find((s) => s.is_closed && !s.is_won)!; expect(await code(api.moveStage(opp.id, closedLost.id, moved.version))).not.toBe('OK');
    await api.moveStage(opp.id, closedLost.id, moved.version, 'Chose a competitor'); expect((await api.timeline('opportunity', opp.id)).history.length).toBeGreaterThanOrEqual(3);
  });

  it('builds a quote with the same totals the app shows, and locks it once sent', async () => {
    await as('maya@demo.ae'); const opp = (await api.list('opportunity')).find((o) => String(o.name).startsWith('Falcon'))!;
    const input = { opportunity_id: opp.id, discount_bp: 500, shipping_fils: 5000, lines: [{ description: 'Annual support', qty: 2, unit_price: 1_000_000, discount_bp: 0 }, { description: 'Setup', qty: 1, unit_price: 250_000, discount_bp: 1000 }] };
    const qid = await api.saveQuote(null, input); const q = await api.get('quote', qid); const want = quoteTotals({ lines: input.lines.map((l) => ({ qty: l.qty, unit_price: l.unit_price, discount_bp: l.discount_bp })), discount_bp: 500, shipping_fils: 5000 });
    expect(Number(q.grand_total)).toBe(want.grand_total); expect(Number(q.vat)).toBe(want.vat); expect(String(q.number)).toMatch(/^Q-\d{4}-\d{6}$/); expect(await api.quoteLines(qid)).toHaveLength(2);
    const v = await api.setQuoteStatus(qid, 'sent', q.version); expect(v).toBeGreaterThan(q.version); expect(await code(api.saveQuote(qid, input, v))).not.toBe('OK');
  });

  it('logs activities once per key, adds notes and shows them on the timeline', async () => {
    await as('maya@demo.ae'); const lead = (await api.list('lead'))[0]!;
    const a = await api.logActivity({ kind: 'call', subject: 'Intro call', related_type: 'lead', related_id: lead.id, idempotency_key: 'k-call-1' }); const b = await api.logActivity({ kind: 'call', subject: 'Intro call', related_type: 'lead', related_id: lead.id, idempotency_key: 'k-call-1' }); expect(b).toBe(a);
    await api.addNote('lead', lead.id, 'Asked for a price list', 'k-note-1'); const t = await api.timeline('lead', lead.id); expect(t.activities.some((x) => x.id === a)).toBe(true); expect(t.notes.some((n) => n.body.includes('price list'))).toBe(true);
  });

  it('forecasts for a manager, and refuses people who cannot see amounts', async () => {
    await as('karim@demo.ae'); const f = await api.forecast('2026-Q4'); expect(f.length).toBeGreaterThan(0); expect(f[0]).toHaveProperty('team.closed'); expect(f[0]).toHaveProperty('attainment_bp');
    expect(await code(api.forecast('nonsense'))).toBe('INVALID_PERIOD'); await as('sana@demo.ae'); expect(await code(api.forecast('2026-Q4'))).toBe('FORBIDDEN_FIELD');
  });

  it('runs reports on what the person may see, saves them and strips the dashboard flag from the definition', async () => {
    await as('maya@demo.ae'); const r = await api.runReport({ object: 'lead', columns: ['last_name', 'status'], filters: [], limit: 50 }); expect(r.rows.length).toBeGreaterThan(0);
    const g = await api.runReport({ object: 'lead', columns: [], filters: [], group_by: 'status', aggregate: { fn: 'count' } }); expect(g.groups.length).toBeGreaterThan(0);
    const id = await api.saveReport({ name: 'My leads', definition: { object: 'lead', columns: ['last_name'], filters: [] }, shared: false, on_dashboard: true }); const saved = (await api.reports()).find((x) => x.id === id)!; expect(saved.on_dashboard).toBe(true); expect(saved.definition).not.toHaveProperty('on_dashboard');
    await api.deleteReport(id); expect((await api.reports()).some((x) => x.id === id)).toBe(false);
  });

  it('imports a CSV with a dry run first, exports with a log entry, and refuses people without the right', async () => {
    await as('maya@demo.ae'); const csv = 'First name,Last name,Company,Email\nLina,Haddad,Pearl Foods,lina@pearl.example\nBad,Row,Pearl Foods,not-an-email\nZainab,Dup,Desert Rose Trading,zainab@desertrose.example\n';
    const dry = await api.importValidate('lead', csv); expect(dry.report.valid).toHaveLength(1); expect(dry.report.errors.length).toBeGreaterThanOrEqual(2);
    expect(await api.importCommit('lead', csv, dry.mapping)).toMatchObject({ created: 1 }); const out = await api.exportCsv('lead'); expect(out.split('\n')[0]).toContain('last_name'); expect(out).toContain('Haddad');
    await as('sana@demo.ae'); expect(await code(api.importCommit('lead', csv, dry.mapping))).toBe('FORBIDDEN');
    await as('noura@demo.ae'); const log = await api.audit({ object: 'lead' }); expect(log.some((a) => a.action === 'import')).toBe(true); expect(log.some((a) => a.action === 'export')).toBe(true);
  });

  it('AI scoring is off until an administrator turns it on, then stores the score on the lead', async () => {
    await as('maya@demo.ae'); const lead = (await api.list('lead')).find((l) => l.email === 'zainab@desertrose.example')!; expect(await code(api.scoreLead(lead.id))).toBe('AI_DISABLED');
    await as('noura@demo.ae'); await api.saveSettings({ ai_enabled: true, email_logging: true, commerce_crm_link: false });
    await as('maya@demo.ae'); const r = await api.scoreLead(lead.id); expect(r.score).toBeGreaterThanOrEqual(0); expect((await api.get('lead', lead.id)).score).toBe(r.score);
    expect((await api.suggestions('lead', lead.id)).length).toBeGreaterThan(0); await as('noura@demo.ae'); await api.saveSettings({ ai_enabled: false, email_logging: true, commerce_crm_link: false });
  });

  it('administration: only administrators; roles, sets with field permissions, people, custom fields and the audit log', async () => {
    await as('maya@demo.ae'); expect(await code(api.permissionSets())).toBe('FORBIDDEN'); expect(await code(api.adminUsers())).toBe('FORBIDDEN'); expect(await code(api.audit())).toBe('FORBIDDEN'); expect(await code(api.saveSettings({ ai_enabled: true, email_logging: false, commerce_crm_link: false }))).toBe('FORBIDDEN');
    await as('noura@demo.ae'); const roles = await api.roles(); expect(roles.find((r) => r.name === 'Sales rep')?.parentId).toBeTruthy();
    const sets = await api.permissionSets(); const ro = sets.find((s) => s.name === 'Read only')!; expect(ro.grants.lead?.read).toBe(true);
    await api.saveSetGrants(ro.id, { ...ro.grants, lead: { read: true, view_all: true } }, { 'lead.rating': { read: true, edit: false } }); expect((await api.permissionSets()).find((s) => s.id === ro.id)!.fields['lead.rating']).toEqual({ read: true, edit: false });
    const users = await api.adminUsers(); const omar = users.find((u) => u.name === 'Omar')!; expect(omar.set_ids.length).toBeGreaterThan(0);
    await api.assignSets(omar.id, [...omar.set_ids]); const sana = users.find((u) => u.name === 'Sana')!; await api.setUserRole(sana.id, roles.find((r) => r.name === 'Sales rep')!.id);
    expect(await code(api.setUserActive(api.session()!.user.id, false))).toBe('INVALID_INPUT'); await api.setUserActive(omar.id, false); expect((await api.adminUsers()).find((u) => u.id === omar.id)!.active).toBe(false); await api.setUserActive(omar.id, true);
    await api.saveCustomField({ object: 'lead', key: 'budget_aed', label: { en: 'Budget (AED)', ar: 'الميزانية (درهم)' }, type: 'currency', required: false, sensitive: true });
    expect((await api.customFields('lead')).some((d) => d.key === 'budget_aed')).toBe(true); await as('omar@demo.ae'); expect((await api.customFields('lead')).some((d) => d.key === 'budget_aed')).toBe(false);
    await as('noura@demo.ae'); const def = (await api.customFields('lead')).find((d) => d.key === 'budget_aed')!; await api.deleteCustomField(def.id); expect((await api.customFields('lead')).some((d) => d.key === 'budget_aed')).toBe(false);
    expect((await api.audit({ object: 'permission_set' })).length).toBeGreaterThan(0);
  });

  it('privacy: consent, subject export and erasure, with the erasure on the audit log', async () => {
    await as('maya@demo.ae'); const lead = (await api.list('lead')).find((l) => l.email === 'lina@pearl.example')!; await api.setConsent('lead', lead.id, 'marketing', true, 'ticked on the form'); expect((await api.consents('lead', lead.id)).some((c) => c.purpose === 'marketing' && c.granted)).toBe(true);
    expect(await code(api.requestDeletion('lead', lead.id))).toBe('FORBIDDEN'); await as('noura@demo.ae'); const ex = (await api.exportSubject('lead', lead.id)) as { lead?: { email?: string } }; expect(JSON.stringify(ex)).toContain('lina@pearl.example');
    await api.requestDeletion('lead', lead.id); expect((await api.get('lead', lead.id)).last_name).toBe('Deleted person'); expect((await api.deletionRequests()).some((d) => d.subject_id === lead.id && d.status === 'done')).toBe(true);
  });

  it('another company sees none of our records', async () => {
    await as('bea@other.ae'); expect(await api.list('lead')).toEqual([]); expect(await api.list('account')).toEqual([]); expect(await api.users()).toHaveLength(1); expect((await api.audit()).every((a) => a.object !== 'lead' || a.recordId === '')).toBe(true);
  });
});
