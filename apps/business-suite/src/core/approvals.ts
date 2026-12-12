export interface ApprovalRuleDef { id: string; name: string; min_discount_bp: number | null; min_total_fils: number | null; approver_kind: 'manager' | 'admin' | 'user'; approver_user_id: string | null; active: boolean }
export interface QuoteFacts { discount_bp: number; line_discount_bps: number[]; grand_total: number }

/** The strongest active rule a quote trips, or null. The effective discount is the larger of the quote discount and the biggest line discount. */
export function needsApproval(rules: ApprovalRuleDef[], q: QuoteFacts): ApprovalRuleDef | null {
  const eff = Math.max(q.discount_bp, ...q.line_discount_bps, 0);
  const hit = rules.filter((r) => r.active && ((r.min_discount_bp !== null && eff >= r.min_discount_bp) || (r.min_total_fils !== null && q.grand_total >= r.min_total_fils)));
  return hit.sort((a, b) => (b.min_discount_bp ?? 0) - (a.min_discount_bp ?? 0))[0] ?? null;
}

/** Who may decide: never the requester; an administrator; the named person; or someone above the requester in the role tree. */
export function mayDecide(rule: Pick<ApprovalRuleDef, 'approver_kind' | 'approver_user_id'> | null, me: { id: string; isAdmin: boolean; roleSubtree: Set<string> }, requester: { id: string; roleId: string | null }): boolean {
  if (me.id === requester.id) return false;
  if (me.isAdmin) return true;
  if (!rule) return false;
  if (rule.approver_kind === 'user') return rule.approver_user_id === me.id;
  if (rule.approver_kind === 'manager') return !!requester.roleId && me.roleSubtree.has(requester.roleId);
  return false;
}
