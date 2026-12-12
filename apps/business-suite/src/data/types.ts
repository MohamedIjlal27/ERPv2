import type { Action, Grants, PermissionSet, Role } from '@/core/permissions';
import type { CustomFieldDef } from '@/core/customFields';
import type { ImportReport } from '@/core/csv';
import type { ForecastRow } from '@/core/forecast';
import type { ReportDef, ReportResult } from '@/core/reports';
import type { ConvertOptions, DuplicateMatch } from '@/core/leads';
import type { StageDef } from '@/core/pipeline';
import type { Reason, Suggestion } from '@/core/scoring';
import type { SegmentRule } from '@/core/segments';
import type { ApprovalRuleDef } from '@/core/approvals';
import type { DupPair } from '@/core/dupes';
import type { AuditEntry } from '@/core/audit';
import type { AssignmentRule, Company, Consent, EmailLog, Note, Quote, QuoteLine, StageHistory } from '@/core/records';
export type { AssignmentRule };

export type ObjectName = 'lead' | 'account' | 'contact' | 'opportunity' | 'quote' | 'product' | 'activity';
export const OBJECTS: ObjectName[] = ['lead', 'account', 'contact', 'opportunity', 'quote', 'product', 'activity'];

/** A row as the signed-in user may see it: hidden fields are absent. Field names are the SQL column names. */
export type Row = { id: string; owner_id: string | null; version: number; custom: Record<string, unknown>; created_at: string; updated_at: string } & Record<string, unknown>;

export class ApiError extends Error {
  constructor(readonly code: string, readonly detail?: string) { super(code); this.name = 'ApiError'; }
}

export interface UserRow { id: string; name: string; email: string; role_id: string | null; is_admin: boolean; active: boolean; set_ids: string[] }
export interface SessionInfo {
  user: UserRow; roleName: string; isAdmin: boolean; company: Company;
  can: Record<ObjectName, Partial<Record<Action, boolean>>>;
}
export interface QuoteInput { opportunity_id?: string; contact_id?: string | null; expires_on?: string; discount_bp: number; shipping_fils: number; notes?: string; language?: 'en' | 'ar' | 'both'; lines: { product_id?: string | null; description: string; qty: number; unit_price: number; discount_bp: number }[] }
export interface Timeline { activities: Row[]; notes: Note[]; emails: EmailLog[]; history: StageHistory[] }
export interface ReportSubscription { id: string; report_id: string; frequency: 'weekly' | 'monthly'; last_sent_on: string | null }
export interface SavedReport { id: string; name: string; definition: ReportDef; shared: boolean; on_dashboard: boolean; owner_id: string }
export interface PersonLike { id?: string; first_name: string; last_name: string; email: string; phone: string; mobile: string; company_name?: string }

/** The one interface every screen uses. Two implementations: in-browser fake (demo and tests) and Supabase (calls the SQL functions). */
import type { AutomationRule, AutomationRun, OutboxRow } from '@/core/automation';
export type { AutomationRule, AutomationRun, OutboxRow };
export type AttachParent = 'lead' | 'account' | 'contact' | 'opportunity' | 'quote' | 'hr_document' | 'shop_product' | 'hr_expense';
export interface AttachmentRow { id: string; name: string; mime: string; size_bytes: number; uploaded_by: string | null; created_at: string }
export const ATTACH_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/csv', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
export interface FilesApi {
  list(type: AttachParent, id: string): Promise<AttachmentRow[]>;
  add(type: AttachParent, id: string, file: { name: string; type: string; data: ArrayBuffer }): Promise<string>;
  download(id: string): Promise<{ name: string; blob: Blob }>;
  remove(id: string): Promise<void>;
}
export interface DataApi {
  readonly mode: 'fake' | 'supabase';
  // session
  demoUsers(): { id: string; name: string; roleName: string; isAdmin: boolean }[];
  signIn(userId: string): Promise<SessionInfo>;
  signOut(): Promise<void>;
  session(): SessionInfo | null;
  subscribe(cb: () => void): () => void;
  /** real sign-in (only the Supabase implementation has it): a code sent by email */
  auth?: { requestCode(email: string): Promise<void>; verifyCode(email: string, code: string): Promise<SessionInfo>; restore(): Promise<SessionInfo | null> };
  /** files attached to records (demo store in the browser, or the Node server's file store) */
  files?: FilesApi;
  /** "email me this report": own subscriptions only */
  reportSubscriptions(): Promise<ReportSubscription[]>;
  subscribeReport(reportId: string, frequency: 'weekly' | 'monthly'): Promise<string>;
  unsubscribeReport(id: string): Promise<void>;
  /** administrators: automation rules, what they did, and the email outbox */
  automationRules(): Promise<AutomationRule[]>;
  saveAutomationRule(id: string | null, patch: Partial<Omit<AutomationRule, 'id' | 'version'>>): Promise<string>;
  deleteAutomationRule(id: string): Promise<void>;
  automationRuns(): Promise<AutomationRun[]>;
  outbox(): Promise<OutboxRow[]>;
  // reads
  list(object: ObjectName): Promise<Row[]>;
  get(object: ObjectName, id: string): Promise<Row>;
  users(): Promise<{ id: string; name: string; role_id: string | null }[]>;
  stages(): Promise<StageDef[]>;
  customFields(object?: ObjectName): Promise<CustomFieldDef[]>;
  timeline(type: 'lead' | 'account' | 'contact' | 'opportunity' | 'quote', id: string): Promise<Timeline>;
  quoteLines(quoteId: string): Promise<QuoteLine[]>;
  // writes (the server re-checks everything)
  create(object: ObjectName, values: Record<string, unknown>): Promise<string>;
  update(object: ObjectName, id: string, patch: Record<string, unknown>, version: number): Promise<number>;
  remove(object: ObjectName, id: string): Promise<void>;
  /** the database's full-text search over everything the person may see (database mode only; the demo store has none) */
  searchServer?(q: string): Promise<{ kind: string; id: string; title: string; detail: string }[]>;
  convertLead(id: string, opts: ConvertOptions): Promise<{ account_id: string; contact_id: string; opportunity_id: string | null }>;
  moveStage(oppId: string, stageId: string, version: number, lostReason?: string): Promise<Row>;
  saveQuote(id: string | null, input: QuoteInput, version?: number): Promise<string>;
  setQuoteStatus(id: string, to: Quote['status'], version: number): Promise<number>;
  logActivity(v: { kind: string; subject: string; related_type: string; related_id: string; due_date?: string | null; done?: boolean; description?: string; idempotency_key?: string }): Promise<string>;
  addNote(type: string, id: string, body: string, key?: string): Promise<string>;
  duplicates(object: 'lead' | 'contact' | 'account', v: Record<string, unknown>): Promise<DuplicateMatch[]>;
  // analytics
  forecast(period: string): Promise<ForecastRow[]>;
  runReport(def: ReportDef): Promise<ReportResult>;
  reports(): Promise<SavedReport[]>;
  saveReport(r: Omit<SavedReport, 'id' | 'owner_id'>): Promise<string>;
  deleteReport(id: string): Promise<void>;
  // import / export
  importValidate(object: 'lead' | 'contact' | 'account', csv: string, mapping?: (string | null)[]): Promise<{ header: string[]; mapping: (string | null)[]; report: ImportReport }>;
  importCommit(object: 'lead' | 'contact' | 'account', csv: string, mapping: (string | null)[]): Promise<{ created: number; skipped: number }>;
  exportCsv(object: ObjectName): Promise<string>;
  // AI (adapter-backed; off unless the company turns it on)
  scoreLead(id: string): Promise<{ score: number; reasons: Reason[]; confidence: number }>;
  suggestions(type: 'lead' | 'opportunity', id: string): Promise<Suggestion[]>;
  // settings and admin (admins only)
  settings(): Promise<Company['settings']>;
  saveSettings(s: Company['settings']): Promise<void>;
  saveCompany(c: { name?: string; trn?: string; default_lang?: 'en' | 'ar' }): Promise<void>;
  roles(): Promise<Role[]>;
  /** page layouts: any signed-in person reads them (to draw forms); administrators save and delete */
  layouts(): Promise<PageLayout[]>;
  saveLayout(object: string, roleId: string | null, fields: PageLayout['fields']): Promise<string>;
  deleteLayout(object: string, roleId: string | null): Promise<void>;
  /** tags and segments (see core/segments): tags go on leads, accounts, contacts and deals; a segment is a hand-picked list or live rules over one object */
  tags(): Promise<Tag[]>;
  saveTag(id: string | null, name: string, color: string): Promise<string>;
  deleteTag(id: string): Promise<void>;
  /** tag ids per record id, for the records of one object the person can read */
  recordTags(object: TagObject): Promise<Record<string, string[]>>;
  applyTag(tagId: string, object: TagObject, ids: string[], add: boolean): Promise<number>;
  segments(): Promise<Segment[]>;
  saveSegment(id: string | null, input: { name: string; object: SegmentObject; kind: 'static' | 'dynamic'; rules: SegmentRule[] }): Promise<string>;
  setSegmentMembers(id: string, ids: string[]): Promise<void>;
  deleteSegment(id: string): Promise<void>;
  segmentMembers(id: string): Promise<Row[]>;
  /** live count and a sample of up to 20, while the rules are being built */
  previewSegment(object: SegmentObject, rules: SegmentRule[]): Promise<{ count: number; sample: Row[] }>;
  /** duplicate review: likely pairs among contacts or accounts (best first); merge keeps one record, copies chosen fields, moves everything related, and can be undone for 7 days */
  duplicatePairs(object: MergeObject): Promise<DupPair<Row>[]>;
  dismissDuplicate(object: MergeObject, aId: string, bId: string): Promise<void>;
  mergeRecords(object: MergeObject, masterId: string, loserId: string, take: string[]): Promise<string>;
  merges(): Promise<MergeEntry[]>;
  undoMerge(id: string): Promise<void>;
  /** the surviving record when this id was merged away, else null */
  mergeRedirect(object: MergeObject, id: string): Promise<string | null>;
  /** approval rules (administrators) and requests: a quote that trips a rule must be approved before it can be sent */
  approvalRules(): Promise<ApprovalRule[]>;
  saveApprovalRule(id: string | null, input: Omit<ApprovalRule, 'id'>): Promise<string>;
  deleteApprovalRule(id: string): Promise<void>;
  approvals(): Promise<ApprovalRequest[]>;
  requestApproval(quoteId: string, reason: string): Promise<string>;
  decideApproval(id: string, approve: boolean, note: string): Promise<void>;
  recallApproval(id: string): Promise<void>;
  quoteApproval(quoteId: string): Promise<QuoteApprovalState | null>;
  /** teams (administrators): members share each other's CRM records */
  teams(): Promise<Team[]>;
  saveTeam(id: string | null, name: string, sharing: boolean): Promise<string>;
  setTeamMembers(id: string, userIds: string[]): Promise<void>;
  deleteTeam(id: string): Promise<void>;
  saveRole(id: string | null, name: string, parentId: string | null): Promise<string>;
  deleteRole(id: string): Promise<void>;
  saveStage(id: string | null, patch: Partial<Omit<StageDef, 'id' | 'position'>>): Promise<string>;
  deleteStage(id: string): Promise<void>;
  /** move a pipeline stage up (-1) or down (1) */
  reorderStage(id: string, dir: -1 | 1): Promise<void>;
  /** who new leads go to: the first active rule that matches wins, owners take turns inside a rule; nobody matching falls to the person who creates the lead */
  assignmentRules(): Promise<AssignmentRule[]>;
  saveAssignmentRule(id: string | null, patch: Partial<Pick<AssignmentRule, 'field' | 'equals' | 'owner_ids' | 'active'>>): Promise<string>;
  deleteAssignmentRule(id: string): Promise<void>;
  moveAssignmentRule(id: string, dir: -1 | 1): Promise<void>;
  permissionSets(): Promise<PermissionSet[]>;
  adminUsers(): Promise<UserRow[]>;
  saveSetGrants(setId: string, grants: Record<string, Grants>, fields: PermissionSet['fields']): Promise<void>;
  assignSets(userId: string, setIds: string[]): Promise<void>;
  setUserRole(userId: string, roleId: string | null): Promise<void>;
  setUserActive(userId: string, active: boolean): Promise<void>;
  saveCustomField(def: Omit<CustomFieldDef, 'id'> & { id?: string }): Promise<void>;
  deleteCustomField(id: string): Promise<void>;
  audit(filter?: { object?: string; recordId?: string; actorId?: string }): Promise<AuditEntry[]>;
  // privacy
  consents(type: 'lead' | 'contact', id: string): Promise<Consent[]>;
  setConsent(type: 'lead' | 'contact', id: string, purpose: Consent['purpose'], granted: boolean, proof: string): Promise<void>;
  requestDeletion(type: 'lead' | 'contact', id: string): Promise<void>;
  exportSubject(type: 'lead' | 'contact', id: string): Promise<unknown>;
  deletionRequests(): Promise<{ id: string; subject_type: string; subject_id: string; status: string; requested_at: string }[]>;
}
export interface Team { id: string; name: string; sharing: boolean; memberIds: string[] }
export interface PageLayout { id?: string; object: string; role_id: string | null; fields: { key: string; hidden?: boolean; required?: boolean; heading_en?: string; heading_ar?: string }[]; version?: number }
export type TagObject = 'lead' | 'account' | 'contact' | 'opportunity';
export type SegmentObject = 'lead' | 'account' | 'contact';
export interface Tag { id: string; name: string; color: string; uses: number }
export interface Segment { id: string; name: string; object: SegmentObject; kind: 'static' | 'dynamic'; rules: SegmentRule[]; version: number; static_count: number }
export type MergeObject = 'contact' | 'account';
export interface MergeEntry { id: string; object: MergeObject; master_id: string; loser_id: string; loser_title: string | null; taken: string[]; dropped: number; merged_at: string; undone_at: string | null; can_undo: boolean }
export type ApprovalRule = ApprovalRuleDef;
export interface ApprovalRequest { id: string; rule_id: string | null; rule_name: string | null; record_id: string; record_label: string; amount_fils: number; discount_bp: number; reason: string; status: 'pending' | 'approved' | 'rejected' | 'recalled'; decision_note: string; requested_by: string; decided_by: string | null; decided_at: string | null; created_at: string; can_decide: boolean }
export interface QuoteApprovalState { needed: boolean; rule_name: string | null; request_id: string | null; status: ApprovalRequest['status'] | null; note: string; approved: boolean; pending: boolean }
