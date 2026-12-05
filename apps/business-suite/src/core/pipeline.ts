import { daysBetween, dubaiDate } from '@kit/dates';
import { roundHalfEven } from './money';
import type { ForecastCategory, Opportunity } from './records';

export interface StageDef {
  id: string; name: { en: string; ar: string }; position: number; probability: number;
  category: ForecastCategory; is_closed: boolean; is_won: boolean;
}
export const DEFAULT_STAGES: Omit<StageDef, 'id'>[] = [
  { name: { en: 'Prospecting', ar: 'استكشاف' }, position: 1, probability: 10, category: 'pipeline', is_closed: false, is_won: false },
  { name: { en: 'Qualification', ar: 'تأهيل' }, position: 2, probability: 25, category: 'pipeline', is_closed: false, is_won: false },
  { name: { en: 'Proposal', ar: 'عرض' }, position: 3, probability: 50, category: 'best_case', is_closed: false, is_won: false },
  { name: { en: 'Negotiation', ar: 'تفاوض' }, position: 4, probability: 75, category: 'commit', is_closed: false, is_won: false },
  { name: { en: 'Closed won', ar: 'مغلقة بنجاح' }, position: 5, probability: 100, category: 'closed', is_closed: true, is_won: true },
  { name: { en: 'Closed lost', ar: 'مغلقة بخسارة' }, position: 6, probability: 0, category: 'omitted', is_closed: true, is_won: false },
];

export type MoveError = 'STALE_VERSION' | 'UNKNOWN_STAGE' | 'LOST_REASON_REQUIRED' | 'SAME_STAGE';
export interface MoveResult {
  patch: Pick<Opportunity, 'stage_id' | 'probability' | 'forecast_category' | 'is_closed' | 'is_won' | 'lost_reason' | 'last_stage_change_at' | 'close_date' | 'expected_revenue' | 'version'>;
  history: { from_stage_id: string; to_stage_id: string; amount: number; close_date: string };
}
export const expectedRevenue = (amount: number, probability: number): number => roundHalfEven((amount * probability) / 100);

/**
 * Move an opportunity to another stage. The caller passes the version it read; if somebody else moved the card first, the move is refused
 * (STALE_VERSION) instead of silently overwriting. Closing sets the close date to today; closing lost needs a reason; re-opening clears it.
 */
export function moveStage(opp: Opportunity, toStageId: string, stages: StageDef[], version: number, lostReason: string | undefined, now: Date): { ok: true; result: MoveResult } | { ok: false; error: MoveError } {
  if (opp.version !== version) return { ok: false, error: 'STALE_VERSION' };
  const to = stages.find((s) => s.id === toStageId);
  if (!to) return { ok: false, error: 'UNKNOWN_STAGE' };
  if (to.id === opp.stage_id) return { ok: false, error: 'SAME_STAGE' };
  const lost = to.is_closed && !to.is_won;
  if (lost && !(lostReason ?? '').trim()) return { ok: false, error: 'LOST_REASON_REQUIRED' };
  const close_date = to.is_closed ? dubaiDate(now) : opp.close_date;
  return {
    ok: true,
    result: {
      patch: {
        stage_id: to.id, probability: to.probability, forecast_category: to.category, is_closed: to.is_closed, is_won: to.is_won,
        lost_reason: lost ? lostReason!.trim() : '', last_stage_change_at: now.toISOString(), close_date,
        expected_revenue: expectedRevenue(opp.amount, to.probability), version: opp.version + 1,
      },
      history: { from_stage_id: opp.stage_id, to_stage_id: to.id, amount: opp.amount, close_date },
    },
  };
}

export const daysInStage = (opp: Pick<Opportunity, 'last_stage_change_at'>, now: Date): number => Math.max(0, daysBetween(dubaiDate(opp.last_stage_change_at), dubaiDate(now)));
export const isStuck = (opp: Opportunity, now: Date, limitDays = 14): boolean => !opp.is_closed && daysInStage(opp, now) > limitDays;

export interface StageTotal { stage_id: string; count: number; amount: number; weighted: number }
export function pipelineTotals(opps: Opportunity[], stages: StageDef[]): StageTotal[] {
  return [...stages].sort((a, b) => a.position - b.position).map((s) => {
    const rows = opps.filter((o) => o.stage_id === s.id);
    return { stage_id: s.id, count: rows.length, amount: rows.reduce((t, o) => t + o.amount, 0), weighted: rows.reduce((t, o) => t + expectedRevenue(o.amount, s.probability), 0) };
  });
}
