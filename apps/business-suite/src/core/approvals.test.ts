import { describe, expect, it } from 'vitest';
import { mayDecide, needsApproval, type ApprovalRuleDef } from './approvals';

const r = (p: Partial<ApprovalRuleDef>): ApprovalRuleDef => ({ id: 'r', name: 'R', min_discount_bp: null, min_total_fils: null, approver_kind: 'manager', approver_user_id: null, active: true, ...p });
describe('approvals', () => {
  it('trips on the biggest discount or the total, strongest rule wins, inactive ignored', () => {
    const rules = [r({ id: 'a', min_discount_bp: 1000 }), r({ id: 'b', min_discount_bp: 2000 }), r({ id: 'c', min_total_fils: 5_000_000 }), r({ id: 'd', min_discount_bp: 1, active: false })];
    expect(needsApproval(rules, { discount_bp: 0, line_discount_bps: [2500], grand_total: 1 })?.id).toBe('b'); expect(needsApproval(rules, { discount_bp: 1000, line_discount_bps: [], grand_total: 1 })?.id).toBe('a');
    expect(needsApproval(rules, { discount_bp: 0, line_discount_bps: [], grand_total: 5_000_000 })?.id).toBe('c'); expect(needsApproval(rules, { discount_bp: 999, line_discount_bps: [999], grand_total: 100 })).toBeNull();
  });
  it('the requester never decides; admin, named person or a manager above may', () => {
    const me = { id: 'm', isAdmin: false, roleSubtree: new Set(['rep']) }; const rq = { id: 'x', roleId: 'rep' };
    expect(mayDecide(r({}), me, rq)).toBe(true); expect(mayDecide(r({}), me, { id: 'm', roleId: 'rep' })).toBe(false); expect(mayDecide(r({}), me, { id: 'x', roleId: 'other' })).toBe(false);
    expect(mayDecide(r({ approver_kind: 'user', approver_user_id: 'm' }), me, { id: 'x', roleId: 'other' })).toBe(true); expect(mayDecide(r({ approver_kind: 'admin' }), { ...me, isAdmin: true }, rq)).toBe(true); expect(mayDecide(r({ approver_kind: 'admin' }), me, rq)).toBe(false);
  });
});
