import { ApiError, type ModuleKey } from '../types';
import { moduleClosed } from './index';

/** Demo store version of the database rule: a module switched off on every channel answers FORBIDDEN for its data, administrators included. */
type Pick = ModuleKey | ((method: string, args: unknown[]) => ModuleKey | null);
export function gate<T extends object>(target: T, pick: Pick, nested: Record<string, ModuleKey> = {}): T {
  return new Proxy(target, {
    get(t, prop, recv) {
      const v = Reflect.get(t, prop, recv); if (typeof prop !== 'string') return v;
      if (v && typeof v === 'object' && nested[prop]) return gate(v as object, nested[prop]);
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => { const m = typeof pick === 'function' ? pick(prop, args) : pick; if (m && moduleClosed(m)) return Promise.reject(new ApiError('FORBIDDEN', 'module_off')); return (v as (...a: unknown[]) => unknown).apply(t, args); };
    },
  });
}
const CRM_FLAT = /^(list|get|timeline|quoteLines|create|update|remove|convertLead|moveStage|saveQuote|setQuoteStatus|logActivity|addNote|duplicates|forecast|runReport|reports|saveReport|deleteReport|importValidate|importCommit|exportCsv|scoreLead|suggestions|stages|saveStage|deleteStage|reorderStage|assignmentRules|.*AssignmentRule|teams|saveTeam|setTeamMembers|deleteTeam|layouts|saveLayout|deleteLayout|customFields|saveCustomField|deleteCustomField|.*Dashboard.*|.*Quota.*|.*Tag|tags|recordTags|.*Segment.*|segments|.*Duplicate.*|.*Merge.*|merges|.*Approval.*|approvals)$/;
/** the main API mixes CRM calls with sign-in, people and setup calls; only the CRM ones are gated */
export const gateCore = <T extends object>(api: T): T => gate(api, (m) => (CRM_FLAT.test(m) ? 'crm' : null), { loyalty: 'crm', inbox: 'crm', outreach: 'crm', collab: 'crm', automation: 'crm', platform: 'crm', studio: 'crm', booking: 'crm' });
