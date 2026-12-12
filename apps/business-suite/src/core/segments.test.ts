import { describe, expect, it } from 'vitest';
import { matchesRules, segmentMembers } from './segments';

const rows = [{ id: 'a', city: 'Dubai', annual_revenue: 5000, custom: { vip: 'yes' } }, { id: 'b', city: 'Sharjah', annual_revenue: 900, custom: {} }, { id: 'c', city: '', custom: {} }];
describe('segment rules', () => {
  it('matches on text, numbers, custom fields and tags', () => {
    expect(matchesRules(rows[0]!, [], [{ field: 'city', op: 'eq', value: ' dubai ' }])).toBe(true);
    expect(matchesRules(rows[0]!, [], [{ field: 'annual_revenue', op: 'gt', value: '1000' }])).toBe(true); expect(matchesRules(rows[1]!, [], [{ field: 'annual_revenue', op: 'gt', value: '1000' }])).toBe(false);
    expect(matchesRules(rows[0]!, [], [{ field: 'custom.vip', op: 'eq', value: 'YES' }])).toBe(true);
    expect(matchesRules(rows[2]!, [], [{ field: 'city', op: 'empty' }])).toBe(true); expect(matchesRules(rows[0]!, [], [{ field: 'city', op: 'contains', value: 'uba' }])).toBe(true);
    expect(matchesRules(rows[0]!, ['VIP'], [{ field: 'tag', op: 'has', value: 'vip' }])).toBe(true); expect(matchesRules(rows[0]!, [], [{ field: 'tag', op: 'nothas', value: 'vip' }])).toBe(true);
  });
  it('a field the person cannot read never matches, and rules are all required', () => {
    expect(matchesRules(rows[2]!, [], [{ field: 'annual_revenue', op: 'empty' }])).toBe(false); expect(matchesRules(rows[2]!, [], [{ field: 'annual_revenue', op: 'neq', value: 'x' }])).toBe(false);
    expect(matchesRules(rows[0]!, [], [{ field: 'city', op: 'eq', value: 'Dubai' }, { field: 'annual_revenue', op: 'lt', value: '10' }])).toBe(false);
  });
  it('static segments keep their picked ids, dynamic ones evaluate', () => {
    expect(segmentMembers({ kind: 'static', rules: [] }, rows, {}, ['b']).map((r) => r.id)).toEqual(['b']);
    expect(segmentMembers({ kind: 'dynamic', rules: [{ field: 'tag', op: 'has', value: 'vip' }] }, rows, { c: ['VIP'] }, []).map((r) => r.id)).toEqual(['c']);
  });
});
