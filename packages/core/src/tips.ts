import type { Minor } from './money';
import type { StaffRole } from './permissions';

/** individual: each server keeps their own tables' tips. pooled_equal: roles with a share above 0 split equally. pooled_weighted: split by role share. */
export type TipMode = 'individual' | 'pooled_equal' | 'pooled_weighted';
export const TIP_MODES: readonly TipMode[] = ['individual', 'pooled_equal', 'pooled_weighted'];

export interface TipRules {
  mode: TipMode;
  /** share of the pool per role (pooled_weighted); 0 = the role is not in the pool */
  weights: Record<StaffRole, number>;
}
export const DEFAULT_TIP_RULES: TipRules = { mode: 'individual', weights: { owner: 0, manager: 0, cashier: 0.5, waiter: 1 } };

export type TipRuleError = 'MODE' | 'WEIGHT' | 'NO_ONE_IN_POOL';

export function validateTipRules(r: TipRules): TipRuleError[] {
  const e: TipRuleError[] = [];
  if (!TIP_MODES.includes(r.mode)) e.push('MODE');
  const ws = Object.values(r.weights);
  if (ws.some((w) => !Number.isFinite(w) || w < 0 || w > 10)) e.push('WEIGHT');
  if (r.mode !== 'individual' && !ws.some((w) => w > 0)) e.push('NO_ONE_IN_POOL');
  return e;
}

export interface TipAllocation { staffId: string | null; amountMinor: Minor }

/** Splits `total` over `weights` so the parts add up exactly; ties go to the earlier entry (stable, repeatable). */
export function splitExact(total: Minor, weights: readonly number[]): Minor[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!(sum > 0) || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map((x) => Math.floor(x + 1e-9));
  let left = total - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => [x - Math.floor(x + 1e-9), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (left <= 0) break; out[i]! += 1; left--; }
  return out;
}

/**
 * Who gets what. `attributed` is each person's own tables' tips (null = tips with no server).
 * `eligible` is everyone who can share a pool (active staff of the roles in the pool).
 * Individual mode returns the attributed tips untouched. Pooled modes add up every tip and split it, so
 * the total never changes: money in = money out. If nobody is eligible the pool stays unallocated (null).
 */
export function allocateTips(attributed: readonly TipAllocation[], eligible: readonly { staffId: string; role: StaffRole }[], rules: TipRules): TipAllocation[] {
  const total = attributed.reduce((s, a) => s + a.amountMinor, 0);
  if (rules.mode === 'individual') {
    const byStaff = new Map<string | null, number>();
    for (const a of attributed) byStaff.set(a.staffId, (byStaff.get(a.staffId) ?? 0) + a.amountMinor);
    return [...byStaff.entries()].map(([staffId, amountMinor]) => ({ staffId, amountMinor }));
  }
  // a role with a share of 0 is not in the pool; in an equal pool everyone who is in gets the same
  const members = [...eligible].sort((a, b) => a.staffId.localeCompare(b.staffId))
    .map((m) => ({ ...m, w: (rules.weights[m.role] ?? 0) > 0 ? (rules.mode === 'pooled_equal' ? 1 : rules.weights[m.role]) : 0 }))
    .filter((m) => m.w > 0);
  if (!members.length) return total ? [{ staffId: null, amountMinor: total }] : [];
  const parts = splitExact(total, members.map((m) => m.w));
  return members.map((m, i) => ({ staffId: m.staffId, amountMinor: parts[i]! }));
}
