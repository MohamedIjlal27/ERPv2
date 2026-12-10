// The numbers on the business overview, from the records a person may see. Pure so each rule is tested.
import { addDaysIso } from './hr';
import type { StageDef } from './pipeline';

type Rec = Record<string, unknown>;
const n = (x: unknown) => Number(x ?? 0) || 0;
export interface CrmOverview { open_deals: number; open_pipeline_fils: number; weighted_fils: number; won_90d_fils: number; won_90d: number; new_leads_7d: number; tasks_due: number; by_stage: { stage_id: string; name_en: string; name_ar: string; deals: number; amount: number }[] }
export function crmOverview(opps: Rec[], stages: StageDef[], leads: Rec[], acts: Rec[], myUserId: string, today: string): CrmOverview {
  const st = (id: unknown) => stages.find((s) => s.id === id); const open = opps.filter((o) => !st(o.stage_id)?.is_closed);
  const won = opps.filter((o) => st(o.stage_id)?.is_won && String(o.close_date ?? '') >= addDaysIso(today, -90) && String(o.close_date ?? '') <= today);
  return {
    open_deals: open.length, open_pipeline_fils: open.reduce((s, o) => s + n(o.amount), 0), weighted_fils: Math.round(open.reduce((s, o) => s + n(o.amount) * ((st(o.stage_id)?.probability ?? 0) / 100), 0)),
    won_90d_fils: won.reduce((s, o) => s + n(o.amount), 0), won_90d: won.length, new_leads_7d: leads.filter((l) => String(l.created_at ?? '').slice(0, 10) >= addDaysIso(today, -7) && l.status !== 'converted').length,
    tasks_due: acts.filter((a) => a.owner_id === myUserId && !a.done_at && a.due_date && String(a.due_date) <= today).length,
    by_stage: stages.filter((s) => !s.is_closed).sort((a, b) => a.position - b.position).map((s) => { const xs = open.filter((o) => o.stage_id === s.id); return { stage_id: s.id, name_en: s.name.en, name_ar: s.name.ar, deals: xs.length, amount: xs.reduce((t, o) => t + n(o.amount), 0) }; }),
  };
}
/** change against the previous period, as whole percent; null when there was nothing before to compare with */
export const changePct = (now: number, before: number): number | null => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
