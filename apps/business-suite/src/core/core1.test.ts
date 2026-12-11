import { describe, expect, it } from 'vitest';
import { formatAed, mulBp, parseAmount, roundHalfEven, vatOnNet } from './money';
import { canDeleteRecord, canEditRecord, canSeeRecord, can, fieldAccess, forbiddenWrites, maskRecord, roleSubtree, withCustomSecurable, SECURABLE, type AccessContext, type PermissionSet, type Principal } from './permissions';
import { canChangeType, canRemoveOptions, validKey, validateCustom, type CustomFieldDef } from './customFields';
import { diffRecords } from './audit';

describe('money', () => {
  it('rounds half to even', () => {
    expect([0.5, 1.5, 2.5, 3.5, -0.5, 2.4, 2.6].map(roundHalfEven)).toEqual([0, 2, 2, 4, 0, 2, 3]);
    expect(mulBp(1050, 500)).toBe(52); // 52.5 -> 52
    expect(mulBp(1070, 500)).toBe(54); // 53.5 -> 54
    expect(vatOnNet(10_000)).toBe(500);
  });
  it('parses amounts typed in either digit set', () => {
    expect(parseAmount('1,234.50')).toBe(123_450);
    expect(parseAmount('١٢٣٤٫٥٠')).toBe(123_450);
    expect(parseAmount('12')).toBe(1200);
    expect(parseAmount('12.5')).toBe(1250);
    for (const bad of ['', '-5', '1.234', 'abc', '1e3', '12.', '.5']) expect(parseAmount(bad)).toBeNull();
  });
  it('formats with an isolate so Arabic text does not reorder it', () => {
    expect(formatAed(123_450)).toBe('⁦AED 1,234.50⁩');
    expect(formatAed(5, 'ar')).toBe('⁦0.05 د.إ⁩');
    expect(formatAed(-2500)).toContain('-AED 25.00');
  });
});

const roles = [
  { id: 'r-ceo', name: 'CEO', parentId: null }, { id: 'r-mgr', name: 'Sales manager', parentId: 'r-ceo' },
  { id: 'r-rep', name: 'Rep', parentId: 'r-mgr' }, { id: 'r-mgr2', name: 'Other manager', parentId: 'r-ceo' },
];
const sets: PermissionSet[] = [
  { id: 's-rep', name: 'Rep', grants: { lead: { read: true, create: true, edit: true }, opportunity: { read: true, edit: true } }, fields: {} },
  { id: 's-mgr', name: 'Manager', grants: { lead: { read: true, create: true, edit: true, delete: true }, opportunity: { read: true, edit: true } }, fields: { 'opportunity.amount': { read: true, edit: true }, 'lead.annual_revenue': { read: true, edit: false } } },
  { id: 's-all', name: 'View all', grants: { lead: { read: true, view_all: true } }, fields: {} },
];
const users = [{ id: 'u-ceo', roleId: 'r-ceo' }, { id: 'u-mgr', roleId: 'r-mgr' }, { id: 'u-rep', roleId: 'r-rep' }, { id: 'u-rep2', roleId: 'r-rep' }, { id: 'u-mgr2', roleId: 'r-mgr2' }];
const ctx: AccessContext = { roles, sets, users };
const P = (id: string, roleId: string | null, setIds: string[], isAdmin = false): Principal => ({ id, roleId, setIds, isAdmin });
const ceo = P('u-ceo', 'r-ceo', ['s-mgr']); const mgr = P('u-mgr', 'r-mgr', ['s-mgr']); const rep = P('u-rep', 'r-rep', ['s-rep']); const rep2 = P('u-rep2', 'r-rep', ['s-rep']);

describe('permissions', () => {
  it('permission sets are additive and admins can do everything', () => {
    expect(can(rep, ctx, 'lead', 'create')).toBe(true);
    expect(can(rep, ctx, 'lead', 'delete')).toBe(false);
    expect(can({ ...rep, setIds: ['s-rep', 's-mgr'] }, ctx, 'lead', 'delete')).toBe(true);
    expect(can(P('a', 'r-rep', [], true), ctx, 'quote', 'delete')).toBe(true);
    expect(can({ ...rep, active: false }, ctx, 'lead', 'read')).toBe(false);
  });
  it('role hierarchy: see your own and your subordinates’ records, never peers or managers', () => {
    expect([...roleSubtree(roles, 'r-mgr')].sort()).toEqual(['r-mgr', 'r-rep']);
    expect(canSeeRecord(rep, ctx, 'lead', 'u-rep')).toBe(true);
    expect(canSeeRecord(rep, ctx, 'lead', 'u-rep2')).toBe(false); // peer
    expect(canSeeRecord(rep, ctx, 'lead', 'u-mgr')).toBe(false); // boss
    expect(canSeeRecord(mgr, ctx, 'lead', 'u-rep')).toBe(true);
    expect(canSeeRecord(mgr, ctx, 'lead', 'u-mgr2')).toBe(false); // another branch
    expect(canSeeRecord(ceo, ctx, 'lead', 'u-rep')).toBe(true); // two levels down
    expect(canSeeRecord(rep, ctx, 'lead', null)).toBe(false);
    expect(canSeeRecord({ ...rep, setIds: ['s-rep', 's-all'] }, ctx, 'lead', 'u-mgr2')).toBe(true); // view_all
    expect(canSeeRecord(rep, ctx, 'quote', 'u-rep')).toBe(false); // no read on the object at all
  });
  it('edit and delete need both the permission and visibility', () => {
    expect(canEditRecord(mgr, ctx, 'lead', 'u-rep')).toBe(true);
    expect(canEditRecord(rep, ctx, 'lead', 'u-rep2')).toBe(false);
    expect(canDeleteRecord(rep, ctx, 'lead', 'u-rep')).toBe(false);
    expect(canDeleteRecord(mgr, ctx, 'lead', 'u-rep')).toBe(true);
  });
  it('securable fields are hidden unless a set grants them; others are open', () => {
    expect(fieldAccess(rep, ctx, 'lead', 'email')).toEqual({ read: true, edit: true });
    expect(fieldAccess(rep, ctx, 'opportunity', 'amount')).toEqual({ read: false, edit: false });
    expect(fieldAccess(mgr, ctx, 'opportunity', 'amount')).toEqual({ read: true, edit: true });
    expect(fieldAccess(mgr, ctx, 'lead', 'annual_revenue')).toEqual({ read: true, edit: false }); // read only
    expect(fieldAccess(P('a', null, [], true), ctx, 'opportunity', 'amount')).toEqual({ read: true, edit: true });
  });
  it('masking removes hidden fields, including sensitive custom fields, and never mutates the input', () => {
    const rec = { id: 'o1', name: 'Deal', amount: 500_000, custom: { tier: 'gold', secret: 'x' } };
    const securable = withCustomSecurable(SECURABLE, [{ object: 'opportunity', key: 'secret', sensitive: true }]);
    expect(securable.opportunity).toContain('custom.secret');
    const masked = maskRecord(rec, 'opportunity', rep, ctx);
    expect('amount' in masked).toBe(false);
    expect(masked.custom).toEqual({ tier: 'gold', secret: 'x' }); // not registered in this context: open
    const withSecret = maskRecord(rec, 'opportunity', rep, { ...ctx, securable });
    expect(withSecret.custom).toEqual({ tier: 'gold' }); // registered as sensitive: hidden
    expect(maskRecord(rec, 'opportunity', mgr, { ...ctx, securable }).custom).toEqual({ tier: 'gold' }); // managers have no grant for it either
    expect(maskRecord(rec, 'opportunity', P('a', null, [], true), { ...ctx, securable }).custom).toEqual({ tier: 'gold', secret: 'x' });
    expect(rec.amount).toBe(500_000);
    expect(maskRecord(rec, 'opportunity', mgr, ctx).amount).toBe(500_000);
  });
  it('lists the fields a user may not write', () => {
    expect(forbiddenWrites(['name', 'amount'], 'opportunity', rep, ctx)).toEqual(['amount']);
    expect(forbiddenWrites(['annual_revenue'], 'lead', mgr, ctx)).toEqual(['annual_revenue']);
    expect(forbiddenWrites(['name', 'amount'], 'opportunity', mgr, ctx)).toEqual([]);
  });
});

const defs: CustomFieldDef[] = [
  { id: '1', object: 'account', key: 'tier', label: { en: 'Tier', ar: 'الفئة' }, type: 'picklist', required: true, options: ['gold', 'silver'], sensitive: false },
  { id: '2', object: 'account', key: 'seats', label: { en: 'Seats', ar: 'المقاعد' }, type: 'number', required: false, sensitive: false },
  { id: '3', object: 'account', key: 'renewal', label: { en: 'Renewal', ar: 'التجديد' }, type: 'date', required: false, sensitive: false },
  { id: '4', object: 'account', key: 'budget', label: { en: 'Budget', ar: 'الميزانية' }, type: 'currency', required: false, sensitive: true },
  { id: '5', object: 'account', key: 'vip', label: { en: 'VIP', ar: 'مهم' }, type: 'checkbox', required: false, sensitive: false },
];
describe('custom fields', () => {
  it('accepts valid values and flags each bad one by key', () => {
    expect(validateCustom(defs, { tier: 'gold', seats: 5, renewal: '2027-01-31', budget: 100_000, vip: true })).toEqual({});
    expect(validateCustom(defs, {})).toEqual({ tier: 'REQUIRED' });
    expect(validateCustom(defs, { tier: 'bronze', seats: '5', renewal: '2027-02-30', budget: -1, vip: 'yes', ghost: 1 })).toEqual({
      tier: 'NOT_IN_OPTIONS', seats: 'TYPE', renewal: 'BAD_DATE', budget: 'NEGATIVE', vip: 'TYPE', ghost: 'UNKNOWN_FIELD',
    });
    expect(validateCustom(defs, { tier: 'gold', budget: 10.5 })).toEqual({ budget: 'TYPE' });
  });
  it('key rules, type changes and removing picklist options', () => {
    expect(validKey('renewal_date')).toBe(true);
    for (const bad of ['', 'A', '1abc', 'owner_id', 'a b', 'x'.repeat(41)]) expect(validKey(bad)).toBe(false);
    expect(canChangeType('number', 'text', true)).toBe(true);
    expect(canChangeType('text', 'number', true)).toBe(false);
    expect(canChangeType('text', 'number', false)).toBe(true);
    expect(canRemoveOptions(['silver'], new Set(['gold']))).toBe(true);
    expect(canRemoveOptions(['gold'], new Set(['gold']))).toBe(false);
  });
});

describe('audit diff', () => {
  it('keeps only changed fields and ignores bookkeeping', () => {
    expect(diffRecords({ a: 1, b: 'x', version: 1, updated_at: 't1' }, { a: 2, b: 'x', version: 2, updated_at: 't2' })).toEqual({ before: { a: 1 }, after: { a: 2 } });
    expect(diffRecords(null, { a: 1 })).toEqual({ before: {}, after: { a: 1 } });
    expect(diffRecords({ a: 1 }, null)).toEqual({ before: { a: 1 }, after: {} });
    expect(diffRecords({ c: { x: 1 } }, { c: { x: 1 } })).toEqual({ before: {}, after: {} });
  });
});

describe('team sharing', () => {
  const roles = [{ id: 'r', name: 'Rep', parentId: null }]; const mk = (id: string): Principal => ({ id, roleId: 'r', isAdmin: false, setIds: ['s'], active: true });
  const ctx = (teams: AccessContext['teams']): AccessContext => ({ roles, sets: [{ id: 's', name: 'S', grants: { lead: { read: true }, employee: { read: true } }, fields: {} }], users: [{ id: 'a', roleId: 'r' }, { id: 'b', roleId: 'r' }, { id: 'c', roleId: 'r' }], teams });
  it('members of a sharing team see each other\'s CRM records, no one else, nothing outside the CRM', () => {
    const t = [{ id: 't', sharing: true, memberIds: ['a', 'b'] }];
    expect(canSeeRecord(mk('a'), ctx(t), 'lead', 'b')).toBe(true); expect(canSeeRecord(mk('a'), ctx(t), 'lead', 'c')).toBe(false); expect(canSeeRecord(mk('c'), ctx(t), 'lead', 'a')).toBe(false);
    expect(canSeeRecord(mk('a'), ctx(t), 'employee', 'b')).toBe(false); expect(canSeeRecord(mk('a'), ctx([{ id: 't', sharing: false, memberIds: ['a', 'b'] }]), 'lead', 'b')).toBe(false); expect(canSeeRecord(mk('a'), ctx(undefined), 'lead', 'b')).toBe(false);
  });
});
