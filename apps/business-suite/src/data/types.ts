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
import type { BkShift } from '@/core/booking';
import type { Scene } from '@/core/studio';
import type { AutomationApi, CollabApi, InboxApi, OutreachApi, PlatformApi } from './growthTypes';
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

export const MODULES = ['crm', 'hr', 'shop', 'desk', 'buy', 'make', 'projects', 'marketing', 'books'] as const;
export type ModuleKey = (typeof MODULES)[number];
/** where a module is switched on: the browser app and the mobile app */
export interface ModuleFlags { web: boolean; mobile: boolean; /** the installed desktop app */ desktop: boolean }
export interface UserRow { id: string; name: string; email: string; role_id: string | null; is_admin: boolean; active: boolean; set_ids: string[]; /** may manage other people's permission sets, roles and module access (but not administrators, other managers or themselves) */ can_manage_access?: boolean; /** explicit per-person module switches; a module not listed follows the company */ modules?: Partial<Record<ModuleKey, ModuleFlags>> }
export interface SessionInfo {
  user: UserRow; roleName: string; isAdmin: boolean; canManageAccess: boolean; company: Company;
  /** what this person may open, per place: the company switch AND their own switch */
  modules: Record<ModuleKey, ModuleFlags>;
  can: Record<ObjectName, Partial<Record<Action, boolean>>>;
}
export interface QuoteInput { opportunity_id?: string; contact_id?: string | null; expires_on?: string; discount_bp: number; shipping_fils: number; notes?: string; language?: 'en' | 'ar' | 'both'; lines: { product_id?: string | null; description: string; qty: number; unit_price: number; discount_bp: number }[] }
export interface Timeline { activities: Row[]; notes: Note[]; emails: EmailLog[]; history: StageHistory[] }
export interface ReportSubscription { id: string; report_id: string; frequency: 'weekly' | 'monthly'; last_sent_on: string | null }
export interface SavedReport { id: string; name: string; definition: ReportDef; shared: boolean; on_dashboard: boolean; owner_id: string }
export interface PersonLike { id?: string; first_name: string; last_name: string; email: string; phone: string; mobile: string; company_name?: string }

/** The one interface every screen uses. Two implementations: in-browser fake (demo and tests) and the Node server over PostgreSQL (calls the SQL functions). */
import type { AutomationRule, AutomationRun, OutboxRow } from '@/core/automation';
export type { AutomationRule, AutomationRun, OutboxRow };
export type AttachParent = 'lead' | 'account' | 'contact' | 'opportunity' | 'quote' | 'hr_document' | 'shop_product' | 'hr_expense' | 'ticket';
export interface AttachmentRow { id: string; name: string; mime: string; size_bytes: number; uploaded_by: string | null; created_at: string }
export const ATTACH_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/csv', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
export interface FilesApi {
  list(type: AttachParent, id: string): Promise<AttachmentRow[]>;
  add(type: AttachParent, id: string, file: { name: string; type: string; data: ArrayBuffer }): Promise<string>;
  download(id: string): Promise<{ name: string; blob: Blob }>;
  remove(id: string): Promise<void>;
}
export interface DataApi {
  readonly mode: 'fake' | 'server';
  // session
  demoUsers(): { id: string; name: string; roleName: string; isAdmin: boolean }[];
  signIn(userId: string): Promise<SessionInfo>;
  signOut(): Promise<void>;
  session(): SessionInfo | null;
  subscribe(cb: () => void): () => void;
  /** real sign-in (only the server implementation has it): a code sent by email */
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
  /** loyalty: points, tiers, packages, memberships, wallet */
  loyalty: LoyaltyApi;
  /** shared inbox, message templates and chatbot on a stand-in channel */
  inbox: InboxApi;
  /** follow-up cadences, public forms that make leads, customer review requests */
  outreach: OutreachApi;
  /** call log, meetings with action items, team chat */
  collab: CollabApi;
  /** API keys, webhooks, smart alerts, territories */
  automation: AutomationApi;
  platform: PlatformApi;
  /** design studio: brand kits, designs (posters, social posts...), templates, versions */
  studio: StudioApi;
  /** appointments: services, staff, slots, bookings, waitlist and the public booking page */
  booking: BookingApi;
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
  /** company-wide module switches (administrator changes them) */
  companyModules(): Promise<Record<ModuleKey, ModuleFlags>>;
  setCompanyModule(module: ModuleKey, flags: ModuleFlags): Promise<void>;
  /** per-person switches; null puts the person back to following the company */
  setUserModule(userId: string, module: ModuleKey, flags: ModuleFlags | null): Promise<void>;
  /** administrator only: lets a person manage access for others */
  setManager(userId: string, on: boolean): Promise<void>;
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

export interface BkSetting { slug: string | null; enabled: boolean; title_en: string; title_ar: string; grid_min: number; cutoff_hours: number; grace_min: number }
export interface BkResource { id: string; name: string; capacity: number; active: boolean }
export interface BkService { id: string; name_en: string; name_ar: string; description_en: string; duration_min: number; buffer_before_min: number; buffer_after_min: number; price_fils: number; deposit_kind: 'none' | 'fixed' | 'percent'; deposit_value: number; min_notice_min: number; max_advance_days: number; max_per_day: number | null; resource_id: string | null; is_public: boolean; active: boolean; color: string; upcoming: number }
export interface BkStaff { id: string; name: string; user_id: string | null; active: boolean; service_ids: string[]; shifts: BkShift[] }
export interface BkTimeOff { id: string; staff_id: string; from_date: string; to_date: string; reason: string }
export interface BkClosure { id: string; day: string; reason: string }
export type BookingStatus = 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'no_show';
export interface Booking { id: string; number: string; service_id: string; staff_id: string; resource_id: string | null; customer_name: string; customer_phone: string; customer_email: string; starts_at: string; ends_at: string; status: BookingStatus; channel: 'staff' | 'web' | 'waitlist'; price_fils: number; deposit_fils: number; deposit_status: 'none' | 'due' | 'paid'; notes: string; manage_token: string; cancel_reason: string }
export interface BkWait { id: string; service_id: string; customer_name: string; customer_phone: string; customer_email: string; from_date: string; to_date: string; status: 'waiting' | 'booked' | 'expired' | 'removed' }
export interface BkOffer { id: string; waitlist_id: string; service_id: string; staff_id: string; starts_at: string; token: string; expires_at: string; status: 'offered' | 'accepted' | 'gone' | 'expired' }
export interface BkPublicCatalog { title_en: string; title_ar: string; company: string; services: { id: string; name_en: string; name_ar: string; description_en: string; duration_min: number; price_fils: number; deposit_kind: string; deposit_value: number }[] }
export interface BkPublicBooking { number: string; service: string; service_ar: string; starts_at: string; ends_at: string; status: BookingStatus; customer_name: string; price_fils: number; deposit_fils: number; deposit_status: string; company: string; can_change: boolean; token?: string }
export interface BkOfferView { service: string; starts_at: string; status: BkOffer['status']; expires_at: string; company: string }
export interface BkBookInput { service_id: string; staff_id?: string | null; starts_at: string; customer_name: string; customer_phone?: string; customer_email?: string; notes?: string; idempotency_key?: string }
export interface BookingApi {
  me(): Promise<{ read: boolean; create: boolean; edit: boolean; admin: boolean }>;
  setting(): Promise<BkSetting>; saveSetting(s: BkSetting): Promise<void>;
  resources(): Promise<BkResource[]>; saveResource(id: string | null, r: Omit<BkResource, 'id'>): Promise<string>;
  services(): Promise<BkService[]>; saveService(id: string | null, s: Omit<BkService, 'id' | 'upcoming'>): Promise<string>; deleteService(id: string): Promise<void>;
  staff(): Promise<BkStaff[]>; saveStaff(id: string | null, s: { name: string; user_id: string | null; active: boolean }, serviceIds: string[], shifts: BkShift[]): Promise<string>;
  timeOff(): Promise<BkTimeOff[]>; addTimeOff(staffId: string, from: string, to: string, reason: string): Promise<string>; deleteTimeOff(id: string): Promise<void>;
  closures(): Promise<BkClosure[]>; setClosure(day: string, reason: string, closed: boolean): Promise<void>;
  slots(serviceId: string, from: string, to: string, staffId?: string | null): Promise<{ at: string; staff_id: string }[]>;
  list(): Promise<Booking[]>; create(i: BkBookInput): Promise<string>; cancel(id: string, reason: string): Promise<void>; reschedule(id: string, start: string, staffId?: string | null): Promise<void>;
  checkIn(id: string): Promise<void>; complete(id: string): Promise<void>; noShow(id: string): Promise<void>; depositPaid(id: string): Promise<void>;
  waitlist(): Promise<BkWait[]>; offers(): Promise<BkOffer[]>; removeWaiting(id: string): Promise<void>; runReminders(): Promise<number>;
  /** public booking page: no sign-in */
  catalog(slug: string): Promise<BkPublicCatalog>; publicSlots(slug: string, serviceId: string, from: string, to: string): Promise<string[]>; publicCreate(slug: string, i: BkBookInput): Promise<BkPublicBooking>;
  publicView(token: string): Promise<BkPublicBooking>; manageSlots(token: string, from: string, to: string): Promise<string[]>; publicCancel(token: string): Promise<void>; publicReschedule(token: string, start: string): Promise<void>;
  joinWaitlist(slug: string, i: { service_id: string; customer_name: string; customer_phone?: string; customer_email?: string; from_date: string; to_date: string }): Promise<string>;
  offerView(token: string): Promise<BkOfferView>; offerAccept(token: string): Promise<BkPublicBooking>;
}
export type { BkShift };

export interface BrandKit { id: string; name: string; colors: { name: string; hex: string }[]; fonts: string[]; tone: string; disclaimer: string; brand_only: boolean }
export type DesignStatus = 'draft' | 'in_review' | 'approved' | 'changes_requested';
export interface DesignRow { status: DesignStatus; review_note: string; reviewed_at: string | null; id: string; name: string; w: number; h: number; kit_id: string | null; template_id: string | null; is_template: boolean; owner_id: string | null; version: number; created_at: string; updated_at: string }
export interface Design extends DesignRow { scene: Scene }
export interface DesignVersion { id: string; n: number; name: string; created_at: string; scene: Scene; w: number; h: number }
export interface DesignInput { name: string; w: number; h: number; kit_id: string | null; scene: Scene }
export interface StudioApi {
  me(): Promise<{ read: boolean; create: boolean; admin: boolean; userId: string }>;
  kits(): Promise<BrandKit[]>; saveKit(id: string | null, k: Omit<BrandKit, 'id'>): Promise<string>; deleteKit(id: string): Promise<void>;
  designs(): Promise<DesignRow[]>; design(id: string): Promise<Design>; save(id: string | null, input: DesignInput, version: number | null): Promise<{ id: string; version: number }>;
  snapshot(id: string, name: string): Promise<void>; versions(id: string): Promise<DesignVersion[]>; duplicate(id: string): Promise<string>; remove(id: string): Promise<void>;
  /** send for approval; an administrator other than the designer approves or asks for changes (a note is needed). Editing an approved design makes it a draft again. */
  submit(id: string): Promise<void>; decide(id: string, approve: boolean, note: string): Promise<void>;
  setTemplate(id: string, on: boolean): Promise<void>; fromTemplate(templateId: string, name: string): Promise<string>;
}

export interface LoSetting { enabled: boolean; points_per_aed: number; points_per_visit: number; fils_per_100_points: number; expiry_months: number }
export interface LoTier { id: string; name: string; min_points: number; multiplier_bp: number }
export interface LoLedger { id: string; contact_id: string; kind: 'earn' | 'visit' | 'redeem' | 'adjust' | 'expire' | 'reverse'; points: number; ref: string; note: string; reverses: string | null; created_at: string }
export interface LoPackage { id: string; name: string; sessions: number; price_fils: number; valid_days: number; active: boolean }
export interface LoCustomerPackage { id: string; contact_id: string; package_id: string; sessions_left: number; expires_on: string }
export interface LoPlan { id: string; name: string; monthly_fils: number; discount_bp: number; bonus_points: number; active: boolean }
export interface LoMembership { id: string; contact_id: string; plan_id: string; status: 'active' | 'cancelled'; started_on: string; cancelled_on: string | null }
export interface LoWalletTx { id: string; contact_id: string; amount_fils: number; kind: 'topup' | 'refund' | 'spend' | 'adjust'; note: string; created_at: string }
export interface LoSummary { points: number; wallet_fils: number; tier: string | null; multiplier_bp: number }
export interface LoyaltyApi {
  me(): Promise<{ read: boolean; create: boolean; admin: boolean }>;
  setting(): Promise<LoSetting>; saveSetting(s: LoSetting): Promise<void>; tiers(): Promise<LoTier[]>; saveTier(id: string | null, t: Omit<LoTier, 'id'>): Promise<string>; deleteTier(id: string): Promise<void>;
  summary(contactId: string): Promise<LoSummary>; ledger(contactId: string): Promise<LoLedger[]>; earn(contactId: string, amountFils: number | null, visit: boolean, ref: string): Promise<number>; redeem(contactId: string, points: number): Promise<number>;
  adjust(contactId: string, points: number, note: string): Promise<void>; reverse(ledgerId: string, note: string): Promise<void>; expire(): Promise<number>;
  packages(): Promise<LoPackage[]>; savePackage(id: string | null, p: Omit<LoPackage, 'id'>): Promise<string>; sell(contactId: string, packageId: string): Promise<string>; customerPackages(contactId: string): Promise<LoCustomerPackage[]>; usePackage(id: string): Promise<number>;
  plans(): Promise<LoPlan[]>; savePlan(id: string | null, p: Omit<LoPlan, 'id'>): Promise<string>; join(contactId: string, planId: string): Promise<string>; memberships(contactId: string): Promise<LoMembership[]>; cancelMembership(id: string): Promise<void>;
  wallet(contactId: string): Promise<LoWalletTx[]>; walletAdd(contactId: string, amountFils: number, kind: LoWalletTx['kind'], note: string): Promise<number>;
}
