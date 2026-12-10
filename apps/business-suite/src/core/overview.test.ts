import { describe, expect, it } from 'vitest';
import { changePct, crmOverview } from './overview';
import type { StageDef } from './pipeline';

const stages: StageDef[] = [{ id: 's1', name: { en: 'Qualify', ar: 'تأهيل' }, position: 1, probability: 20, category: 'pipeline', is_closed: false, is_won: false }, { id: 's2', name: { en: 'Proposal', ar: 'عرض' }, position: 2, probability: 60, category: 'best_case', is_closed: false, is_won: false },
  { id: 's3', name: { en: 'Won', ar: 'ناجحة' }, position: 3, probability: 100, category: 'closed', is_closed: true, is_won: true }, { id: 's4', name: { en: 'Lost', ar: 'خاسرة' }, position: 4, probability: 0, category: 'omitted', is_closed: true, is_won: false }];
describe('crm overview', () => {
  const opps = [{ stage_id: 's1', amount: 100_000 }, { stage_id: 's2', amount: 200_000 }, { stage_id: 's2', amount: 50_000 }, { stage_id: 's3', amount: 70_000, close_date: '2026-11-20' }, { stage_id: 's3', amount: 90_000, close_date: '2026-05-01' }, { stage_id: 's4', amount: 10_000, close_date: '2026-11-20' }];
  it('adds up open and weighted pipeline, wins in the last 90 days and the open stages', () => {
    const o = crmOverview(opps, stages, [{ created_at: '2026-12-03T00:00:00Z', status: 'new' }, { created_at: '2026-12-04T00:00:00Z', status: 'converted' }, { created_at: '2026-10-01T00:00:00Z', status: 'new' }], [{ owner_id: 'me', due_date: '2026-12-05' }, { owner_id: 'me', due_date: '2026-12-09' }, { owner_id: 'me', due_date: '2026-12-01', done_at: 'x' }, { owner_id: 'other', due_date: '2026-12-01' }], 'me', '2026-12-05');
    expect(o.open_deals).toBe(3); expect(o.open_pipeline_fils).toBe(350_000); expect(o.weighted_fils).toBe(20_000 + 120_000 + 30_000); expect(o.won_90d_fils).toBe(70_000); expect(o.won_90d).toBe(1); expect(o.new_leads_7d).toBe(1); expect(o.tasks_due).toBe(1);
    expect(o.by_stage.map((x) => [x.name_en, x.deals, x.amount])).toEqual([['Qualify', 1, 100_000], ['Proposal', 2, 250_000]]);
  });
  it('is all zeros with nothing in it', () => { const o = crmOverview([], stages, [], [], 'me', '2026-12-05'); expect(o.open_pipeline_fils).toBe(0); expect(o.by_stage.every((x) => x.deals === 0)).toBe(true); });
  it('change against the period before', () => { expect(changePct(150, 100)).toBe(50); expect(changePct(50, 100)).toBe(-50); expect(changePct(10, 0)).toBeNull(); });
});
