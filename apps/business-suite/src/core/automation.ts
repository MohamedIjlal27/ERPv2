// Automation rules: "when this happens to a record and these conditions hold, do this". The database has the same logic in SQL; both are tested with the same cases.
export type AutoTrigger = 'lead_created' | 'opportunity_created' | 'opportunity_stage_changed';
export type AutoAction = 'create_task' | 'set_field' | 'send_email';
export type CondOp = 'eq' | 'neq' | 'contains' | 'gt' | 'lt' | 'empty' | 'not_empty';
export interface Condition { field: string; op: CondOp; value?: string }
export interface AutomationRule { id: string; name: string; active: boolean; trigger: AutoTrigger; conditions: Condition[]; action: AutoAction; params: Record<string, string | number>; version: number }
export interface AutomationRun { id: string; rule_name: string; record_type: string; record_id: string; ok: boolean; detail: string; at: string }
export interface OutboxRow { id: string; kind: string; to_email: string; status: 'queued' | 'sent' | 'failed' | 'skipped'; attempts: number; last_error: string | null; created_at: string; sent_at: string | null }
export const OPS: CondOp[] = ['eq', 'neq', 'contains', 'gt', 'lt', 'empty', 'not_empty'];
export const TRIGGER_OBJECT: Record<AutoTrigger, 'lead' | 'opportunity'> = { lead_created: 'lead', opportunity_created: 'opportunity', opportunity_stage_changed: 'opportunity' };
export const SETTABLE: Record<'lead' | 'opportunity', string[]> = { lead: ['status', 'rating', 'source'], opportunity: ['next_step', 'type'] };
const NUM = /^-?[0-9.]+$/; const EMAIL = /^[^\s@]+@[^\s@]+$/;

export function conditionsMatch(row: Record<string, unknown>, conds: Condition[]): boolean {
  for (const c of conds) {
    const v = row[c.field] === null || row[c.field] === undefined ? '' : String(row[c.field]); const w = c.value ?? '';
    const ok = c.op === 'eq' ? v.toLowerCase() === w.toLowerCase() : c.op === 'neq' ? v.toLowerCase() !== w.toLowerCase() : c.op === 'contains' ? v.toLowerCase().includes(w.toLowerCase())
      : c.op === 'gt' ? NUM.test(v) && NUM.test(w) && Number(v) > Number(w) : c.op === 'lt' ? NUM.test(v) && NUM.test(w) && Number(v) < Number(w) : c.op === 'empty' ? v === '' : c.op === 'not_empty' ? v !== '' : false;
    if (!ok) return false;
  }
  return true;
}
/** fills {{field}} from the record (text and numbers only, 200 characters at most); unknown placeholders vanish */
export function renderTemplate(text: string, row: Record<string, unknown>): string {
  let out = text; for (const [k, v] of Object.entries(row)) if (typeof v === 'string' || typeof v === 'number') out = out.split(`{{${k}}}`).join(String(v).slice(0, 200));
  return out.replace(/\{\{[a-z_]+\}\}/g, '');
}
/** null when the rule is valid, else which part is wrong */
export function validateRule(r: Pick<AutomationRule, 'name' | 'trigger' | 'conditions' | 'action' | 'params'>): string | null {
  if (!r.name.trim() || r.name.trim().length > 100) return 'name'; if (!(r.trigger in TRIGGER_OBJECT)) return 'trigger';
  if (r.conditions.length > 10 || r.conditions.some((c) => !/^[a-z_]{1,40}$/.test(c.field) || !OPS.includes(c.op))) return 'conditions';
  const p = r.params;
  if (r.action === 'create_task') { const d = Number(p.due_in_days ?? 0); if (!String(p.subject ?? '').trim() || !Number.isInteger(d) || d < 0 || d > 365 || !['task', 'call'].includes(String(p.kind ?? 'task'))) return 'params'; }
  else if (r.action === 'set_field') { if (!SETTABLE[TRIGGER_OBJECT[r.trigger]].includes(String(p.field ?? '')) || p.value === undefined) return 'params'; }
  else if (r.action === 'send_email') { if (!String(p.subject ?? '').trim() || String(p.body ?? '').length > 4000 || !['owner', 'address'].includes(String(p.to ?? '')) || (p.to === 'address' && !EMAIL.test(String(p.address ?? '')))) return 'params'; }
  else return 'action';
  return null;
}
