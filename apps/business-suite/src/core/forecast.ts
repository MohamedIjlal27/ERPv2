import { periodRange } from '@kit/dates';
import { roleSubtree, type Role } from './permissions';
import type { Fils } from './money';
import type { ForecastQuota, Opportunity } from './records';

export interface Buckets { closed: Fils; commit: Fils; best_case: Fils; pipeline: Fils; count: number }
export interface ForecastRow { user_id: string; role_id: string | null; own: Buckets; team: Buckets; quota: Fils; team_quota: Fils; attainment_bp: number | null; projected: Fils; best: Fils }
const zero = (): Buckets => ({ closed: 0, commit: 0, best_case: 0, pipeline: 0, count: 0 });
const add = (a: Buckets, b: Buckets): Buckets => ({ closed: a.closed + b.closed, commit: a.commit + b.commit, best_case: a.best_case + b.best_case, pipeline: a.pipeline + b.pipeline, count: a.count + b.count });

/**
 * Forecast for a month or quarter ("2026-Q4", "2026-12"). Opportunities count in the period of their close date. Lost deals ("omitted") never count.
 * Each person has their own numbers and a team number that rolls up everyone below them in the role hierarchy. Attainment = closed / quota, in basis points.
 * "projected" = closed + commit; "best" = projected + best case.
 */
export function forecast(opps: Opportunity[], users: { id: string; roleId: string | null }[], roles: Role[], quotas: ForecastQuota[], period: string): ForecastRow[] {
  const { from, to } = periodRange(period);
  const own = new Map<string, Buckets>(users.map((u) => [u.id, zero()]));
  for (const o of opps) {
    if (!o.owner_id || !own.has(o.owner_id) || o.forecast_category === 'omitted' || o.close_date < from || o.close_date > to) continue;
    const b = own.get(o.owner_id)!;
    b[o.forecast_category] += o.amount; b.count += 1;
  }
  const quota = (uid: string) => quotas.find((q) => q.user_id === uid && q.period === period)?.amount ?? 0;
  return users.map((u): ForecastRow => {
    const below = roleSubtree(roles, u.roleId);
    const members = users.filter((m) => m.id === u.id || (m.roleId !== null && m.roleId !== u.roleId && below.has(m.roleId)));
    const team = members.reduce((acc, m) => add(acc, own.get(m.id)!), zero());
    const team_quota = members.reduce((s, m) => s + quota(m.id), 0);
    return {
      user_id: u.id, role_id: u.roleId, own: own.get(u.id)!, team, quota: quota(u.id), team_quota,
      attainment_bp: team_quota > 0 ? Math.round((team.closed / team_quota) * 10_000) : null, projected: team.closed + team.commit, best: team.closed + team.commit + team.best_case,
    };
  });
}
