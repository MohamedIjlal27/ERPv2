/** Loyalty maths, same as the database functions. Points are whole numbers; money is in fils. */
export interface TierDef { id: string; name: string; min_points: number; multiplier_bp: number }
export interface LedgerRow { id: string; kind: 'earn' | 'visit' | 'redeem' | 'adjust' | 'expire' | 'reverse'; points: number; created_at: string; reverses?: string | null }
export const earnPoints = (amountFils: number, perAed: number, multBp: number) => Math.floor((amountFils / 100) * perAed * multBp / 10000);
export const tierFor = (tiers: TierDef[], earned12m: number): TierDef | null => [...tiers].filter((t) => t.min_points <= earned12m).sort((a, b) => b.min_points - a.min_points)[0] ?? null;
export const balanceOf = (rows: Pick<LedgerRow, 'points'>[]) => rows.reduce((s, r) => s + r.points, 0);
export const earned12m = (rows: LedgerRow[], now: Date) => rows.filter((r) => (r.kind === 'earn' || r.kind === 'visit') && Date.parse(r.created_at) > now.getTime() - 365 * 86400000).reduce((s, r) => s + r.points, 0);
/** Points older than the window that were not used up, oldest used first. */
export function expiring(rows: LedgerRow[], months: number, now: Date): number {
  const cut = new Date(now); cut.setUTCMonth(cut.getUTCMonth() - months);
  const old = rows.filter((r) => r.points > 0 && r.kind !== 'reverse' && Date.parse(r.created_at) < cut.getTime()).reduce((s, r) => s + r.points, 0);
  const used = -rows.filter((r) => r.points < 0 && r.kind !== 'expire').reduce((s, r) => s + r.points, 0); const gone = -rows.filter((r) => r.kind === 'expire').reduce((s, r) => s + r.points, 0);
  return Math.min(Math.max(0, old - used - gone), balanceOf(rows));
}
export const redeemValue = (points: number, filsPer100: number) => (points / 100) * filsPer100;
