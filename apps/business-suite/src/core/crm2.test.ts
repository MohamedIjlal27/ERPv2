import { describe, expect, it } from 'vitest';
import { forecast } from './forecast';
import { runReport, validateReport, MAX_ROWS, type ReportDef } from './reports';
import { autoMap, csvCell, errorFile, IMPORT_FIELDS, parseCsv, toCsv, validateImport } from './csv';
import { fakeLlm, leadFeatures, opportunitySummary, scoreBand } from './scoring';
import { anonymiseContact, anonymiseLead } from './privacy';
import type { Activity, Contact, ForecastQuota, Lead, Opportunity } from './records';
import type { Role } from './permissions';

const roles: Role[] = [{ id: 'r-mgr', name: 'M', parentId: null }, { id: 'r-rep', name: 'R', parentId: 'r-mgr' }];
const users = [{ id: 'mgr', roleId: 'r-mgr' }, { id: 'rep1', roleId: 'r-rep' }, { id: 'rep2', roleId: 'r-rep' }];
const o = (id: string, owner: string, amount: number, close: string, cat: Opportunity['forecast_category']): Opportunity => ({
  id, company_id: 'c', owner_id: owner, created_at: '2026-10-01T00:00:00Z', updated_at: '', custom: {}, version: 1, account_id: 'a', primary_contact_id: null, name: id, stage_id: 's',
  amount, expected_revenue: 0, close_date: close, probability: 0, forecast_category: cat, type: '', lead_source: '', next_step: '', is_closed: cat === 'closed' || cat === 'omitted', is_won: cat === 'closed', lost_reason: '', last_stage_change_at: '2026-12-01T00:00:00Z', price_list_id: null, synced_quote_id: null,
});

describe('forecast', () => {
  const opps = [
    o('1', 'rep1', 100_00, '2026-12-05', 'closed'), o('2', 'rep1', 200_00, '2026-12-20', 'commit'), o('3', 'rep2', 300_00, '2026-12-25', 'best_case'),
    o('4', 'rep2', 400_00, '2026-12-28', 'pipeline'), o('5', 'rep2', 999_00, '2026-12-10', 'omitted'), o('6', 'rep1', 555_00, '2027-01-02', 'commit'), o('7', 'mgr', 50_00, '2026-12-31', 'closed'),
  ];
  const quotas: ForecastQuota[] = [{ id: 'q1', company_id: 'c', user_id: 'rep1', period: '2026-12', amount: 400_00 }, { id: 'q2', company_id: 'c', user_id: 'rep2', period: '2026-12', amount: 600_00 }, { id: 'q3', company_id: 'c', user_id: 'mgr', period: '2026-12', amount: 0 }];
  const rows = forecast(opps, users, roles, quotas, '2026-12');
  const row = (id: string) => rows.find((r) => r.user_id === id)!;
  it('counts a deal in the period of its close date and never counts lost deals', () => {
    expect(row('rep1').own).toEqual({ closed: 100_00, commit: 200_00, best_case: 0, pipeline: 0, count: 2 }); // the January deal is out
    expect(row('rep2').own).toEqual({ closed: 0, commit: 0, best_case: 300_00, pipeline: 400_00, count: 2 }); // the lost deal is out
  });
  it('rolls the team up through the hierarchy and computes attainment', () => {
    expect(row('mgr').team).toEqual({ closed: 150_00, commit: 200_00, best_case: 300_00, pipeline: 400_00, count: 5 });
    expect(row('mgr').team_quota).toBe(1000_00);
    expect(row('mgr').attainment_bp).toBe(1500); // 150 / 1000
    expect(row('mgr').projected).toBe(350_00);
    expect(row('mgr').best).toBe(650_00);
    expect(row('rep1').team).toEqual(row('rep1').own); // reps have no team
    expect(row('rep1').attainment_bp).toBe(2500);
  });
  it('no quota means no attainment, quarters work, an unknown period throws', () => {
    expect(forecast(opps, users, roles, [], '2026-12')[0]!.attainment_bp).toBeNull();
    expect(forecast(opps, users, roles, quotas, '2026-Q4').find((r) => r.user_id === 'rep1')!.own.commit).toBe(200_00);
    expect(forecast(opps, users, roles, quotas, '2027-Q1').find((r) => r.user_id === 'rep1')!.own.commit).toBe(555_00);
    expect(() => forecast(opps, users, roles, quotas, 'nope')).toThrow();
  });
});

const rows = [
  { name: 'A', stage_id: 's1', amount: 100_00, close_date: '2026-11-03', owner_id: 'u1', is_closed: false },
  { name: 'B', stage_id: 's1', amount: 300_00, close_date: '2026-11-20', owner_id: 'u2', is_closed: false },
  { name: 'C', stage_id: 's2', amount: 50_00, close_date: '2026-12-05', owner_id: 'u1', is_closed: true },
  { name: 'D', stage_id: 's2', amount: null, close_date: '', owner_id: 'u1', is_closed: false },
];
const all = () => true;
describe('reports', () => {
  const base: ReportDef = { object: 'opportunity', columns: ['name', 'amount'], filters: [] };
  it('whitelist: unknown object, unknown field and bad operator are refused', () => {
    expect(validateReport({ ...base, object: 'users' }, all)).toEqual([{ error: 'UNKNOWN_OBJECT' }]);
    expect(validateReport({ ...base, columns: ['name', 'password'] }, all)).toEqual([{ field: 'password', error: 'UNKNOWN_FIELD' }]);
    expect(validateReport({ ...base, filters: [{ field: 'name', op: 'gt', value: 1 }] }, all)).toEqual([{ field: 'name', error: 'BAD_OP' }]);
    expect(validateReport({ ...base, group_by: 'close_date:week' }, all)).toEqual([{ field: 'close_date:week', error: 'UNKNOWN_FIELD' }]);
    expect(validateReport({ ...base, aggregate: { fn: 'sum', field: 'name' } }, all)).toEqual([{ field: 'name', error: 'BAD_AGGREGATE' }]);
    expect(validateReport({ ...base, limit: MAX_ROWS + 1 }, all)).toEqual([{ error: 'BAD_LIMIT' }]);
    expect(validateReport({ ...base, columns: [] }, all)).toEqual([{ error: 'NO_COLUMNS' }]);
    expect(validateReport(base, all)).toEqual([]);
  });
  it('field security: a hidden field cannot be shown, filtered, grouped, summed or sorted by', () => {
    const noAmount = (_o: string, f: string) => f !== 'amount';
    const errs = (d: ReportDef) => validateReport(d, noAmount).map((e) => e.error);
    expect(errs(base)).toEqual(['FIELD_NOT_ALLOWED']);
    expect(errs({ ...base, columns: ['name'], filters: [{ field: 'amount', op: 'gt', value: 1 }] })).toEqual(['FIELD_NOT_ALLOWED']);
    expect(errs({ ...base, columns: ['name'], group_by: 'amount' })).toEqual(['FIELD_NOT_ALLOWED']);
    expect(errs({ ...base, columns: ['name'], aggregate: { fn: 'sum', field: 'amount' } })).toEqual(['FIELD_NOT_ALLOWED']);
    expect(errs({ ...base, columns: ['name'], sort_by: 'amount' })).toEqual(['FIELD_NOT_ALLOWED']);
    expect(errs({ ...base, columns: ['name'] })).toEqual([]);
  });
  it('filters, sorts (empties last) and limits', () => {
    const r = runReport({ ...base, filters: [{ field: 'amount', op: 'gte', value: 100_00 }], sort_by: 'amount', sort_dir: 'desc' }, rows);
    expect(r.rows.map((x) => x.name)).toEqual(['B', 'A']);
    expect(runReport({ ...base, sort_by: 'amount' }, rows).rows.map((x) => x.name)).toEqual(['C', 'A', 'B', 'D']);
    expect(runReport({ ...base, filters: [{ field: 'amount', op: 'empty' }] }, rows).rows.map((x) => x.name)).toEqual(['D']);
    expect(runReport({ ...base, filters: [{ field: 'name', op: 'contains', value: 'a' }] }, rows).total).toBe(1);
    expect(runReport({ ...base, filters: [{ field: 'owner_id', op: 'in', value: ['u2'] }] }, rows).total).toBe(1);
    const lim = runReport({ ...base, limit: 2 }, rows);
    expect(lim.rows.length).toBe(2); expect(lim.truncated).toBe(true); expect(lim.total).toBe(4);
    expect(runReport({ ...base, columns: ['name'] }, rows).rows[0]).toEqual({ name: 'A' }); // only requested columns leave the engine
  });
  it('groups with count, sum, avg, and by month', () => {
    const sum = runReport({ ...base, group_by: 'stage_id', aggregate: { fn: 'sum', field: 'amount' } }, rows);
    expect(sum.groups).toEqual([{ key: 's1', count: 2, value: 400_00 }, { key: 's2', count: 2, value: 50_00 }]);
    expect(runReport({ ...base, group_by: 'owner_id' }, rows).groups.find((g) => g.key === 'u1')).toEqual({ key: 'u1', count: 3, value: 3 });
    expect(runReport({ ...base, group_by: 'stage_id', aggregate: { fn: 'avg', field: 'amount' } }, rows).groups[0]).toEqual({ key: 's1', count: 2, value: 200_00 });
    expect(runReport({ ...base, group_by: 'close_date:month' }, rows).groups.map((g) => [g.key, g.count])).toEqual([['', 1], ['2026-11', 2], ['2026-12', 1]]);
  });
});

describe('CSV', () => {
  it('parses quotes, commas and newlines inside cells, CRLF, BOM and semicolons', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n"line1\nline2",z')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['line1\nline2', 'z']]);
    expect(parseCsv('a;b\n1;2\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a,b\n\n,\n1,2')).toEqual([['a', 'b'], ['1', '2']]); // blank rows dropped
    expect(parseCsv('')).toEqual([]);
  });
  it('exports Arabic safely and survives a round trip', () => {
    const rows = [['name', 'note'], ['شركة الخليج', 'a, "b"\nc']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it('defuses spreadsheet formulas but leaves real negative numbers alone', () => {
    expect(csvCell('=HYPERLINK("http://evil","x")')).toBe(`"'=HYPERLINK(""http://evil"",""x"")"`);
    for (const bad of ['+1+1', '-1+1', '@SUM(A1)', '\tcmd', '=1+1']) expect(csvCell(bad).startsWith(`'`) || csvCell(bad).startsWith(`"'`)).toBe(true);
    expect(csvCell('-25')).toBe('-25');
    expect(csvCell('-25.50')).toBe('-25.50');
    expect(csvCell(null)).toBe('');
    expect(csvCell('plain')).toBe('plain');
  });
  it('maps columns from English or Arabic headers, one field per column', () => {
    const f = IMPORT_FIELDS.lead!;
    expect(autoMap(['Last Name', 'Company', 'E-mail', 'Mobile', 'Whatsapp', 'Weird'], f)).toEqual(['last_name', 'company_name', 'email', 'mobile', null, null]); // second "mobile-like" column is not mapped twice
    expect(autoMap(['اسم العائلة', 'الشركة', 'البريد الإلكتروني'], f)).toEqual(['last_name', 'company_name', 'email']);
  });
  it('dry run: converts, flags every kind of error with its line, and excludes bad rows', () => {
    const header = ['Last name', 'Company', 'Email', 'Employees', 'Revenue'];
    const body = [
      ['Mansoori', 'Gulf Trading', 'Sara@Gulf.ae', '40', '1,500.50'],
      ['', 'No Name LLC', '', '', ''],
      ['Khan', '', 'bad-email', '4x', 'abc'],
      ['Ali', 'Dup Co', 'sara@gulf.ae', '', ''],
      ['Omar', 'Existing Co', 'known@x.ae', '', ''],
      ['Long', 'x'.repeat(300), '', '', ''],
    ];
    const map = autoMap(header, IMPORT_FIELDS.lead!);
    const r = validateImport('lead', header, body, map, new Set(['known@x.ae']));
    expect(r.total).toBe(6);
    expect(r.valid.map((v) => v.line)).toEqual([2]);
    expect(r.valid[0]!.values).toEqual({ last_name: 'Mansoori', company_name: 'Gulf Trading', email: 'sara@gulf.ae', employees: 40, annual_revenue: 150_050 });
    const at = (line: number) => r.errors.filter((e) => e.line === line).map((e) => `${e.field}:${e.code}`).sort();
    expect(at(3)).toEqual(['last_name:REQUIRED']);
    expect(at(4)).toEqual(['annual_revenue:BAD_NUMBER', 'company_name:REQUIRED', 'email:BAD_EMAIL', 'employees:BAD_NUMBER']);
    expect(at(5)).toEqual(['email:DUPLICATE_IN_FILE']);
    expect(at(6)).toEqual(['email:DUPLICATE_EXISTING']);
    expect(at(7)).toEqual(['company_name:TOO_LONG']);
    const codes = r.errors.map((e) => e.code);
    for (const c of ['REQUIRED', 'BAD_EMAIL', 'BAD_NUMBER', 'DUPLICATE_IN_FILE', 'DUPLICATE_EXISTING', 'TOO_LONG']) expect(codes).toContain(c);
    expect(errorFile(r).split('\r\n')[0]).toBe('﻿line,field,problem');
  });
});

const lead = (p: Partial<Lead> = {}): Lead => ({
  id: 'l', company_id: 'c', owner_id: 'u', created_at: '2026-12-01T08:00:00Z', updated_at: '', custom: {}, version: 1, first_name: 'Sara', last_name: 'Al Mansoori', company_name: 'Gulf', title: '', email: 'sara@gulf.ae', phone: '0501234567', mobile: '',
  source: 'referral', status: 'working', rating: 'hot', industry: '', employees: 80, annual_revenue: 10_000_000_00, country: 'AE', city: 'Dubai', description: 'secret notes about her health', score: null, do_not_call: false, email_opt_out: false,
  converted_at: null, converted_account_id: null, converted_contact_id: null, converted_opportunity_id: null, ...p,
});
const act = (at: string): Pick<Activity, 'created_at' | 'done_at'> => ({ created_at: at, done_at: null });
const NOW = new Date('2026-12-10T10:00:00Z');
describe('AI scoring behind the adapter (fake provider)', () => {
  it('features carry derived signals only: no names, emails, phones or notes', () => {
    const f = leadFeatures(lead(), [act('2026-12-08T08:00:00Z')], NOW);
    const json = JSON.stringify(f);
    for (const secret of ['Sara', 'Mansoori', 'gulf.ae', '0501234567', 'secret notes', 'Gulf']) expect(json).not.toContain(secret);
    expect(f).toMatchObject({ has_business_email: true, has_phone: true, employees: 80, revenue_aed: 10_000_000, activities_14d: 1, days_since_last_activity: 2 });
    expect(leadFeatures(lead({ email: 'x@gmail.com' }), [], NOW).has_business_email).toBe(false);
  });
  it('scores deterministically with every reason listed, and the points add up', async () => {
    const f = leadFeatures(lead(), [act('2026-12-08T08:00:00Z'), act('2026-12-09T08:00:00Z')], NOW);
    const a = await fakeLlm.scoreLead(f); const b = await fakeLlm.scoreLead(f);
    expect(a).toEqual(b);
    expect(a.score).toBe(Math.min(100, 20 + a.reasons.reduce((s, r) => s + r.points, 0)));
    expect(a.reasons.map((r) => r.code)).toEqual(expect.arrayContaining(['business_email', 'phone', 'size', 'revenue', 'referral', 'engaged', 'working', 'hot']));
    expect(a.reasons.every((r) => r.text.en && r.text.ar)).toBe(true);
    expect(a.confidence).toBe(1);
    expect(scoreBand(a.score)).toBe('hot');
  });
  it('a cold, stale, thin lead scores low with low confidence, and the score stays within 0 to 100', async () => {
    const f = leadFeatures(lead({ email: '', phone: '', employees: null, annual_revenue: null, source: 'list', status: 'new', rating: null, created_at: '2026-10-01T00:00:00Z' }), [], NOW);
    const r = await fakeLlm.scoreLead(f);
    expect(r.score).toBeLessThan(40); expect(scoreBand(r.score)).toBe('cold'); expect(r.confidence).toBeLessThan(0.5); expect(r.reasons.map((x) => x.code)).toContain('stale');
    expect((await fakeLlm.scoreLead({ ...f, has_business_email: true, has_phone: true, employees: 999, revenue_aed: 1e9, source: 'referral', status: 'working', rating: 'hot', activities_14d: 99, days_since_last_activity: 0 })).score).toBeLessThanOrEqual(100);
  });
  it('suggests next actions with reasons, only for open records', async () => {
    const fresh = await fakeLlm.nextActions({ type: 'lead', status_or_stage: 'new', is_closed: false, days_in_stage: 0, days_since_last_activity: null, close_date_passed: false, has_contact: true, open_quote_age_days: null, has_quote: false, amount_band: null });
    expect(fresh.map((s) => s.kind)).toEqual(['call']);
    const opp = o('1', 'rep1', 600_000_00, '2026-12-01', 'commit');
    const sum = opportunitySummary(opp, [act('2026-11-01T00:00:00Z')], false, [{ status: 'sent', created_at: '2026-12-01T00:00:00Z' }], NOW);
    const s = await fakeLlm.nextActions(sum);
    expect(s.map((x) => x.kind)).toEqual(['add_contact', 'update_close_date', 'chase_quote', 'log_activity']);
    expect(s.every((x) => x.why.en && x.why.ar && x.title.ar)).toBe(true);
    expect(sum.amount_band).toBe('large');
    expect(await fakeLlm.nextActions({ ...sum, is_closed: true })).toEqual([]);
  });
});

describe('privacy erasure', () => {
  it('removes everything that identifies a person but keeps the row', () => {
    const c: Contact = { id: 'k', company_id: 'c', owner_id: 'u', created_at: '', updated_at: '', custom: { x: 1 }, version: 1, account_id: 'a', first_name: 'Sara', last_name: 'M', title: 'CFO', email: 's@x.ae', phone: '1', mobile: '2', reports_to_id: 'z', do_not_call: false, email_opt_out: false, anonymised_at: null };
    const a = anonymiseContact(c, '2026-12-10T00:00:00Z');
    expect(JSON.stringify(a)).not.toMatch(/Sara|s@x\.ae|CFO/);
    expect(a).toMatchObject({ id: 'k', account_id: 'a', anonymised_at: '2026-12-10T00:00:00Z', custom: {} });
    const l = anonymiseLead(lead(), 't');
    expect(JSON.stringify(l)).not.toMatch(/Sara|sara@gulf\.ae|secret notes|0501234567/);
  });
});
