import { addDays, dubaiDate } from '@kit/dates';
import { diffRecords, type AuditEntry } from '@/core/audit';
import { autoMap, IMPORT_FIELDS, parseCsv, toCsv, validateImport } from '@/core/csv';
import { canChangeType, validateCustom, validKey, type CustomFieldDef } from '@/core/customFields';
import { forecast } from '@/core/forecast';
import { conditionsMatch, renderTemplate, validateRule, type AutoTrigger, type AutomationRule, type AutomationRun, type OutboxRow } from '@/core/automation';
import { assignOwner, findAccountDuplicates, findPersonDuplicates, normalizeEmail, planConversion } from '@/core/leads';
import { expectedRevenue, moveStage as coreMove } from '@/core/pipeline';
import { can, type Action, canDeleteRecord, canEditRecord, canSeeRecord, fieldAccess, forbiddenWrites, maskRecord, roleSubtree, SECURABLE, withCustomSecurable, type AccessContext, type Principal } from '@/core/permissions';
import { anonymiseContact, anonymiseLead } from '@/core/privacy';
import { canMoveQuote, quoteEditable, quoteNumber, quoteTotals, validateQuote } from '@/core/quote';
import type { Account, Activity, Contact, Lead, Opportunity, Quote, QuoteLine } from '@/core/records';
import { runReport as coreRun, validateReport, REPORT_FIELDS } from '@/core/reports';
import { fakeLlm, leadFeatures, opportunitySummary, type LlmAdapter } from '@/core/scoring';
import { ApiError, ATTACH_TYPES, MODULES, OBJECTS, type ModuleFlags, type ModuleKey, type AttachParent, type DataApi, type FilesApi, type ObjectName, type Row, type SessionInfo, type UserRow } from '../types';
import { mayDecide, needsApproval } from '@/core/approvals';
import { emptyBk, fakeBooking } from './booking';
import { emptySt, fakeStudio } from './studio';
import { emptyLo, fakeLoyalty } from './loyalty';
import { ensureGr } from './growth';
import { fakeInbox } from './inbox';
import { fakeOutreach } from './outreach';
import { fakeCollab } from './collab';
import { fakeAutomation, queueHook } from './automation';
import { fakePlatform } from './platform';
import { duplicatePairs, pairKey, type DupPair } from '@/core/dupes';
import { RULE_OPS, segmentMembers, type SegmentRule } from '@/core/segments';
import { seed, type Db } from './seed';

const KEY = 'bs:fake:v4';
let db: Db = load();
const listeners = new Set<() => void>();
let llm: LlmAdapter = fakeLlm;
export const setLlm = (a: LlmAdapter) => { llm = a; };

function load(): Db {
  try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 4) return p; } } catch { /* corrupt or blocked: start fresh */ }
  return seed();
}
function persist() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* storage full or blocked */ } }
function save() { persist(); listeners.forEach((f) => f()); }
export function resetDb(now = new Date()) { db = seed(now); save(); }
const clone = <T,>(x: T): T => structuredClone(x);
const nowIso = () => new Date().toISOString();
const id = (p: string) => `${p}-${++db.seq}`;
const this_id = id;
const wait = () => Promise.resolve();

// ---------------------------------------------------------------- who is calling, and what they may do
function me(): { user: UserRow; p: Principal; ctx: AccessContext } {
  const user = db.users.find((u) => u.id === db.session && u.active);
  if (!user) throw new ApiError('FORBIDDEN', 'signed_out');
  return { user, p: { id: user.id, roleId: user.role_id, isAdmin: user.is_admin, setIds: user.set_ids, active: user.active }, ctx: ctxNow() };
}
const ctxNow = (): AccessContext => ({ teams: (db.teams ?? []).map((t) => ({ id: t.id, sharing: t.sharing, memberIds: t.memberIds })), roles: db.roles, sets: db.sets, users: db.users.map((u) => ({ id: u.id, roleId: u.role_id })), securable: withCustomSecurable(SECURABLE, db.defs) });
const admin = () => { const m = me(); if (!m.user.is_admin) throw new ApiError('FORBIDDEN'); return m; };
/** an administrator, or a delegated access manager who may not touch administrators, other managers or themselves */
const manager = (target?: string) => { const m = me(); if (m.user.is_admin) return m; if (!m.user.can_manage_access) throw new ApiError('FORBIDDEN'); if (target) { const t = db.users.find((x) => x.id === target); if (t && (t.is_admin || t.can_manage_access || t.id === m.user.id)) throw new ApiError('FORBIDDEN'); } return m; };
const modulesFor = (u: UserRow): Record<ModuleKey, ModuleFlags> => Object.fromEntries(MODULES.map((k) => { const c = db.companyModules?.[k]; const p = u.modules?.[k]; return [k, { web: (c?.web ?? true) && (p?.web ?? true), mobile: (c?.mobile ?? true) && (p?.mobile ?? true), desktop: (c?.desktop ?? true) && (p?.desktop ?? true) }]; })) as Record<ModuleKey, ModuleFlags>;

/** a module is closed for data when it is off on web, mobile and desktop for this person (the database rule, module_closed) */
export const moduleClosed = (m: ModuleKey): boolean => { const u = db.users.find((x) => x.id === db.session && x.active); const f = u ? modulesFor(u)[m] : (() => { const c = db.companyModules?.[m]; return { web: c?.web ?? true, mobile: c?.mobile ?? true, desktop: c?.desktop ?? true }; })(); return !f.web && !f.mobile && !f.desktop; };
type AnyRow = Record<string, unknown> & { id: string; owner_id: string | null; version: number; custom: Record<string, unknown>; created_at: string; updated_at: string };
const coll = (o: ObjectName): AnyRow[] => ({ lead: db.leads, account: db.accounts, contact: db.contacts, opportunity: db.opportunities, quote: db.quotes, product: db.products, activity: db.activities })[o] as unknown as AnyRow[];

/** columns each object accepts from a client (anything else is "unknown", never silently ignored) */
const WRITABLE: Record<ObjectName, string[]> = {
  lead: ['first_name', 'last_name', 'company_name', 'title', 'email', 'phone', 'mobile', 'source', 'status', 'rating', 'industry', 'employees', 'annual_revenue', 'country', 'city', 'description', 'do_not_call', 'email_opt_out', 'owner_id', 'custom'],
  account: ['name', 'parent_id', 'type', 'industry', 'employees', 'annual_revenue', 'website', 'phone', 'billing_city', 'billing_country', 'trn', 'owner_id', 'custom'],
  contact: ['account_id', 'first_name', 'last_name', 'title', 'email', 'phone', 'mobile', 'reports_to_id', 'do_not_call', 'email_opt_out', 'owner_id', 'custom'],
  opportunity: ['account_id', 'primary_contact_id', 'name', 'amount', 'close_date', 'type', 'lead_source', 'next_step', 'price_list_id', 'owner_id', 'custom', 'stage_id'],
  quote: [], product: ['sku', 'name_en', 'name_ar', 'family', 'unit_price', 'cost', 'active', 'owner_id', 'custom'],
  activity: ['kind', 'subject', 'due_date', 'done_at', 'related_type', 'related_id', 'description', 'owner_id', 'custom'],
};

function visible(o: ObjectName, row: AnyRow): boolean {
  const { p, ctx } = me();
  if (o === 'product') return can(p, ctx, 'product', 'read');
  return canSeeRecord(p, ctx, o, row.owner_id);
}
function mask(o: ObjectName, row: AnyRow): Row {
  const { p, ctx } = me();
  const out = maskRecord(row, o, p, ctx) as Record<string, unknown>;
  if (o === 'quote' && !fieldAccess(p, ctx, 'quote', 'grand_total').read) for (const k of ['subtotal', 'discount_total', 'net', 'vat', 'grand_total']) delete out[k];
  return clone(out) as Row;
}
const canAssign = (userId: string): boolean => {
  const { p, ctx, user } = me();
  const target = db.users.find((u) => u.id === userId && u.active);
  if (!target) return false;
  if (user.is_admin || userId === p.id) return true;
  const below = roleSubtree(ctx.roles, p.roleId); if (p.roleId) below.delete(p.roleId);
  return !!target.role_id && below.has(target.role_id);
};
function audit(action: AuditEntry['action'], object: string, recordId: string, beforeIn: object | null, afterIn: object | null, note?: string) {
  const before = beforeIn as Record<string, unknown> | null; const after = afterIn as Record<string, unknown> | null;
  const d = action === 'update' ? diffRecords(before, after) : { before: before ?? undefined, after: after ?? undefined };
  if (action === 'update' && !Object.keys(d.after ?? {}).length && !Object.keys(d.before ?? {}).length) return;
  db.audit.unshift({ id: id('au'), at: nowIso(), actorId: db.session, action, object, recordId, before: (d.before as Record<string, unknown>) ?? null, after: (d.after as Record<string, unknown>) ?? null, note });
}

/** an account's parent must be one of ours and may not loop back to it */
function parentCheck(selfId: string | null, parentId: string | null | undefined) {
  if (!parentId) return;
  if (!db.accounts.some((a) => a.id === parentId)) throw new ApiError('INVALID_INPUT', 'parent_id');
  let up: string | null = parentId; let n = 0;
  while (up && n++ < 50) { if (selfId && up === selfId) throw new ApiError('ACCOUNT_CYCLE'); up = (db.accounts.find((a) => a.id === up) as { parent_id?: string | null } | undefined)?.parent_id ?? null; }
}

/** shared by create and update: unknown and protected keys, field-level security, custom field rules */
function checkValues(o: ObjectName, values: Record<string, unknown>, existingCustom: Record<string, unknown>, creating: boolean) {
  const { p, ctx } = me();
  const bad: string[] = [];
  for (const k of Object.keys(values)) {
    if (!WRITABLE[o].includes(k)) bad.push(`${['id', 'company_id', 'created_at', 'updated_at', 'version', 'score', 'converted_at', 'probability', 'forecast_category', 'is_closed', 'is_won', 'lost_reason', 'expected_revenue', 'synced_quote_id', 'last_stage_change_at', 'anonymised_at'].includes(k) ? 'protected' : 'unknown'}:${k}`);
    else if (k === 'stage_id' && !creating) bad.push('protected:stage_id');
  }
  if (o === 'lead' && values.status === 'converted') bad.push('protected:status');
  if (bad.length) throw new ApiError('INVALID_INPUT', bad.join(','));
  const denied = forbiddenWrites(Object.keys(values).filter((k) => k !== 'custom'), o, p, ctx);
  if (denied.length) throw new ApiError('FORBIDDEN_FIELD', denied[0]);
  const custom = (values.custom ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(custom)) if (!fieldAccess(p, ctx, o, `custom.${k}`).edit) throw new ApiError('FORBIDDEN_FIELD', `custom.${k}`);
  if ('custom' in values || creating) {
    const errs = validateCustom(db.defs.filter((d) => d.object === o), { ...existingCustom, ...custom });
    if (Object.keys(errs).length) throw new ApiError('INVALID_INPUT', Object.entries(errs).map(([k, c]) => `${k}:${c}`).join(','));
  }
}

const stageFields = (stageId: string, amount: number) => {
  const st = db.stages.find((s) => s.id === stageId);
  if (!st) throw new ApiError('UNKNOWN_STAGE');
  return { stage_id: st.id, probability: st.probability, forecast_category: st.category, is_closed: st.is_closed, is_won: st.is_won, expected_revenue: expectedRevenue(amount, st.probability) };
};

function blank(o: ObjectName, owner: string, v: Record<string, unknown>): AnyRow {
  const at = nowIso();
  const common = { id: id({ lead: 'ld', account: 'ac', contact: 'ct', opportunity: 'op', quote: 'qt', product: 'pr', activity: 'av' }[o]), company_id: db.company.id, owner_id: owner, created_at: at, updated_at: at, custom: {}, version: 1 };
  const defaults: Record<ObjectName, Record<string, unknown>> = {
    lead: { first_name: '', last_name: '', company_name: '', title: '', email: '', phone: '', mobile: '', source: '', status: 'new', rating: null, industry: '', employees: null, annual_revenue: null, country: 'AE', city: '', description: '', score: null, do_not_call: false, email_opt_out: false, converted_at: null, converted_account_id: null, converted_contact_id: null, converted_opportunity_id: null },
    account: { name: '', parent_id: null, type: '', industry: '', employees: null, annual_revenue: null, website: '', phone: '', billing_city: '', billing_country: 'AE', trn: '', anonymised_at: null },
    contact: { account_id: null, first_name: '', last_name: '', title: '', email: '', phone: '', mobile: '', reports_to_id: null, do_not_call: false, email_opt_out: false, anonymised_at: null },
    opportunity: { account_id: '', primary_contact_id: null, name: '', amount: 0, close_date: '', type: '', lead_source: '', next_step: '', last_stage_change_at: at, price_list_id: null, synced_quote_id: null, lost_reason: '' },
    quote: {}, product: { sku: '', name_en: '', name_ar: '', family: '', unit_price: 0, cost: 0, active: true },
    activity: { kind: 'task', subject: '', due_date: null, done_at: null, related_type: 'lead', related_id: '', description: '', idempotency_key: null },
  };
  return { ...common, ...defaults[o], ...v } as AnyRow;
}

const quoteRule = (q: Quote) => needsApproval(db.approvalRules ?? [], { discount_bp: q.discount_bp, line_discount_bps: db.quoteLines.filter((l) => l.quote_id === q.id).map((l) => l.discount_bp), grand_total: q.grand_total });
const approvalView = (a: NonNullable<Db['approvals']>[number], meId: string, can: boolean) => { const q = db.quotes.find((x) => x.id === a.record_id); const rule = (db.approvalRules ?? []).find((r) => r.id === a.rule_id); return { id: a.id, rule_id: a.rule_id, rule_name: rule?.name ?? null, record_id: a.record_id, record_label: q?.number ?? '', amount_fils: q?.grand_total ?? 0, discount_bp: q ? Math.max(q.discount_bp, ...db.quoteLines.filter((l) => l.quote_id === q.id).map((l) => l.discount_bp), 0) : 0, reason: a.reason, status: a.status, decision_note: a.decision_note, requested_by: a.requested_by, decided_by: a.decided_by, decided_at: a.decided_at, created_at: a.created_at, can_decide: a.status === 'pending' && can && a.requested_by !== meId }; };
const mayDecideNow = (a: NonNullable<Db['approvals']>[number]) => { const { user } = me(); const rule = (db.approvalRules ?? []).find((r) => r.id === a.rule_id) ?? null; const rq = db.users.find((u) => u.id === a.requested_by); return mayDecide(rule, { id: user.id, isAdmin: user.is_admin, roleSubtree: (() => { const s = roleSubtree(db.roles, user.role_id); if (user.role_id) s.delete(user.role_id); return s; })() }, { id: a.requested_by, roleId: rq?.role_id ?? null }); };
const OBJ_TITLE = (o: string, r: Record<string, unknown>) => (o === 'account' ? String(r.name ?? '') : [r.first_name, r.last_name].filter(Boolean).join(' '));
/** members of a segment among the records this person can read, with their tag names (rules use names, so renaming a tag keeps working) */
function segMembers(o: ObjectName, kind: 'static' | 'dynamic', rules: SegmentRule[], staticIds: string[]): Row[] {
  const names = new Map((db.tags ?? []).map((t) => [t.id, t.name])); const by: Record<string, string[]> = {}; for (const r of db.recordTags ?? []) if (r.object === o) (by[r.record_id] ??= []).push(names.get(r.tag_id) ?? '');
  const rows = coll(o).filter((r) => visible(o, r)).map((r) => mask(o, r)); return segmentMembers({ kind, rules }, rows, by, staticIds) as Row[];
}
const find = (o: ObjectName, rid: string): AnyRow => { const r = coll(o).find((x) => x.id === rid && (x as { company_id?: string }).company_id === db.company.id); if (!r) throw new ApiError('NOT_FOUND'); return r; };
const relatedVisible = (type: string, rid: string): boolean => { const o = type as ObjectName; if (!OBJECTS.includes(o)) return false; const r = coll(o).find((x) => x.id === rid); return !!r && visible(o, r); };

// ---------------------------------------------------------------- demo file store (the browser's storage; the Node server has the real one)
interface FileRec { id: string; parent_type: AttachParent; parent_id: string; name: string; mime: string; size_bytes: number; uploaded_by: string | null; created_at: string; data: string }
const FILES_KEY = 'bs:fake:files:v1'; const DEMO_FILE_MAX = 700_000;
const loadFiles = (): FileRec[] => { try { return JSON.parse(globalThis.localStorage?.getItem(FILES_KEY) ?? '[]') as FileRec[]; } catch { return []; } };
const saveFiles = (f: FileRec[]) => { try { globalThis.localStorage?.setItem(FILES_KEY, JSON.stringify(f)); } catch { throw new ApiError('STORAGE_FULL'); } };
const toB64 = (b: ArrayBuffer) => { let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
/** HR and shop modules register who may read and add files on their records (the demo's equivalent of the database rules) */
/** the first photo attached to a product, as a data URL (the demo keeps files in the browser) */
export const productPhoto = (productId: string): string | null => { const f = loadFiles().filter((x) => x.parent_type === 'shop_product' && x.parent_id === productId && /^image\/(png|jpeg|webp)$/.test(x.mime)).sort((a, b) => a.created_at.localeCompare(b.created_at))[0]; return f ? `data:${f.mime};base64,${f.data}` : null; };
export const fileGuards: Partial<Record<AttachParent, (id: string, write: boolean) => boolean>> = {};
const outside = (type: AttachParent, rid: string, write: boolean) => !(OBJECTS as readonly string[]).includes(type) && !fileGuards[type]?.(rid, write);
/** a customer's file on their own help request (no signed-in person; the demo's version of the portal upload) */
export const publicFiles = {
  list: (rid: string) => loadFiles().filter((f) => f.parent_type === 'ticket' && f.parent_id === rid && f.uploaded_by === null).map((f) => ({ name: f.name, size: f.size_bytes, created_at: f.created_at })),
  add(rid: string, f: { name: string; type: string; data: ArrayBuffer }) {
    if (!ATTACH_TYPES.includes(f.type)) throw new ApiError('FILE_TYPE_NOT_ALLOWED'); if (f.data.byteLength < 1) throw new ApiError('INVALID_INPUT', 'file'); if (f.data.byteLength > DEMO_FILE_MAX) throw new ApiError('TOO_LARGE', 'the demo keeps files in the browser: up to 700 KB');
    const all = loadFiles(); if (all.filter((x) => x.parent_type === 'ticket' && x.parent_id === rid && x.uploaded_by === null && Date.parse(x.created_at) > Date.now() - 86_400_000).length >= 10) throw new ApiError('RATE_LIMITED');
    saveFiles([...all, { id: id('fl'), parent_type: 'ticket', parent_id: rid, name: f.name.replace(/[\\/]/g, '_').slice(0, 200) || 'file', mime: f.type, size_bytes: f.data.byteLength, uploaded_by: null, created_at: nowIso(), data: toB64(f.data) }]);
  },
};
const fakeFiles: FilesApi = {
  async list(type, rid) { await wait(); me(); if (outside(type, rid, false)) return []; if ((OBJECTS as readonly string[]).includes(type) && !relatedVisible(type, rid)) return []; return loadFiles().filter((f) => f.parent_type === type && f.parent_id === rid).map(({ data: _d, parent_type: _t, parent_id: _p, ...row }) => row).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
  async add(type, rid, f) {
    await wait(); const { user, p, ctx } = me(); if (outside(type, rid, false)) throw new ApiError('NOT_FOUND'); if (outside(type, rid, true)) throw new ApiError('FORBIDDEN'); if ((OBJECTS as readonly string[]).includes(type)) { if (!relatedVisible(type, rid)) throw new ApiError('NOT_FOUND'); if (!user.is_admin && !can(p, ctx, type as ObjectName, 'edit')) throw new ApiError('FORBIDDEN'); }
    if (!ATTACH_TYPES.includes(f.type)) throw new ApiError('FILE_TYPE_NOT_ALLOWED'); if (f.data.byteLength < 1) throw new ApiError('INVALID_INPUT', 'file'); if (f.data.byteLength > DEMO_FILE_MAX) throw new ApiError('TOO_LARGE', 'the demo keeps files in the browser: up to 700 KB');
    const all = loadFiles(); if (all.filter((x) => x.parent_type === type && x.parent_id === rid).length >= 50) throw new ApiError('TOO_MANY_FILES');
    const rec: FileRec = { id: id('fl'), parent_type: type, parent_id: rid, name: f.name.replace(/[\\/]/g, '_').slice(0, 200) || 'file', mime: f.type, size_bytes: f.data.byteLength, uploaded_by: user.id, created_at: nowIso(), data: toB64(f.data) }; saveFiles([...all, rec]); save(); return rec.id;
  },
  async download(fid) { await wait(); me(); const f = loadFiles().find((x) => x.id === fid); if (!f || outside(f.parent_type, f.parent_id, false) || ((OBJECTS as readonly string[]).includes(f.parent_type) && !relatedVisible(f.parent_type, f.parent_id))) throw new ApiError('NOT_FOUND'); const bin = atob(f.data); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return { name: f.name, blob: new Blob([u], { type: f.mime }) }; },
  async remove(fid) { await wait(); const { user } = me(); const all = loadFiles(); const f = all.find((x) => x.id === fid); if (!f || outside(f.parent_type, f.parent_id, false) || ((OBJECTS as readonly string[]).includes(f.parent_type) && !relatedVisible(f.parent_type, f.parent_id))) throw new ApiError('NOT_FOUND'); if (!user.is_admin && f.uploaded_by !== user.id) throw new ApiError('FORBIDDEN'); saveFiles(all.filter((x) => x.id !== fid)); save(); },
};

// ---------------------------------------------------------------- automation rules (demo): same behaviour as the database triggers
interface AutoState { rules: AutomationRule[]; runs: AutomationRun[]; outbox: OutboxRow[]; subs?: { id: string; user_id: string; report_id: string; frequency: 'weekly' | 'monthly'; last_sent_on: string | null }[] }
const AUTO_KEY = 'bs:fake:auto:v1';
const loadAuto = (): AutoState => { try { return JSON.parse(globalThis.localStorage?.getItem(AUTO_KEY) ?? '') as AutoState; } catch { return { rules: [], runs: [], outbox: [] }; } };
const saveAuto = (a: AutoState) => { try { globalThis.localStorage?.setItem(AUTO_KEY, JSON.stringify(a)); } catch { /* demo only */ } };
let autoBusy = false;
function fireAutomation(trigger: AutoTrigger, type: 'lead' | 'opportunity', row: AnyRow) {
  const ev = trigger === 'lead_created' ? 'lead.created' : trigger === 'opportunity_stage_changed' && row.is_won ? 'opportunity.won' : null;
  if (ev) queueHook(ensureGr(db.gr) as never, id, nowIso(), ev, ev === 'lead.created' ? { id: row.id, first_name: row.first_name, last_name: row.last_name, company_name: row.company_name, status: row.status } : { id: row.id, name: row.name, amount: row.amount });
  if (autoBusy) return; const st = loadAuto(); const rec = { ...row } as Record<string, unknown>; if (type === 'opportunity') rec.stage_name = db.stages.find((x) => x.id === row.stage_id)?.name.en ?? '';
  for (const r of st.rules.filter((x) => x.active && x.trigger === trigger)) {
    if (!conditionsMatch(rec, r.conditions)) continue;
    const log = (ok: boolean, detail: string) => st.runs.unshift({ id: id('ar'), rule_name: r.name, record_type: type, record_id: row.id, ok, detail, at: nowIso() });
    try {
      if (r.action === 'create_task') {
        const key = `auto:${r.id}:${row.id}:${String(rec.stage_id ?? '')}`; if (db.activities.some((a) => a.idempotency_key === key)) continue;
        const due = addDays(dubaiDate(new Date()), Number(r.params.due_in_days ?? 0));
        db.activities.push({ id: id('ac'), company_id: db.company.id, owner_id: (row.owner_id as string) ?? null, kind: String(r.params.kind ?? 'task') as 'task', subject: renderTemplate(String(r.params.subject), rec).slice(0, 200), due_date: due, done_at: null, related_type: type, related_id: row.id, description: `Created by the rule: ${r.name}`, idempotency_key: key, custom: {}, version: 1, created_at: nowIso(), updated_at: nowIso() } as never);
        log(true, 'task created');
      } else if (r.action === 'set_field') {
        const f = String(r.params.field); const v = String(r.params.value); autoBusy = true;
        if (type === 'lead' && f === 'status' && !['new', 'working', 'nurturing', 'qualified', 'unqualified', 'converted'].includes(v)) throw new Error('value not allowed');
        if (type === 'lead' && f === 'rating' && !['hot', 'warm', 'cold'].includes(v)) throw new Error('value not allowed');
        row[f] = v; log(true, `${f} set to ${v}`);
      } else {
        const to = r.params.to === 'owner' ? db.users.find((u) => u.id === row.owner_id && u.active)?.email : String(r.params.address); if (!to) throw new Error('no recipient');
        st.outbox.unshift({ id: id('em'), kind: 'automation', to_email: to, status: 'sent', attempts: 1, last_error: null, created_at: nowIso(), sent_at: nowIso() }); log(true, 'email queued');
      }
    } catch (e) { log(false, (e as Error).message.slice(0, 200)); } finally { autoBusy = false; }
  }
  saveAuto(st);
}
const needAdmin = () => { const m = me(); if (!m.user.is_admin) throw new ApiError('FORBIDDEN'); return m; };

export const fakeApi: DataApi = {
  mode: 'fake', files: fakeFiles,
  async reportSubscriptions() { await wait(); const { user } = me(); return (loadAuto().subs ?? []).filter((x) => x.user_id === user.id).map(({ user_id: _u, ...r }) => r); },
  async subscribeReport(rid, frequency) {
    await wait(); const { user } = me(); if (!['weekly', 'monthly'].includes(frequency)) throw new ApiError('INVALID_INPUT', 'frequency'); const rep = db.reports.find((r) => r.id === rid && (r.owner_id === user.id || r.shared || user.is_admin)); if (!rep) throw new ApiError('NOT_FOUND');
    const st = loadAuto(); st.subs ??= []; const cur = st.subs.find((x) => x.user_id === user.id && x.report_id === rid); if (!cur && st.subs.filter((x) => x.user_id === user.id).length >= 20) throw new ApiError('TOO_MANY_SUBSCRIPTIONS');
    if (cur) cur.frequency = frequency; else st.subs.push({ id: id('rs'), user_id: user.id, report_id: rid, frequency, last_sent_on: null }); saveAuto(st); return (cur ?? st.subs.at(-1)!).id;
  },
  async unsubscribeReport(sid) { await wait(); const { user } = me(); const st = loadAuto(); if (!(st.subs ?? []).some((x) => x.id === sid && x.user_id === user.id)) throw new ApiError('NOT_FOUND'); st.subs = st.subs!.filter((x) => x.id !== sid); saveAuto(st); },
  async automationRules() { await wait(); needAdmin(); return loadAuto().rules; },
  async saveAutomationRule(rid, patch) {
    await wait(); needAdmin(); const st = loadAuto(); const cur = rid ? st.rules.find((x) => x.id === rid) : undefined; if (rid && !cur) throw new ApiError('NOT_FOUND');
    const next = { id: cur?.id ?? id('au'), name: '', active: true, trigger: 'lead_created', conditions: [], action: 'create_task', params: {}, version: 1, ...cur, ...patch } as AutomationRule; next.name = next.name.trim();
    if (!rid && st.rules.length >= 50) throw new ApiError('TOO_MANY_RULES'); const bad = validateRule(next); if (bad) throw new ApiError('INVALID_INPUT', bad);
    if (cur) Object.assign(cur, next, { version: cur.version + 1 }); else st.rules.push(next); saveAuto(st); save(); return next.id;
  },
  async deleteAutomationRule(rid) { await wait(); needAdmin(); const st = loadAuto(); if (!st.rules.some((x) => x.id === rid)) throw new ApiError('NOT_FOUND'); st.rules = st.rules.filter((x) => x.id !== rid); saveAuto(st); save(); },
  async automationRuns() { await wait(); needAdmin(); return loadAuto().runs.slice(0, 200); },
  async outbox() { await wait(); needAdmin(); return loadAuto().outbox.slice(0, 200); },
  // ------------------------------------------------------------ session
  demoUsers: () => db.users.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, roleName: db.roles.find((r) => r.id === u.role_id)?.name ?? '', isAdmin: u.is_admin })),
  async signIn(userId) {
    const u = db.users.find((x) => x.id === userId && x.active);
    if (!u) throw new ApiError('FORBIDDEN');
    db.session = u.id; audit('login', 'session', u.id, null, null); save();
    return fakeApi.session()!;
  },
  async signOut() { db.session = null; save(); },
  session(): SessionInfo | null {
    const user = db.users.find((u) => u.id === db.session && u.active);
    if (!user) return null;
    const { p, ctx } = me();
    return { user: clone(user), roleName: db.roles.find((r) => r.id === user.role_id)?.name ?? '', isAdmin: user.is_admin, canManageAccess: user.is_admin || user.can_manage_access === true, modules: modulesFor(user), company: clone(db.company),
      can: Object.fromEntries(OBJECTS.map((o) => [o, Object.fromEntries((['read', 'create', 'edit', 'delete'] as const).map((a) => [a, can(p, ctx, o, a)]))])) as SessionInfo['can'] };
  },
  subscribe(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },

  // ------------------------------------------------------------ reads
  async list(o) { await wait(); const { p, ctx } = me(); if (!can(p, ctx, o, 'read')) throw new ApiError('FORBIDDEN'); return coll(o).filter((r) => visible(o, r)).map((r) => mask(o, r)); },
  async get(o, rid) { await wait(); const r = find(o, rid); if (!visible(o, r)) throw new ApiError('NOT_FOUND'); return mask(o, r); },
  async users() { me(); return db.users.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, role_id: u.role_id })); },
  async stages() { me(); return clone(db.stages).sort((a, b) => a.position - b.position); },
  async customFields(o) { const { p, ctx } = me(); return clone(db.defs.filter((d) => (!o || d.object === o) && (!d.sensitive || fieldAccess(p, ctx, d.object, `custom.${d.key}`).read))); },
  async timeline(type, rid) {
    me(); if (!relatedVisible(type, rid)) throw new ApiError('NOT_FOUND');
    const { p, ctx } = me();
    const history = type === 'opportunity' ? db.history.filter((h) => h.opportunity_id === rid).map((h) => (fieldAccess(p, ctx, 'opportunity', 'amount').read ? h : { ...h, amount: undefined as unknown as number })) : [];
    return clone({
      activities: db.activities.filter((a) => a.related_type === type && a.related_id === rid && visible('activity', a as unknown as AnyRow)).map((a) => mask('activity', a as unknown as AnyRow)),
      notes: db.notes.filter((n) => n.related_type === type && n.related_id === rid).sort((a, b) => b.created_at.localeCompare(a.created_at)),
      emails: db.emails.filter((e) => e.related_type === type && e.related_id === rid).sort((a, b) => b.at.localeCompare(a.at)), history,
    });
  },
  async quoteLines(qid) {
    const q = find('quote', qid); if (!visible('quote', q)) throw new ApiError('NOT_FOUND');
    const { p, ctx } = me(); const money = fieldAccess(p, ctx, 'quote', 'grand_total').read;
    return clone(db.quoteLines.filter((l) => l.quote_id === qid).map((l) => (money ? l : { ...l, unit_price: undefined as unknown as number, line_net: undefined as unknown as number })));
  },

  // ------------------------------------------------------------ writes
  async create(o, values) {
    await wait(); const { p, ctx, user } = me();
    if (!can(p, ctx, o, 'create')) throw new ApiError('FORBIDDEN');
    if (o === 'quote') throw new ApiError('INVALID_INPUT', 'use:saveQuote');
    if (o === 'account') parentCheck(null, values.parent_id as string | null | undefined);
    checkValues(o, values, {}, true);
    let owner = (values.owner_id as string | undefined) ?? user.id;
    if (owner !== user.id && !canAssign(owner)) throw new ApiError('FORBIDDEN_OWNER');
    if (o === 'lead' && !('owner_id' in values)) {
      const r = assignOwner(db.rules.map((x) => ({ ...x })), { source: String(values.source ?? ''), industry: String(values.industry ?? ''), country: String(values.country ?? ''), city: String(values.city ?? '') }, db.counters, user.id);
      owner = r.ownerId ?? user.id; db.counters = r.counters;
    }
    const v = { ...values }; delete v.owner_id;
    if (o === 'account' && !String(v.name ?? '').trim()) throw new ApiError('INVALID_INPUT', 'name');
    if (o === 'account' && v.trn && !/^\d{15}$/.test(String(v.trn))) throw new ApiError('INVALID_INPUT', 'trn');
    if (o === 'product') { if (!String(v.sku ?? '').trim() || !String(v.name_en ?? '').trim()) throw new ApiError('INVALID_INPUT', 'sku'); if (db.products.some((x) => x.sku === v.sku)) throw new ApiError('INVALID_INPUT', 'sku:DUPLICATE'); }
    if (o === 'activity') { if (!String(v.subject ?? '').trim() || !relatedVisible(String(v.related_type), String(v.related_id))) throw new ApiError('NOT_FOUND'); }
    if (o === 'opportunity') {
      if (!db.accounts.some((a) => a.id === v.account_id)) throw new ApiError('INVALID_INPUT', 'account_id');
      if (!v.close_date) throw new ApiError('INVALID_INPUT', 'close_date');
      if (!String(v.name ?? '').trim()) throw new ApiError('INVALID_INPUT', 'name');
      const stageId = (v.stage_id as string | undefined) ?? db.stages.filter((s) => !s.is_closed).sort((a, b) => a.position - b.position)[0]!.id;
      Object.assign(v, stageFields(stageId, Number(v.amount ?? 0)));
    }
    const row = blank(o, owner, v);
    coll(o).push(row);
    if (o === 'opportunity') db.history.push({ id: id('sh'), company_id: db.company.id, opportunity_id: row.id, from_stage_id: null, to_stage_id: row.stage_id as string, amount: row.amount as number, close_date: row.close_date as string, at: nowIso(), by: user.id });
    audit('create', o, row.id, null, row); save();
    if (o === 'lead' || o === 'opportunity') fireAutomation(o === 'lead' ? 'lead_created' : 'opportunity_created', o, row as unknown as AnyRow);
    return row.id;
  },
  async update(o, rid, patch, version) {
    await wait(); const { p, ctx } = me();
    const row = find(o, rid);
    if (o === 'account' && 'parent_id' in patch) parentCheck(rid, patch.parent_id as string | null | undefined);
    if (!can(p, ctx, o, 'edit') || !canEditRecord(p, ctx, o, row.owner_id) && o !== 'product') throw new ApiError('FORBIDDEN');
    if (row.version !== version) throw new ApiError('STALE_VERSION');
    checkValues(o, patch, row.custom, false);
    if ('owner_id' in patch && patch.owner_id !== row.owner_id && !canAssign(String(patch.owner_id))) throw new ApiError('FORBIDDEN_OWNER');
    const before = clone(row);
    const next: Record<string, unknown> = { ...patch };
    if ('custom' in patch) next.custom = { ...row.custom, ...(patch.custom as Record<string, unknown>) };
    Object.assign(row, next);
    if (o === 'opportunity' && 'amount' in patch) row.expected_revenue = expectedRevenue(row.amount as number, row.probability as number);
    row.version += 1; row.updated_at = nowIso();
    audit('update', o, rid, before, row); save();
    return row.version;
  },
  async remove(o, rid) {
    await wait(); const { p, ctx } = me();
    const row = find(o, rid);
    if (!canDeleteRecord(p, ctx, o, row.owner_id)) throw new ApiError('FORBIDDEN');
    const before = clone(row);
    const drop = (type: string, ids: string[]) => { db.activities = db.activities.filter((a) => !(a.related_type === type && ids.includes(a.related_id))); db.notes = db.notes.filter((n) => !(n.related_type === type && ids.includes(n.related_id))); };
    if (o === 'account') {
      const opps = db.opportunities.filter((x) => x.account_id === rid).map((x) => x.id);
      const qs = db.quotes.filter((q) => opps.includes(q.opportunity_id)).map((q) => q.id);
      db.quoteLines = db.quoteLines.filter((l) => !qs.includes(l.quote_id)); db.quotes = db.quotes.filter((q) => !qs.includes(q.id));
      db.history = db.history.filter((h) => !opps.includes(h.opportunity_id)); drop('opportunity', opps); drop('quote', qs);
      db.opportunities = db.opportunities.filter((x) => x.account_id !== rid); db.contacts.forEach((c) => { if (c.account_id === rid) c.account_id = null; });
    }
    if (o === 'opportunity') { const qs = db.quotes.filter((q) => q.opportunity_id === rid).map((q) => q.id); db.quoteLines = db.quoteLines.filter((l) => !qs.includes(l.quote_id)); db.quotes = db.quotes.filter((q) => q.opportunity_id !== rid); db.history = db.history.filter((h) => h.opportunity_id !== rid); drop('quote', qs); }
    drop(o, [rid]);
    const arr = coll(o); arr.splice(arr.findIndex((x) => x.id === rid), 1);
    audit('delete', o, rid, before, null); save();
  },
  async convertLead(lid, opts) {
    await wait(); const { p, ctx, user } = me();
    const lead = find('lead', lid) as unknown as Lead;
    if (!can(p, ctx, 'lead', 'edit') || !canEditRecord(p, ctx, 'lead', lead.owner_id)) throw new ApiError('FORBIDDEN');
    const plan = planConversion(lead, opts, db.accounts, db.contacts);
    if (!plan.ok) throw new ApiError(plan.error);
    const owner = opts.ownerId ?? lead.owner_id ?? user.id;
    if (owner !== user.id && !canAssign(owner)) throw new ApiError('FORBIDDEN_OWNER');
    if (plan.plan.createAccount && !can(p, ctx, 'account', 'create')) throw new ApiError('FORBIDDEN');
    if (plan.plan.createContact && !can(p, ctx, 'contact', 'create')) throw new ApiError('FORBIDDEN');
    if (plan.plan.createOpportunity && !can(p, ctx, 'opportunity', 'create')) throw new ApiError('FORBIDDEN');
    const at = nowIso();
    const accId = opts.accountId ?? (() => { const a = blank('account', owner, { ...plan.plan.createAccount }) as unknown as Account; db.accounts.push(a); audit('create', 'account', a.id, null, a ); return a.id; })();
    const conId = opts.contactId ?? (() => { const c = blank('contact', owner, { ...plan.plan.createContact, account_id: accId }) as unknown as Contact; db.contacts.push(c); audit('create', 'contact', c.id, null, c ); return c.id; })();
    let oppId: string | null = null;
    if (plan.plan.createOpportunity) {
      const first = db.stages.filter((s) => !s.is_closed).sort((a, b) => a.position - b.position)[0]!;
      const close = addDays(dubaiDate(), 30);
      const o = blank('opportunity', owner, { account_id: accId, primary_contact_id: conId, name: plan.plan.createOpportunity.name, lead_source: plan.plan.createOpportunity.lead_source, close_date: close, amount: 0, ...stageFields(first.id, 0) }) as unknown as Opportunity;
      db.opportunities.push(o); oppId = o.id;
      db.history.push({ id: id('sh'), company_id: db.company.id, opportunity_id: o.id, from_stage_id: null, to_stage_id: first.id, amount: 0, close_date: close, at, by: user.id });
      audit('create', 'opportunity', o.id, null, o );
    }
    db.activities.forEach((a) => { if (a.related_type === 'lead' && a.related_id === lid) { a.related_type = 'contact'; a.related_id = conId; } });
    db.notes.forEach((n) => { if (n.related_type === 'lead' && n.related_id === lid) { n.related_type = 'contact'; n.related_id = conId; } });
    db.emails.forEach((e) => { if (e.related_type === 'lead' && e.related_id === lid) { e.related_type = 'contact'; e.related_id = conId; } });
    lead.status = 'converted'; lead.converted_at = at; lead.converted_account_id = accId; lead.converted_contact_id = conId; lead.converted_opportunity_id = oppId; lead.version += 1; lead.updated_at = at;
    audit('convert', 'lead', lid, null, { account_id: accId, contact_id: conId, opportunity_id: oppId }); save();
    return { account_id: accId, contact_id: conId, opportunity_id: oppId };
  },
  async moveStage(oid, stageId, version, lostReason) {
    await wait(); const { p, ctx, user } = me();
    const opp = find('opportunity', oid) as unknown as Opportunity;
    if (!can(p, ctx, 'opportunity', 'edit') || !canEditRecord(p, ctx, 'opportunity', opp.owner_id)) throw new ApiError('FORBIDDEN');
    const r = coreMove(opp, stageId, db.stages, version, lostReason, new Date());
    if (!r.ok) throw new ApiError(r.error);
    const before = clone(opp);
    Object.assign(opp, r.result.patch, { updated_at: nowIso() });
    db.history.push({ id: id('sh'), company_id: db.company.id, opportunity_id: oid, ...r.result.history, at: nowIso(), by: user.id });
    audit('move_stage', 'opportunity', oid, { stage_id: before.stage_id }, { stage_id: stageId }); save();
    fireAutomation('opportunity_stage_changed', 'opportunity', opp as unknown as AnyRow);
    return mask('opportunity', opp as unknown as AnyRow);
  },
  async saveQuote(qid, input, version) {
    await wait(); const { p, ctx, user } = me();
    const errs = validateQuote({ lines: input.lines, discount_bp: input.discount_bp, shipping_fils: input.shipping_fils });
    if (errs.length) throw new ApiError(errs[0]!, errs.join(','));
    const t = quoteTotals({ lines: input.lines, discount_bp: input.discount_bp, shipping_fils: input.shipping_fils });
    let q: Quote;
    if (!qid) {
      if (!can(p, ctx, 'quote', 'create')) throw new ApiError('FORBIDDEN');
      const opp = db.opportunities.find((o) => o.id === input.opportunity_id);
      if (!opp || !canSeeRecord(p, ctx, 'opportunity', opp.owner_id)) throw new ApiError('NOT_FOUND');
      const year = String(new Date().getUTCFullYear()); db.quoteSeq[year] = (db.quoteSeq[year] ?? 0) + 1;
      q = { ...(blank('quote', user.id, {}) as unknown as Quote), opportunity_id: opp.id, account_id: opp.account_id, contact_id: input.contact_id ?? opp.primary_contact_id, number: quoteNumber(+year, db.quoteSeq[year]!), status: 'draft', expires_on: input.expires_on ?? addDays(dubaiDate(), 30), discount_bp: 0, shipping_fils: 0, subtotal: 0, discount_total: 0, net: 0, vat: 0, grand_total: 0, notes: '', language: 'both' };
      db.quotes.push(q); audit('create', 'quote', q.id, null, q );
    } else {
      q = find('quote', qid) as unknown as Quote;
      if (!can(p, ctx, 'quote', 'edit') || !canEditRecord(p, ctx, 'quote', q.owner_id)) throw new ApiError('FORBIDDEN');
      if (q.version !== version) throw new ApiError('STALE_VERSION');
      if (!quoteEditable(q.status)) throw new ApiError('QUOTE_LOCKED');
      if ((db.approvals ?? []).some((a) => a.record_id === q.id && a.status === 'pending')) throw new ApiError('APPROVAL_PENDING');
    }
    const before = clone(q);
    Object.assign(q, { discount_bp: input.discount_bp, shipping_fils: input.shipping_fils, notes: input.notes ?? q.notes, language: input.language ?? q.language, expires_on: input.expires_on ?? q.expires_on, contact_id: input.contact_id === undefined ? q.contact_id : input.contact_id,
      subtotal: t.subtotal, discount_total: t.discount_total, net: t.net, vat: t.vat, grand_total: t.grand_total, version: q.version + (qid ? 1 : 0), updated_at: nowIso() });
    db.quoteLines = db.quoteLines.filter((l) => l.quote_id !== q.id);
    input.lines.forEach((l, i) => db.quoteLines.push({ id: id('ql'), company_id: db.company.id, quote_id: q.id, product_id: l.product_id ?? null, description: l.description, qty: l.qty, unit_price: l.unit_price, discount_bp: l.discount_bp, line_net: t.line_nets[i]! } as QuoteLine));
    if (qid) audit('update', 'quote', q.id, before, q); save();
    return q.id;
  },
  async setQuoteStatus(qid, to, version) {
    await wait(); const { p, ctx } = me();
    const q = find('quote', qid) as unknown as Quote;
    if (!can(p, ctx, 'quote', 'edit') || !canEditRecord(p, ctx, 'quote', q.owner_id)) throw new ApiError('FORBIDDEN');
    if (q.version !== version) throw new ApiError('STALE_VERSION');
    if (!canMoveQuote(q.status, to)) throw new ApiError('BAD_TRANSITION');
    if (to === 'sent' && !db.quoteLines.some((l) => l.quote_id === qid)) throw new ApiError('NO_LINES');
    if (to === 'sent' && quoteRule(q) && !(db.approvals ?? []).some((a) => a.record_id === q.id && a.status === 'approved' && a.quote_version === q.version)) throw new ApiError('APPROVAL_REQUIRED');
    const before = clone(q);
    q.status = to; q.version += 1; q.updated_at = nowIso();
    if (to === 'accepted') { const o = db.opportunities.find((x) => x.id === q.opportunity_id); if (o) { o.amount = q.net; o.synced_quote_id = q.id; o.expected_revenue = expectedRevenue(o.amount, o.probability); o.version += 1; } }
    audit('update', 'quote', qid, before, q); save();
    return q.version;
  },
  async logActivity(v) {
    await wait(); const { p, ctx, user } = me();
    if (!can(p, ctx, 'activity', 'create')) throw new ApiError('FORBIDDEN');
    if (v.idempotency_key) { const e = db.activities.find((a) => a.idempotency_key === v.idempotency_key); if (e) return e.id; }
    if (!relatedVisible(v.related_type, v.related_id)) throw new ApiError('NOT_FOUND');
    if (!v.subject.trim()) throw new ApiError('INVALID_INPUT', 'subject');
    const a = blank('activity', user.id, { kind: v.kind, subject: v.subject.trim(), due_date: v.due_date ?? null, done_at: v.done ? nowIso() : null, related_type: v.related_type, related_id: v.related_id, description: v.description ?? '', idempotency_key: v.idempotency_key ?? null }) as unknown as Activity;
    db.activities.push(a); audit('create', 'activity', a.id, null, a ); save();
    return a.id;
  },
  async addNote(type, rid, body, key) {
    await wait(); const { user } = me();
    if (key) { const e = db.notes.find((n) => n.idempotency_key === key); if (e) return e.id; }
    if (!relatedVisible(type, rid)) throw new ApiError('NOT_FOUND');
    if (!body.trim() || body.length > 20000) throw new ApiError('INVALID_INPUT', 'body');
    const n = { id: id('nt'), company_id: db.company.id, related_type: type as Activity['related_type'], related_id: rid, body: body.trim(), author_id: user.id, created_at: nowIso(), idempotency_key: key ?? null };
    db.notes.push(n); save();
    return n.id;
  },
  async duplicates(o, v) {
    me();
    if (o === 'account') return findAccountDuplicates({ name: String(v.name ?? ''), website: String(v.website ?? '') }, db.accounts.filter((a) => visible('account', a as unknown as AnyRow)));
    const cand = { id: v.id as string | undefined ?? '', first_name: String(v.first_name ?? ''), last_name: String(v.last_name ?? ''), email: String(v.email ?? ''), phone: String(v.phone ?? ''), mobile: String(v.mobile ?? ''), company_name: String(v.company_name ?? '') };
    const pool = [...db.leads.filter((l) => l.status !== 'converted' && visible('lead', l as unknown as AnyRow)), ...db.contacts.filter((c) => visible('contact', c as unknown as AnyRow))];
    return findPersonDuplicates(cand, pool.map((x) => ({ id: x.id, first_name: x.first_name, last_name: x.last_name, email: x.email, phone: x.phone, mobile: x.mobile, company_name: 'company_name' in x ? x.company_name : '' })));
  },

  // ------------------------------------------------------------ analytics
  async forecast(period) {
    await wait(); const { p, ctx, user } = me();
    if (!can(p, ctx, 'opportunity', 'read')) throw new ApiError('FORBIDDEN');
    if (!fieldAccess(p, ctx, 'opportunity', 'amount').read) throw new ApiError('FORBIDDEN_FIELD', 'amount');
    const below = roleSubtree(db.roles, user.role_id); if (user.role_id) below.delete(user.role_id);
    const all = user.is_admin || can(p, ctx, 'opportunity', 'view_all');
    const users = db.users.filter((u) => u.active && (all || u.id === user.id || (u.role_id !== null && below.has(u.role_id)))).map((u) => ({ id: u.id, roleId: u.role_id }));
    try { return clone(forecast(db.opportunities, users, db.roles, db.quotas, period)); } catch { throw new ApiError('INVALID_PERIOD'); }
  },
  async runReport(def) {
    await wait(); const { p, ctx } = me();
    const errs = validateReport(def, (o, f) => fieldAccess(p, ctx, o, f).read);
    if (errs.length) throw new ApiError(errs[0]!.error, errs[0]!.field);
    const o = def.object as ObjectName;
    if (!can(p, ctx, o, 'read')) throw new ApiError('FORBIDDEN');
    return coreRun(def, coll(o).filter((r) => visible(o, r)).map((r) => mask(o, r)));
  },
  async reports() { const { user } = me(); return clone(db.reports.filter((r) => r.owner_id === user.id || r.shared || user.is_admin)); },
  async saveReport(r) {
    const { p, ctx, user } = me();
    const errs = validateReport(r.definition, (o, f) => fieldAccess(p, ctx, o, f).read);
    if (errs.length) throw new ApiError(errs[0]!.error, errs[0]!.field);
    const rid = id('rp'); db.reports.push({ ...r, id: rid, owner_id: user.id }); save();
    return rid;
  },
  async deleteReport(rid) { const { user } = me(); const r = db.reports.find((x) => x.id === rid); if (!r || (r.owner_id !== user.id && !user.is_admin)) throw new ApiError('NOT_FOUND'); db.reports = db.reports.filter((x) => x.id !== rid); save(); },

  // ------------------------------------------------------------ import / export
  async importValidate(o, csv, mapping) {
    me();
    const rows = parseCsv(csv);
    if (rows.length < 2) throw new ApiError('EMPTY_FILE');
    const header = rows[0]!; const map = mapping ?? autoMap(header, IMPORT_FIELDS[o]!);
    const existing = new Set([...db.leads.map((l) => l.email), ...db.contacts.map((c) => c.email)].filter(Boolean).map(normalizeEmail));
    return { header, mapping: map, report: validateImport(o, header, rows.slice(1), map, existing) };
  },
  async importCommit(o, csv, mapping) {
    const { p, ctx } = me();
    if (!can(p, ctx, o, 'create')) throw new ApiError('FORBIDDEN');
    const { report } = await fakeApi.importValidate(o, csv, mapping);
    let created = 0;
    for (const r of report.valid) { try { await fakeApi.create(o, r.values); created++; } catch { /* counted as skipped */ } }
    audit('import', o, 'import', null, { created, skipped: report.total - created }); save();
    return { created, skipped: report.total - created };
  },
  async exportCsv(o) {
    const rows = await fakeApi.list(o);
    const keys = rows.length ? Object.keys(rows[0]!).filter((k) => k !== 'custom' && k !== 'company_id') : [];
    const customKeys = [...new Set(rows.flatMap((r) => Object.keys(r.custom ?? {})))];
    audit('export', o, 'export', null, { rows: rows.length }); save();
    return toCsv([[...keys, ...customKeys.map((k) => `custom.${k}`)], ...rows.map((r) => [...keys.map((k) => r[k]), ...customKeys.map((k) => r.custom?.[k])])]);
  },

  // ------------------------------------------------------------ AI (adapter; off unless the company turns it on)
  async scoreLead(lid) {
    const { p, ctx } = me();
    if (!db.company.settings.ai_enabled) throw new ApiError('AI_DISABLED');
    const lead = find('lead', lid) as unknown as Lead;
    if (!visible('lead', lead as unknown as AnyRow)) throw new ApiError('NOT_FOUND');
    if (!fieldAccess(p, ctx, 'lead', 'score').read) throw new ApiError('FORBIDDEN_FIELD', 'score');
    const acts = db.activities.filter((a) => a.related_type === 'lead' && a.related_id === lid);
    const r = await llm.scoreLead(leadFeatures(lead, acts, new Date()));
    lead.score = r.score; lead.updated_at = nowIso(); db.aiCalls.push({ at: nowIso(), kind: 'score_lead', ok: true }); save();
    return r;
  },
  async suggestions(type, rid) {
    me();
    if (!db.company.settings.ai_enabled) throw new ApiError('AI_DISABLED');
    if (type === 'lead') {
      const lead = find('lead', rid) as unknown as Lead; if (!visible('lead', lead as unknown as AnyRow)) throw new ApiError('NOT_FOUND');
      const f = leadFeatures(lead, db.activities.filter((a) => a.related_type === 'lead' && a.related_id === rid), new Date());
      db.aiCalls.push({ at: nowIso(), kind: 'next_action', ok: true }); save();
      return llm.nextActions({ type: 'lead', status_or_stage: lead.status, is_closed: lead.status === 'converted', days_in_stage: f.age_days, days_since_last_activity: f.days_since_last_activity, close_date_passed: false, has_contact: true, open_quote_age_days: null, has_quote: false, amount_band: null });
    }
    const opp = find('opportunity', rid) as unknown as Opportunity; if (!visible('opportunity', opp as unknown as AnyRow)) throw new ApiError('NOT_FOUND');
    const s = opportunitySummary(opp, db.activities.filter((a) => (a.related_type === 'opportunity' && a.related_id === rid)), !!opp.primary_contact_id, db.quotes.filter((q) => q.opportunity_id === rid), new Date());
    db.aiCalls.push({ at: nowIso(), kind: 'next_action', ok: true }); save();
    return llm.nextActions(s);
  },

  // ------------------------------------------------------------ settings and admin
  async settings() { me(); return clone(db.company.settings); },
  async saveSettings(s) { const m = admin(); const before = clone(db.company.settings); db.company.settings = { ...s }; audit('update', 'company', db.company.id, before, db.company.settings); void m; save(); },
  async saveCompany(c) {
    admin(); if (c.trn !== undefined && c.trn !== '' && !/^\d{15}$/.test(c.trn)) throw new ApiError('INVALID_INPUT', 'values'); const before = { name: db.company.name, trn: db.company.trn, default_lang: db.company.default_lang };
    if (c.name?.trim()) db.company.name = c.name.trim(); if (c.trn !== undefined) db.company.trn = c.trn; if (c.default_lang) db.company.default_lang = c.default_lang; audit('update', 'company', db.company.id, before, { name: db.company.name, trn: db.company.trn, default_lang: db.company.default_lang }); save();
  },
  async roles() { me(); return clone(db.roles); },
  async layouts() { me(); return clone(db.layouts ?? []); },
  async saveLayout(object, roleId, fields) {
    admin(); if (!['lead', 'account', 'contact', 'opportunity', 'quote', 'product', 'activity'].includes(object)) throw new ApiError('INVALID_INPUT', 'values'); if (roleId && !db.roles.some((r) => r.id === roleId)) throw new ApiError('INVALID_INPUT', 'role_id');
    const seen = new Set<string>(); if (!Array.isArray(fields) || !fields.length || fields.length > 80 || fields.some((f) => !/^[a-z][a-z0-9_]{0,59}$/.test(f.key ?? '') || seen.has(f.key) || !seen.add(f.key) || (f.heading_en ?? '').length > 80 || (f.heading_ar ?? '').length > 80 || (f.hidden !== undefined && typeof f.hidden !== 'boolean') || (f.required !== undefined && typeof f.required !== 'boolean'))) throw new ApiError('INVALID_INPUT', 'fields');
    db.layouts ??= []; const ex = db.layouts.find((l) => l.object === object && l.role_id === roleId); if (ex) { ex.fields = clone(fields); ex.version++; audit('update', 'page_layout', ex.id, null, { object }); save(); return ex.id; }
    const l = { id: this_id('pl'), object, role_id: roleId, fields: clone(fields), version: 1 }; db.layouts.push(l); audit('create', 'page_layout', l.id, null, { object }); save(); return l.id;
  },
  async deleteLayout(object, roleId) { admin(); const n = (db.layouts ?? []).length; db.layouts = (db.layouts ?? []).filter((l) => !(l.object === object && l.role_id === roleId)); if (db.layouts.length === n) throw new ApiError('NOT_FOUND'); save(); },
  async tags() { me(); const rt = db.recordTags ?? []; return clone((db.tags ?? []).map((t) => ({ ...t, uses: rt.filter((r) => r.tag_id === t.id).length })).sort((a, b) => a.name.localeCompare(b.name))); },
  async saveTag(id, name, color) {
    const { p, ctx } = me(); if (!(me().user.is_admin || can(p, ctx, 'contact', 'edit') || can(p, ctx, 'lead', 'edit'))) throw new ApiError('FORBIDDEN'); const nm = name.trim(); if (!nm || nm.length > 40) throw new ApiError('INVALID_INPUT', 'name'); if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new ApiError('INVALID_INPUT', 'color');
    db.tags ??= []; if (db.tags.some((t) => t.name.toLowerCase() === nm.toLowerCase() && t.id !== id)) throw new ApiError('DUPLICATE_NAME');
    if (id) { const t = db.tags.find((x) => x.id === id); if (!t) throw new ApiError('NOT_FOUND'); t.name = nm; t.color = color; audit('update', 'tag', id, null, { name: nm }); save(); return id; }
    const t = { id: this_id('tg'), name: nm, color }; db.tags.push(t); audit('create', 'tag', t.id, null, { name: nm }); save(); return t.id;
  },
  async deleteTag(id) { admin(); if (!(db.tags ?? []).some((t) => t.id === id)) throw new ApiError('NOT_FOUND'); db.tags = (db.tags ?? []).filter((t) => t.id !== id); db.recordTags = (db.recordTags ?? []).filter((r) => r.tag_id !== id); audit('delete', 'tag', id, null, null); save(); },
  async recordTags(o) { const { p, ctx } = me(); if (!can(p, ctx, o, 'read')) return {}; const out: Record<string, string[]> = {}; for (const r of db.recordTags ?? []) if (r.object === o && coll(o).some((x) => x.id === r.record_id && visible(o, x))) (out[r.record_id] ??= []).push(r.tag_id); return out; },
  async applyTag(tagId, o, ids, add) {
    const { p, ctx } = me(); if (!['lead', 'account', 'contact', 'opportunity'].includes(o)) throw new ApiError('INVALID_INPUT', 'object'); if (!can(p, ctx, o, 'edit')) throw new ApiError('FORBIDDEN'); if (!(db.tags ?? []).some((t) => t.id === tagId)) throw new ApiError('NOT_FOUND'); if (ids.length > 500) throw new ApiError('INVALID_INPUT', 'ids');
    for (const id of ids) { const row = find(o, id); if (!canEditRecord(p, ctx, o, row.owner_id)) throw new ApiError('FORBIDDEN'); }
    db.recordTags ??= []; for (const id of ids) { db.recordTags = db.recordTags.filter((r) => !(r.tag_id === tagId && r.object === o && r.record_id === id)); if (add) db.recordTags.push({ tag_id: tagId, object: o, record_id: id }); }
    audit('update', 'record_tag', tagId, null, { object: o, count: ids.length, add }); save(); return ids.length;
  },
  async segments() { const { p, ctx } = me(); return clone((db.segments ?? []).filter((s) => can(p, ctx, s.object as ObjectName, 'read')).map(({ members, ...s }) => ({ ...s, static_count: members.length }))) as never; },
  async saveSegment(id, input) {
    const { p, ctx, user } = me(); if (!['lead', 'account', 'contact'].includes(input.object)) throw new ApiError('INVALID_INPUT', 'object'); if (!(user.is_admin || can(p, ctx, input.object, 'edit'))) throw new ApiError('FORBIDDEN');
    const nm = input.name.trim(); if (!nm || nm.length > 80) throw new ApiError('INVALID_INPUT', 'name'); if (input.rules.length > 50 || input.rules.some((r) => !/^[a-z][a-z0-9_.]{0,59}$/.test(r.field) || !RULE_OPS.includes(r.op) || (r.value ?? '').length > 200)) throw new ApiError('INVALID_INPUT', 'rules'); if (input.kind === 'dynamic' && !input.rules.length) throw new ApiError('INVALID_INPUT', 'rules');
    db.segments ??= []; if (db.segments.some((s) => s.name.toLowerCase() === nm.toLowerCase() && s.id !== id)) throw new ApiError('DUPLICATE_NAME');
    if (id) { const s = db.segments.find((x) => x.id === id); if (!s) throw new ApiError('NOT_FOUND'); if (s.object !== input.object || s.kind !== input.kind) throw new ApiError('INVALID_STATE'); s.name = nm; s.rules = input.kind === 'dynamic' ? clone(input.rules) : []; s.version++; audit('update', 'segment', id, null, { name: nm }); save(); return id; }
    const s = { id: this_id('sg'), name: nm, object: input.object, kind: input.kind, rules: input.kind === 'dynamic' ? clone(input.rules) : [], members: [] as string[], version: 1 }; db.segments.push(s); audit('create', 'segment', s.id, null, { name: nm }); save(); return s.id;
  },
  async setSegmentMembers(id, ids) {
    const { p, ctx, user } = me(); const s = (db.segments ?? []).find((x) => x.id === id); if (!s) throw new ApiError('NOT_FOUND'); const o = s.object as ObjectName; if (!(user.is_admin || can(p, ctx, o, 'edit'))) throw new ApiError('FORBIDDEN'); if (s.kind !== 'static') throw new ApiError('INVALID_STATE'); if (ids.length > 5000) throw new ApiError('INVALID_INPUT', 'ids');
    for (const rid of ids) { const row = find(o, rid); if (!canEditRecord(p, ctx, o, row.owner_id)) throw new ApiError('FORBIDDEN'); }
    s.members = [...new Set(ids)]; s.version++; audit('update', 'segment', id, null, { members: s.members.length }); save();
  },
  async deleteSegment(id) { const { p, ctx, user } = me(); const s = (db.segments ?? []).find((x) => x.id === id); if (!s) throw new ApiError('NOT_FOUND'); if (!(user.is_admin || can(p, ctx, s.object as ObjectName, 'edit'))) throw new ApiError('FORBIDDEN'); db.segments = (db.segments ?? []).filter((x) => x.id !== id); audit('delete', 'segment', id, null, null); save(); },
  async segmentMembers(id) { const s = (db.segments ?? []).find((x) => x.id === id); const { p, ctx } = me(); if (!s || !can(p, ctx, s.object as ObjectName, 'read')) throw new ApiError('NOT_FOUND'); return segMembers(s.object as ObjectName, s.kind, s.rules, s.members); },
  async previewSegment(o, rules) { const { p, ctx } = me(); if (!can(p, ctx, o, 'read')) throw new ApiError('FORBIDDEN'); if (rules.length > 50) throw new ApiError('INVALID_INPUT', 'rules'); const all = segMembers(o, 'dynamic', rules, []); return { count: all.length, sample: all.slice(0, 20) }; },
  async duplicatePairs(o) { const { p, ctx } = me(); if (!can(p, ctx, o, 'read')) throw new ApiError('FORBIDDEN'); const rows = coll(o).filter((r) => visible(o, r)).map((r) => mask(o, r)) as Row[]; return clone(duplicatePairs(o, rows, new Set(db.dismissed ?? []))) as DupPair<Row>[]; },
  async dismissDuplicate(o, a, b) { const { p, ctx } = me(); if (!can(p, ctx, o, 'edit') || a === b) throw new ApiError(a === b ? 'INVALID_INPUT' : 'FORBIDDEN', 'records'); const k = pairKey(a, b); db.dismissed ??= []; if (!db.dismissed.includes(k)) db.dismissed.push(k); save(); },
  async mergeRecords(o, masterId, loserId, take) {
    const { p, ctx, user } = me(); if (!['contact', 'account'].includes(o)) throw new ApiError('INVALID_INPUT', 'object'); if (!masterId || !loserId || masterId === loserId) throw new ApiError('INVALID_INPUT', 'records'); if (!can(p, ctx, o, 'edit')) throw new ApiError('FORBIDDEN');
    const m = find(o, masterId) as AnyRow & Record<string, unknown>; const l = find(o, loserId) as AnyRow & Record<string, unknown>; if (!canEditRecord(p, ctx, o, m.owner_id) || !canEditRecord(p, ctx, o, l.owner_id)) throw new ApiError('FORBIDDEN');
    const SYS = ['id', 'company_id', 'created_at', 'updated_at', 'version']; if (take.some((c) => SYS.includes(c) || !(c in l))) throw new ApiError('INVALID_INPUT', 'fields');
    const before = clone(m) as Record<string, unknown>; for (const c of take) m[c] = clone(l[c]); const moved: { t: string; id: string; f: string }[] = []; let dropped = 0;
    const point = (t: string, rows: Record<string, unknown>[], f: string, extra?: (r: Record<string, unknown>) => boolean) => { for (const r of rows) if (r[f] === loserId && r.id !== masterId && (!extra || extra(r))) { r[f] = masterId; moved.push({ t, id: String(r.id), f }); } };
    point('opportunities', db.opportunities as never, o === 'account' ? 'account_id' : 'primary_contact_id'); point('quotes', db.quotes as never, o === 'account' ? 'account_id' : 'contact_id'); if (o === 'account') { point('contacts', db.contacts as never, 'account_id'); point('accounts', db.accounts as never, 'parent_id'); } else point('contacts', db.contacts as never, 'reports_to_id' as never);
    point('activities', db.activities as never, 'related_id', (r) => r.related_type === o); point('notes', db.notes as never, 'related_id', (r) => r.related_type === o); point('emails', db.emails as never, 'related_id', (r) => r.related_type === o); if (o === 'contact') point('consents', db.consents as never, 'subject_id', (r) => r.subject_type === 'contact');
    const files = loadFiles(); point('files', files as never, 'parent_id', (r) => r.parent_type === o); saveFiles(files);
    for (const rt of db.recordTags ?? []) if (rt.object === o && rt.record_id === loserId) { if ((db.recordTags ?? []).some((x) => x.tag_id === rt.tag_id && x.object === o && x.record_id === masterId)) dropped++; else { rt.record_id = masterId; moved.push({ t: 'recordTags', id: rt.tag_id, f: 'record_id' }); } }
    db.recordTags = (db.recordTags ?? []).filter((rt) => !(rt.object === o && rt.record_id === loserId));
    for (const sg of db.segments ?? []) if (sg.object === o && sg.members.includes(loserId)) { sg.members = sg.members.filter((x) => x !== loserId); if (sg.members.includes(masterId)) dropped++; else { sg.members.push(masterId); moved.push({ t: 'segments', id: sg.id, f: 'members' }); } }
    const snap = clone(l) as Record<string, unknown>; (coll(o) as AnyRow[]).splice(coll(o).indexOf(l), 1); m.updated_at = nowIso(); m.version = (m.version as number) + 1;
    const id = this_id('mg'); (db.mergeLog ??= []).push({ id, object: o, master_id: masterId, loser_id: loserId, master_before: before, loser: snap, taken: [...take], moved, dropped, merged_by: user.id, merged_at: nowIso(), undone_at: null }); audit('update', o, masterId, before, { merged: loserId }); save(); return id;
  },
  async merges() { const { p, ctx } = me(); return clone((db.mergeLog ?? []).filter((g) => can(p, ctx, g.object, 'edit')).map((g) => ({ id: g.id, object: g.object, master_id: g.master_id, loser_id: g.loser_id, loser_title: OBJ_TITLE(g.object, g.loser), taken: g.taken, dropped: g.dropped, merged_at: g.merged_at, undone_at: g.undone_at, can_undo: !g.undone_at && Date.now() - Date.parse(g.merged_at) < 7 * 86_400_000 })).sort((a, b) => b.merged_at.localeCompare(a.merged_at))); },
  async undoMerge(id) {
    const { p, ctx } = me(); const g = (db.mergeLog ?? []).find((x) => x.id === id); if (!g) throw new ApiError('NOT_FOUND'); if (!can(p, ctx, g.object, 'edit')) throw new ApiError('FORBIDDEN'); if (g.undone_at || Date.now() - Date.parse(g.merged_at) >= 7 * 86_400_000) throw new ApiError('INVALID_STATE');
    const o = g.object; const m = coll(o).find((x) => x.id === g.master_id) as (AnyRow & Record<string, unknown>) | undefined; if (!m) throw new ApiError('INVALID_STATE'); if (!canEditRecord(p, ctx, o, m.owner_id)) throw new ApiError('FORBIDDEN');
    (coll(o) as unknown[]).push(clone(g.loser)); const tables: Record<string, Record<string, unknown>[]> = { opportunities: db.opportunities as never, quotes: db.quotes as never, contacts: db.contacts as never, accounts: db.accounts as never, activities: db.activities as never, notes: db.notes as never, emails: db.emails as never, consents: db.consents as never, files: loadFiles() as never };
    for (const mv of g.moved) { if (mv.t === 'recordTags') { const rt = (db.recordTags ?? []).find((x) => x.tag_id === mv.id && x.object === o && x.record_id === g.master_id); if (rt) rt.record_id = g.loser_id; } else if (mv.t === 'segments') { const sg = (db.segments ?? []).find((x) => x.id === mv.id); if (sg) { sg.members = sg.members.filter((x) => x !== g.master_id); sg.members.push(g.loser_id); } } else { const r = tables[mv.t]?.find((x) => x.id === mv.id); if (r && r[mv.f] === g.master_id) r[mv.f] = g.loser_id; } }
    saveFiles(tables.files as never); for (const c of g.taken) m[c] = clone(g.master_before[c]); g.undone_at = nowIso(); audit('update', o, g.master_id, null, { unmerged: g.loser_id }); save();
  },
  async mergeRedirect(o, id) { me(); let cur = id; for (let i = 0; i < 5; i++) { const g = [...(db.mergeLog ?? [])].reverse().find((x) => x.object === o && x.loser_id === cur && !x.undone_at); if (!g) break; cur = g.master_id; } return cur === id ? null : cur; },
  booking: fakeBooking,
  studio: fakeStudio,
  loyalty: fakeLoyalty,
  inbox: fakeInbox,
  outreach: fakeOutreach,
  collab: fakeCollab,
  automation: fakeAutomation,
  platform: fakePlatform,
  async approvalRules() { me(); return clone(db.approvalRules ?? []); },
  async saveApprovalRule(id, input) {
    admin(); const nm = input.name.trim(); if (!nm || nm.length > 80) throw new ApiError('INVALID_INPUT', 'name'); if (input.min_discount_bp === null && input.min_total_fils === null) throw new ApiError('INVALID_INPUT', 'threshold');
    if (input.min_discount_bp !== null && !(input.min_discount_bp >= 1 && input.min_discount_bp <= 10000)) throw new ApiError('INVALID_INPUT', 'discount'); if (input.min_total_fils !== null && !(input.min_total_fils > 0)) throw new ApiError('INVALID_INPUT', 'total');
    if (!['manager', 'admin', 'user'].includes(input.approver_kind) || (input.approver_kind === 'user' && !db.users.some((u) => u.id === input.approver_user_id && u.active))) throw new ApiError('INVALID_INPUT', 'approver');
    db.approvalRules ??= []; if (db.approvalRules.some((r) => r.name.toLowerCase() === nm.toLowerCase() && r.id !== id)) throw new ApiError('DUPLICATE_NAME'); const row = { id: id ?? this_id('ar'), name: nm, min_discount_bp: input.min_discount_bp, min_total_fils: input.min_total_fils, approver_kind: input.approver_kind, approver_user_id: input.approver_kind === 'user' ? input.approver_user_id : null, active: input.active };
    if (id) { const i = db.approvalRules.findIndex((r) => r.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); db.approvalRules[i] = row; } else db.approvalRules.push(row); audit(id ? 'update' : 'create', 'approval_rule', row.id, null, { name: nm }); save(); return row.id;
  },
  async deleteApprovalRule(id) { admin(); if (!(db.approvalRules ?? []).some((r) => r.id === id)) throw new ApiError('NOT_FOUND'); db.approvalRules = (db.approvalRules ?? []).filter((r) => r.id !== id); audit('delete', 'approval_rule', id, null, null); save(); },
  async approvals() { const { user } = me(); return clone((db.approvals ?? []).filter((a) => a.requested_by === user.id || user.is_admin || mayDecideNow(a)).map((a) => approvalView(a, user.id, mayDecideNow(a))).sort((x, y) => y.created_at.localeCompare(x.created_at))); },
  async requestApproval(quoteId, reason) {
    const { p, ctx, user } = me(); const q = find('quote', quoteId) as unknown as Quote; if (!can(p, ctx, 'quote', 'edit') || !canEditRecord(p, ctx, 'quote', q.owner_id)) throw new ApiError('FORBIDDEN'); if (q.status !== 'draft') throw new ApiError('INVALID_STATE'); const rule = quoteRule(q); if (!rule) throw new ApiError('APPROVAL_NOT_NEEDED');
    if ((db.approvals ?? []).some((a) => a.record_id === q.id && (a.status === 'pending' || (a.status === 'approved' && a.quote_version === q.version)))) throw new ApiError('INVALID_STATE'); if (reason.length > 500) throw new ApiError('INVALID_INPUT', 'reason');
    const row = { id: this_id('ap'), rule_id: rule.id, record_id: q.id, quote_version: q.version, requested_by: user.id, reason, status: 'pending' as const, decided_by: null, decided_at: null, decision_note: '', created_at: nowIso() }; (db.approvals ??= []).push(row); audit('create', 'approval_request', row.id, null, { quote: q.number }); save(); return row.id;
  },
  async decideApproval(id, approve, note) {
    const { user } = me(); const a = (db.approvals ?? []).find((x) => x.id === id); if (!a || !(a.requested_by === user.id || user.is_admin || mayDecideNow(a))) throw new ApiError('NOT_FOUND'); if (a.status !== 'pending') throw new ApiError('INVALID_STATE'); if (!mayDecideNow(a)) throw new ApiError('FORBIDDEN');
    if (note.length > 500) throw new ApiError('INVALID_INPUT', 'note'); if (!approve && !note.trim()) throw new ApiError('NOTE_REQUIRED'); const q = find('quote', a.record_id) as unknown as Quote; if (q.version !== a.quote_version) throw new ApiError('INVALID_STATE');
    a.status = approve ? 'approved' : 'rejected'; a.decided_by = user.id; a.decided_at = nowIso(); a.decision_note = note; audit('update', 'approval_request', id, null, { status: a.status }); save();
  },
  async recallApproval(id) { const { user } = me(); const a = (db.approvals ?? []).find((x) => x.id === id && x.requested_by === user.id && x.status === 'pending'); if (!a) throw new ApiError('NOT_FOUND'); a.status = 'recalled'; a.decided_at = nowIso(); save(); },
  async quoteApproval(quoteId) {
    const { p, ctx } = me(); const q = (db.quotes.find((x) => x.id === quoteId)) as Quote | undefined; if (!q || !canSeeRecord(p, ctx, 'quote', q.owner_id)) return null; const rule = quoteRule(q); const last = [...(db.approvals ?? [])].reverse().find((a) => a.record_id === q.id);
    return { needed: !!rule, rule_name: rule?.name ?? null, request_id: last?.id ?? null, status: last?.status ?? null, note: last?.decision_note ?? '', approved: !!last && last.status === 'approved' && last.quote_version === q.version, pending: last?.status === 'pending' };
  },
  async teams() { admin(); return clone(db.teams ?? []); },
  async saveTeam(id, name, sharing) {
    admin(); const nm = name.trim(); if (!nm || nm.length > 80) throw new ApiError('INVALID_INPUT', 'name'); db.teams ??= []; if (db.teams.some((t) => t.name.toLowerCase() === nm.toLowerCase() && t.id !== id)) throw new ApiError('DUPLICATE_NAME');
    if (id) { const t = db.teams.find((x) => x.id === id); if (!t) throw new ApiError('NOT_FOUND'); t.name = nm; t.sharing = sharing; audit('update', 'team', id, null, { name: nm, sharing }); save(); return id; }
    const t = { id: this_id('tm'), name: nm, sharing, memberIds: [] as string[] }; db.teams.push(t); audit('create', 'team', t.id, null, { name: nm }); save(); return t.id;
  },
  async setTeamMembers(id, userIds) { admin(); const t = (db.teams ?? []).find((x) => x.id === id); if (!t) throw new ApiError('NOT_FOUND'); if (userIds.some((u) => !db.users.some((x) => x.id === u && x.active))) throw new ApiError('INVALID_INPUT', 'users'); t.memberIds = [...new Set(userIds)]; audit('update', 'team', id, null, { members: t.memberIds.length }); save(); },
  async deleteTeam(id) { admin(); if (!(db.teams ?? []).some((t) => t.id === id)) throw new ApiError('NOT_FOUND'); db.teams = (db.teams ?? []).filter((t) => t.id !== id); audit('delete', 'team', id, null, null); save(); },
  async saveRole(id, name, parentId) {
    admin(); const nm = name.trim(); if (!nm) throw new ApiError('INVALID_INPUT', 'name'); if (db.roles.some((r) => r.name.toLowerCase() === nm.toLowerCase() && r.id !== id)) throw new ApiError('DUPLICATE_NAME');
    if (parentId && !db.roles.some((r) => r.id === parentId)) throw new ApiError('INVALID_INPUT', 'parent_id');
    if (id) { const r = db.roles.find((x) => x.id === id); if (!r) throw new ApiError('NOT_FOUND'); if (parentId && (parentId === id || roleSubtree(db.roles, id).has(parentId))) throw new ApiError('ROLE_CYCLE'); r.name = nm; r.parentId = parentId; audit('permission_change', 'app_role', id, null, { name: nm, parent_id: parentId }, 'role changed'); save(); return id; }
    const r = { id: this_id('r'), name: nm, parentId }; db.roles.push(r); audit('permission_change', 'app_role', r.id, null, { name: nm, parent_id: parentId }, 'role created'); save(); return r.id;
  },
  async deleteRole(id) {
    admin(); if (!db.roles.some((r) => r.id === id)) throw new ApiError('NOT_FOUND'); if (db.users.some((u) => u.role_id === id)) throw new ApiError('ROLE_IN_USE'); if (db.roles.some((r) => r.parentId === id)) throw new ApiError('ROLE_HAS_CHILDREN');
    db.roles = db.roles.filter((r) => r.id !== id); audit('permission_change', 'app_role', id, null, null, 'role deleted'); save();
  },
  async saveStage(id, patch) {
    admin(); const need = () => { if (!db.stages.some((s) => s.is_won) || !db.stages.some((s) => s.is_closed && !s.is_won) || !db.stages.some((s) => !s.is_closed)) throw new ApiError('STAGE_REQUIRED'); };
    const next = { ...(id ? db.stages.find((s) => s.id === id) : { name: { en: '', ar: '' }, probability: 10, category: 'pipeline', is_closed: false, is_won: false }), ...patch } as typeof db.stages[number];
    if (!next.name.en.trim() || !next.name.ar.trim()) throw new ApiError('INVALID_INPUT', 'name'); if (!(next.probability >= 0 && next.probability <= 100) || !['pipeline', 'best_case', 'commit', 'closed', 'omitted'].includes(next.category) || (next.is_won && !next.is_closed)) throw new ApiError('INVALID_INPUT', 'values');
    const before = clone(db.stages);
    if (id) { const s = db.stages.find((x) => x.id === id); if (!s) throw new ApiError('NOT_FOUND'); Object.assign(s, next); } else { next.id = this_id('st'); next.position = Math.max(0, ...db.stages.map((x) => x.position)) + 1; db.stages.push(next); }
    try { need(); } catch (e) { db.stages = before; throw e; } save(); return next.id;
  },
  async deleteStage(id) {
    admin(); if (!db.stages.some((s) => s.id === id)) throw new ApiError('NOT_FOUND'); if (db.opportunities.some((o) => o.stage_id === id)) throw new ApiError('STAGE_IN_USE');
    const rest = db.stages.filter((s) => s.id !== id); if (!rest.some((s) => s.is_won) || !rest.some((s) => s.is_closed && !s.is_won) || !rest.some((s) => !s.is_closed)) throw new ApiError('STAGE_REQUIRED'); db.stages = rest; save();
  },
  async assignmentRules() { admin(); return clone([...db.rules].sort((a, b) => a.position - b.position)); },
  async saveAssignmentRule(id, patch) {
    admin(); const fields = ['source', 'industry', 'country', 'city', '*'];
    if (patch.field !== undefined && !fields.includes(patch.field)) throw new ApiError('INVALID_INPUT', 'field');
    if (patch.owner_ids !== undefined && (!Array.isArray(patch.owner_ids) || patch.owner_ids.length < 1 || patch.owner_ids.length > 50 || patch.owner_ids.some((o) => !db.users.some((u) => u.id === o && u.active)))) throw new ApiError('INVALID_INPUT', 'owner_ids');
    const cur = id ? db.rules.find((r) => r.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND');
    const next = { ...(cur ?? { id: '', company_id: db.company.id, position: Math.max(0, ...db.rules.map((r) => r.position)) + 1, field: '*' as const, equals: '', owner_ids: [] as string[], active: true }), ...patch, equals: (patch.equals ?? cur?.equals ?? '').trim() };
    if (!next.owner_ids.length) throw new ApiError('INVALID_INPUT', 'owner_ids'); if (next.field !== '*' && !next.equals) throw new ApiError('INVALID_INPUT', 'equals');
    if (cur) Object.assign(cur, next); else { next.id = `ar-${++db.seq}`; db.rules.push(next); } save(); return next.id;
  },
  async deleteAssignmentRule(id) { admin(); const i = db.rules.findIndex((r) => r.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); db.rules.splice(i, 1); save(); },
  async moveAssignmentRule(id, dir) {
    admin(); const list = [...db.rules].sort((a, b) => a.position - b.position); const i = list.findIndex((r) => r.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); const j = i + dir; if (j < 0 || j >= list.length) return;
    const a = list[i]!; const b = list[j]!; [a.position, b.position] = [b.position, a.position]; save();
  },
  async reorderStage(id, dir) {
    admin(); const list = [...db.stages].sort((a, b) => a.position - b.position); const i = list.findIndex((s) => s.id === id); if (i < 0) throw new ApiError('NOT_FOUND'); const j = i + dir; if (j < 0 || j >= list.length) return;
    const a = list[i]!; const b = list[j]!; [a.position, b.position] = [b.position, a.position]; save();
  },
  async permissionSets() { manager(); return clone(db.sets); },
  async adminUsers() { manager(); return clone(db.users); },
  async companyModules() { me(); return Object.fromEntries(MODULES.map((k) => [k, { web: db.companyModules?.[k]?.web ?? true, mobile: db.companyModules?.[k]?.mobile ?? true, desktop: db.companyModules?.[k]?.desktop ?? true }])) as Record<ModuleKey, ModuleFlags>; },
  async setCompanyModule(module, f) { admin(); if (!MODULES.includes(module)) throw new ApiError('INVALID_INPUT', 'module'); const before = db.companyModules?.[module] ?? { web: true, mobile: true, desktop: true }; db.companyModules = { ...db.companyModules, [module]: { ...f } }; audit('permission_change', 'company_module', module, before, f); save(); },
  async setUserModule(userId, module, f) { manager(userId); const u = db.users.find((x) => x.id === userId); if (!u) throw new ApiError('NOT_FOUND'); if (!MODULES.includes(module)) throw new ApiError('INVALID_INPUT', 'module'); const before = u.modules?.[module] ?? null; const next = { ...u.modules }; if (f) next[module] = { ...f }; else delete next[module]; u.modules = next; audit('permission_change', 'user_profile', userId, { module, flags: before }, { module, flags: f }); save(); },
  async setManager(userId, on) { admin(); const u = db.users.find((x) => x.id === userId); if (!u) throw new ApiError('NOT_FOUND'); u.can_manage_access = on; audit('permission_change', 'user_profile', userId, { can_manage_access: !on }, { can_manage_access: on }); save(); },
  async saveSetGrants(setId, grants, fields) {
    const mm = manager(); const s = db.sets.find((x) => x.id === setId); if (!s) throw new ApiError('NOT_FOUND'); if (!mm.user.is_admin && mm.user.set_ids.includes(setId)) throw new ApiError('FORBIDDEN');
    const before = clone(s); s.grants = grants; s.fields = fields; audit('permission_change', 'permission_set', setId, { grants: before.grants, fields: before.fields }, { grants, fields }); save();
  },
  async assignSets(userId, setIds) {
    manager(userId); const u = db.users.find((x) => x.id === userId); if (!u) throw new ApiError('NOT_FOUND');
    if (setIds.some((s) => !db.sets.some((x) => x.id === s))) throw new ApiError('NOT_FOUND');
    const before = [...u.set_ids]; u.set_ids = [...new Set(setIds)]; audit('permission_change', 'user_profile', userId, { set_ids: before }, { set_ids: u.set_ids }); save();
  },
  async setUserRole(userId, roleId) {
    manager(userId); const u = db.users.find((x) => x.id === userId); if (!u) throw new ApiError('NOT_FOUND');
    if (roleId && !db.roles.some((r) => r.id === roleId)) throw new ApiError('NOT_FOUND');
    const before = u.role_id; u.role_id = roleId; audit('permission_change', 'user_profile', userId, { role_id: before }, { role_id: roleId }); save();
  },
  async setUserActive(userId, active) {
    const m = admin(); const u = db.users.find((x) => x.id === userId); if (!u) throw new ApiError('NOT_FOUND');
    if (u.id === m.user.id && !active) throw new ApiError('INVALID_INPUT', 'self');
    u.active = active; audit('permission_change', 'user_profile', userId, { active: !active }, { active }); save();
  },
  async saveCustomField(def) {
    admin();
    if (!validKey(def.key)) throw new ApiError('INVALID_INPUT', 'key');
    if (def.type === 'picklist' && !(def.options?.length)) throw new ApiError('INVALID_INPUT', 'options');
    const existing = def.id ? db.defs.find((d) => d.id === def.id) : db.defs.find((d) => d.object === def.object && d.key === def.key);
    const used = (o: ObjectName, key: string) => coll(o).some((r) => key in (r.custom ?? {}));
    if (existing && !def.id && existing.key === def.key) throw new ApiError('INVALID_INPUT', 'key:DUPLICATE');
    if (existing) {
      if (!canChangeType(existing.type, def.type, used(existing.object as ObjectName, existing.key))) throw new ApiError('FIELD_IN_USE', existing.key);
      const before = clone(existing); Object.assign(existing, { ...def, id: existing.id }); audit('update', 'custom_field_def', existing.id, before, existing);
    } else { const d = { ...def, id: id('cf') } as CustomFieldDef; db.defs.push(d); audit('create', 'custom_field_def', d.id, null, d); }
    save();
  },
  async deleteCustomField(fid) {
    admin(); const d = db.defs.find((x) => x.id === fid); if (!d) throw new ApiError('NOT_FOUND');
    if (coll(d.object as ObjectName).some((r) => d.key in (r.custom ?? {}))) throw new ApiError('FIELD_IN_USE', d.key);
    db.defs = db.defs.filter((x) => x.id !== fid); audit('delete', 'custom_field_def', fid, d, null); save();
  },
  async audit(f) {
    admin();
    return clone(db.audit.filter((a) => (!f?.object || a.object === f.object) && (!f?.recordId || a.recordId === f.recordId) && (!f?.actorId || a.actorId === f.actorId)).slice(0, 500));
  },

  // ------------------------------------------------------------ privacy
  async consents(type, rid) { me(); if (!relatedVisible(type, rid)) throw new ApiError('NOT_FOUND'); return clone(db.consents.filter((c) => c.subject_type === type && c.subject_id === rid).sort((a, b) => b.at.localeCompare(a.at))); },
  async setConsent(type, rid, purpose, granted, proof) {
    me(); if (!relatedVisible(type, rid)) throw new ApiError('NOT_FOUND');
    if (granted && !proof.trim()) throw new ApiError('PROOF_REQUIRED');
    db.consents.forEach((c) => { if (c.subject_type === type && c.subject_id === rid && c.purpose === purpose && !c.withdrawn_at) c.withdrawn_at = nowIso(); });
    db.consents.push({ id: id('cn'), company_id: db.company.id, subject_type: type, subject_id: rid, purpose, granted, proof: proof.trim(), at: nowIso(), withdrawn_at: granted ? null : nowIso() }); save();
  },
  async requestDeletion(type, rid) {
    admin();
    const at = nowIso();
    const req = { id: id('dr'), subject_type: type, subject_id: rid, status: 'requested', requested_at: at };
    if (type === 'contact') { const c = db.contacts.find((x) => x.id === rid); if (!c) throw new ApiError('NOT_FOUND'); Object.assign(c, anonymiseContact(c, at), { version: c.version + 1 }); }
    else { const l = db.leads.find((x) => x.id === rid); if (!l) throw new ApiError('NOT_FOUND'); Object.assign(l, anonymiseLead(l, at), { version: l.version + 1 }); }
    db.notes.forEach((n) => { if (n.related_type === type && n.related_id === rid) n.body = '[removed on request]'; });
    db.emails.forEach((e) => { if (e.related_type === type && e.related_id === rid) { e.from_addr = ''; e.to_addr = ''; e.subject = '[removed]'; e.body = ''; } });
    db.activities.forEach((a) => { if (a.related_type === type && a.related_id === rid) a.description = ''; });
    db.consents.forEach((c) => { if (c.subject_type === type && c.subject_id === rid && !c.withdrawn_at) c.withdrawn_at = at; });
    const pii = ['first_name', 'last_name', 'title', 'email', 'phone', 'mobile', 'description', 'reports_to_id'];
    db.audit.forEach((a) => { if (a.object === type && a.recordId === rid) { for (const k of pii) { if (a.before) delete a.before[k]; if (a.after) delete a.after[k]; } } });
    req.status = 'done'; db.deletions.unshift(req);
    audit('privacy', type, rid, null, null, 'erasure completed'); save();
  },
  async exportSubject(type, rid) {
    admin();
    const subject = type === 'contact' ? db.contacts.find((c) => c.id === rid) : db.leads.find((l) => l.id === rid);
    if (!subject) throw new ApiError('NOT_FOUND');
    audit('export', type, rid, null, null, 'subject access export'); save();
    return clone({ exported_at: nowIso(), subject, activities: db.activities.filter((a) => a.related_type === type && a.related_id === rid), notes: db.notes.filter((n) => n.related_type === type && n.related_id === rid), emails: db.emails.filter((e) => e.related_type === type && e.related_id === rid), consents: db.consents.filter((c) => c.subject_type === type && c.subject_id === rid) });
  },
  async deletionRequests() { admin(); return clone(db.deletions); },
};

/** Report fields a user may pick, for the report builder UI. */
export const reportFieldsFor = (object: string) => Object.keys(REPORT_FIELDS[object] ?? {});

/** What the HR module needs from the shared foundation: who is signed in, what they may do, and the shared audit log. */
export function hrHost() {
  const { user, p, ctx } = me();
  return {
    userId: user.id, isAdmin: user.is_admin, users: db.users.map((u) => ({ id: u.id, name: u.name })), companyName: db.company.name, companyTrn: (db.company as { trn?: string | null }).trn ?? '',
    can: (object: string, action: Action) => can(p, ctx, object, action),
    holders: (object: string, action: Action) => db.users.filter((u) => u.active && can({ id: u.id, roleId: u.role_id, isAdmin: u.is_admin, setIds: u.set_ids, active: true }, ctx, object, action)).map((u) => u.id),
    /** writes the audit entry without telling screens to reload (a read must not trigger another read) */
    audit: (action: AuditEntry['action'], object: string, recordId: string, note?: string) => { audit(action, object, recordId, null, null, note); persist(); },
    onChange: (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
  };
}

/** the appointment store lives in the demo database so it is saved and reset with everything else; public pages have no session */
export function bookingHost() {
  const bk = (db.bk ??= emptyBk(new Date())); const hostMe = () => me();
  return { bk, save, can: (a: Action) => { const { p, ctx } = hostMe(); return can(p, ctx, 'booking', a); }, isAdmin: () => hostMe().user.is_admin, userId: () => hostMe().user.id, company: db.company.name, audit: (a: AuditEntry['action'], o: string, id: string) => { audit(a, o, id, null, null); } };
}
export function loyaltyHost() {
  const { user, p, ctx } = me(); const lo = (db.lo ??= emptyLo());
  return { lo, can: (a: Action) => can(p, ctx, 'loyalty', a), isAdmin: () => user.is_admin, canSee: (cid: string) => { const c = db.contacts.find((x) => x.id === cid); return !!c && canSeeRecord(p, ctx, 'contact', c.owner_id); }, done: () => { save(); notifyChange(); } };
}
/** what inbox, outreach, collaboration and platform need from the demo database: one store, the caller's rights, and the CRM records they link to */
export function growthHost() {
  const { user, p, ctx } = me(); const gr = (db.gr = ensureGr(db.gr)); const digits = (s: string) => s.replace(/\D/g, '');
  return {
    gr, now: nowIso, id, userId: () => user.id, isAdmin: () => user.is_admin, done: () => { save(); notifyChange(); },
    can: (o: string, a: Action) => user.is_admin || can(p, ctx, o as never, a),
    userExists: (uid: string) => db.users.some((u) => u.id === uid && u.active), users: () => db.users.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name })),
    canSee: (o: 'contact' | 'lead', rid: string) => { const r = (o === 'contact' ? db.contacts : db.leads).find((x) => x.id === rid); return !!r && canSeeRecord(p, ctx, o, r.owner_id); },
    /** who a phone number or email already belongs to (system lookup, like the database function) */
    findPerson: (channel: string, handle: string) => {
      const h = handle.trim().toLowerCase(); const d = digits(handle); const hit = (r: { email: string; phone: string; mobile: string }) => (channel === 'email' ? r.email.toLowerCase() === h : d.length >= 7 && (digits(r.mobile) === d || digits(r.phone) === d));
      return { contact: db.contacts.find((c) => !c.anonymised_at && hit(c))?.id ?? null, lead: db.leads.find((l) => l.status !== 'converted' && hit(l))?.id ?? null };
    },
    /** a lead made by the system (chatbot, public form) is owned by the person acting, or by the owner a territory names */
    addLead: (values: Record<string, unknown>, ownerId?: string | null) => { const row = blank('lead', ownerId ?? user.id, values); db.leads.push(row as unknown as Lead); audit('create', 'lead', row.id, null, row); fireAutomation('lead_created', 'lead', row); return row.id; },
    addActivity: (values: Record<string, unknown>, ownerId: string | null) => { const row = blank('activity', ownerId ?? user.id, values); db.activities.push(row as unknown as Activity); audit('create', 'activity', row.id, null, row); return row.id; },
    accountName: (aid: string) => db.accounts.find((a) => a.id === aid)?.name ?? '',
    contacts: () => db.contacts, leads: () => db.leads, db: () => db,
  };
}
/** the same store for a public page: nobody is signed in, so every rule here is the rule of the page itself */
export function publicHost() {
  const gr = (db.gr = ensureGr(db.gr)); const admin = db.users.find((u) => u.is_admin && u.active)?.id ?? null;
  return {
    gr, id, now: nowIso, company: db.company.name, adminId: () => admin, done: () => { save(); notifyChange(); }, contacts: () => db.contacts, leads: () => db.leads,
    addLead: (values: Record<string, unknown>, ownerId: string | null) => { const row = blank('lead', ownerId ?? admin ?? '', values); db.leads.push(row as unknown as Lead); audit('create', 'lead', row.id, null, row); fireAutomation('lead_created', 'lead', row); return row.id; },
    addActivity: (values: Record<string, unknown>, ownerId: string | null) => { const row = blank('activity', ownerId ?? admin ?? '', values); db.activities.push(row as unknown as Activity); audit('create', 'activity', row.id, null, row); return row.id; },
    addConsent: (type: 'lead' | 'contact', rid: string, proof: string) => { db.consents.push({ id: id('cn'), company_id: db.company.id, subject_type: type, subject_id: rid, purpose: 'marketing', granted: true, proof, at: nowIso(), withdrawn_at: null }); },
  };
}
export function studioHost() {
  const { user } = me(); const st = (db.st ??= emptySt(user.id));
  return { st, can: (a: Action) => { const { p, ctx } = me(); return can(p, ctx, 'studio', a); }, isAdmin: () => me().user.is_admin, userId: () => user.id, done: () => { save(); notifyChange(); } };
}
export const notifyChange = () => listeners.forEach((f) => f());

/** What the shop needs from the CRM side: is the optional contact link switched on, and which contacts may this person see. */
export function crmHost() {
  return { linkEnabled: () => db.company.settings.commerce_crm_link === true, contacts: () => fakeApi.list('contact'), contactName: (id: string) => { const c = db.contacts.find((x) => x.id === id); return c ? [c.first_name, c.last_name].filter(Boolean).join(' ') : ''; } };
}

/** the demo's mail log: a sent email is logged on the record (refused when the person opted out); an inbound one is matched to a contact or lead by its sender address */
export function emailHost() {
  const rec = (type: string, rid: string) => (type === 'lead' ? db.leads : type === 'contact' ? db.contacts : type === 'account' ? db.accounts : db.opportunities).find((x) => x.id === rid) as { email_opt_out?: boolean } | undefined;
  return {
    sent(type: string, rid: string, to: string, subject: string, body: string): string {
      const r = rec(type, rid); if (!r) throw new ApiError('NOT_FOUND'); if (r.email_opt_out) throw new ApiError('EMAIL_OPT_OUT');
      const me = db.users.find((u) => u.id === db.session); const row = { id: id('em'), company_id: db.company.id, related_type: type, related_id: rid, direction: 'out', from_addr: me?.email ?? '', to_addr: to, subject, body, message_id: id('mid'), at: nowIso(), matched: true };
      db.emails.push(row as never); save(); return row.id;
    },
    inbound(from: string, subject: string, body: string): 'matched' | 'unmatched' {
      const f = from.trim().toLowerCase(); const c = db.contacts.find((x) => x.email.toLowerCase() === f); const l = c ? undefined : db.leads.find((x) => x.email.toLowerCase() === f);
      const hit = c ? { t: 'contact', i: c.id } : l ? { t: 'lead', i: l.id } : null;
      db.emails.push({ id: id('em'), company_id: db.company.id, related_type: hit?.t ?? null, related_id: hit?.i ?? null, direction: 'in', from_addr: f, to_addr: '', subject, body, message_id: id('mid'), at: nowIso(), matched: !!hit } as never); save(); return hit ? 'matched' : 'unmatched';
    },
  };
}

/** what marketing needs from the CRM side: everyone with an email who has active marketing consent and has not opted out (the demo's equivalent of the database function) */
export function marketingFeed() {
  const consented = (type: 'lead' | 'contact', rid: string) => db.consents.some((c) => c.subject_type === type && c.subject_id === rid && c.purpose === 'marketing' && c.granted && !c.withdrawn_at);
  const people = [...db.contacts.filter((c) => !c.anonymised_at).map((c) => ({ type: 'contact' as const, id: c.id, email: c.email, optedOut: !!c.email_opt_out })), ...db.leads.map((l) => ({ type: 'lead' as const, id: l.id, email: l.email, optedOut: !!l.email_opt_out }))];
  return people.map((p) => ({ ...p, email: p.email.trim().toLowerCase(), consent: consented(p.type, p.id) }));
}
/** the unsubscribe link: marketing consent is withdrawn and the person is marked opted out */
export function marketingWithdraw(type: 'lead' | 'contact', rid: string) {
  db.consents.forEach((c) => { if (c.subject_type === type && c.subject_id === rid && c.purpose === 'marketing' && !c.withdrawn_at) c.withdrawn_at = nowIso(); });
  db.consents.push({ id: id('cn'), company_id: db.company.id, subject_type: type, subject_id: rid, purpose: 'marketing', granted: false, proof: 'unsubscribe link', at: nowIso(), withdrawn_at: nowIso() });
  const row = (type === 'contact' ? db.contacts : db.leads).find((x) => x.id === rid) as { email_opt_out?: boolean } | undefined; if (row) row.email_opt_out = true; save();
}
