import { describe, expect, it } from 'vitest';
import { allocateTips, DEFAULT_TIP_RULES, splitExact, validateTipRules, type TipRules } from './tips';

const sum = (a: { amountMinor: number }[]) => a.reduce((s, x) => s + x.amountMinor, 0);
const team = [{ staffId: 'b-maya', role: 'waiter' as const }, { staffId: 'a-omar', role: 'waiter' as const }, { staffId: 'c-aisha', role: 'cashier' as const }];
const tips = [{ staffId: 'b-maya', amountMinor: 1000 }, { staffId: 'a-omar', amountMinor: 333 }, { staffId: null, amountMinor: 50 }];

describe('tip allocation', () => {
  it('individual keeps each server’s own tips', () => {
    const r = allocateTips(tips, team, DEFAULT_TIP_RULES);
    expect(r).toEqual(expect.arrayContaining([{ staffId: 'b-maya', amountMinor: 1000 }, { staffId: 'a-omar', amountMinor: 333 }, { staffId: null, amountMinor: 50 }]));
    expect(sum(r)).toBe(1383);
  });
  it('equal pool splits to the fil and never loses or invents money', () => {
    const r = allocateTips(tips, team, { ...DEFAULT_TIP_RULES, mode: 'pooled_equal' });
    expect(sum(r)).toBe(1383);
    expect(r.map((x) => x.amountMinor).sort()).toEqual([461, 461, 461]);
  });
  it('odd amounts: the extra fils go to the earliest ids, the same way every time', () => {
    const rules: TipRules = { ...DEFAULT_TIP_RULES, mode: 'pooled_equal' };
    const a = allocateTips([{ staffId: 'x', amountMinor: 1000 }], team, rules);
    const b = allocateTips([{ staffId: 'x', amountMinor: 1000 }], [...team].reverse(), rules);
    expect(a).toEqual(b);
    expect(a.map((x) => [x.staffId, x.amountMinor])).toEqual([['a-omar', 334], ['b-maya', 333], ['c-aisha', 333]]);
  });
  it('weighted pool: a cashier at half weight gets half a waiter’s share', () => {
    const r = allocateTips([{ staffId: 'x', amountMinor: 1000 }], team, { ...DEFAULT_TIP_RULES, mode: 'pooled_weighted' });
    expect(Object.fromEntries(r.map((x) => [x.staffId, x.amountMinor]))).toEqual({ 'a-omar': 400, 'b-maya': 400, 'c-aisha': 200 });
  });
  it('roles at weight 0 are left out; with nobody eligible the pool stays unallocated', () => {
    const rules: TipRules = { mode: 'pooled_weighted', weights: { owner: 0, manager: 0, cashier: 0, waiter: 0 } };
    expect(allocateTips([{ staffId: 'x', amountMinor: 500 }], team, rules)).toEqual([{ staffId: null, amountMinor: 500 }]);
    expect(allocateTips([], team, { ...DEFAULT_TIP_RULES, mode: 'pooled_equal' }).every((x) => x.amountMinor === 0)).toBe(true);
  });
  it('splitExact is exact for awkward numbers', () => {
    for (const total of [1, 7, 99, 1001, 123_457]) for (const w of [[1, 1, 1], [1, 0.5, 0.5, 2], [3, 1]]) expect(splitExact(total, w).reduce((s, x) => s + x, 0)).toBe(total);
  });
  it('an equal pool leaves out roles with a share of 0 (owners and managers by default)', () => {
    const staff = [...team, { staffId: 'z-owner', role: 'owner' as const }, { staffId: 'y-mgr', role: 'manager' as const }];
    const r = allocateTips([{ staffId: 'x', amountMinor: 900 }], staff, { ...DEFAULT_TIP_RULES, mode: 'pooled_equal' });
    expect(r.map((x) => x.staffId).sort()).toEqual(['a-omar', 'b-maya', 'c-aisha']);
    expect(sum(r)).toBe(900);
  });
  it('validates rules', () => {
    expect(validateTipRules(DEFAULT_TIP_RULES)).toEqual([]);
    expect(validateTipRules({ mode: 'pooled_weighted', weights: { owner: 0, manager: 0, cashier: 0, waiter: 0 } })).toEqual(['NO_ONE_IN_POOL']);
    expect(validateTipRules({ mode: 'pooled_equal', weights: { owner: 0, manager: 0, cashier: 0, waiter: 0 } })).toEqual(['NO_ONE_IN_POOL']);
    expect(validateTipRules({ mode: 'individual', weights: { ...DEFAULT_TIP_RULES.weights, waiter: -1 } })).toEqual(['WEIGHT']);
    expect(validateTipRules({ mode: 'weird' as never, weights: DEFAULT_TIP_RULES.weights })).toEqual(['MODE']);
  });
});
