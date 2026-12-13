import type { AuditEntry } from '@/core/audit';
import { autoMap, IMPORT_FIELDS, parseCsv, toCsv, validateImport } from '@/core/csv';
import type { CustomFieldDef } from '@/core/customFields';
import { findAccountDuplicates, findPersonDuplicates, normalizeEmail } from '@/core/leads';
import type { Grants, PermissionSet, Role } from '@/core/permissions';
import type { StageDef } from '@/core/pipeline';
import type { Consent, EmailLog, Note, QuoteLine, StageHistory } from '@/core/records';
import { leadFeatures, opportunitySummary, type LlmAdapter, fakeLlm } from '@/core/scoring';
import type { ForecastRow } from '@/core/forecast';
import type { AutomationRule, AutomationRun, OutboxRow } from '@/core/automation';
import type { ReportResult } from '@/core/reports';
import type { AssignmentRule } from '@/core/records';
import { segmentMembers, type SegmentRule } from '@/core/segments';
import { duplicatePairs, pairKey, type DupPair } from '@/core/dupes';
import type { Scene } from '@/core/studio';
import { ApiError, MODULES, type ModuleFlags, type ModuleKey, type LoCustomerPackage, type LoLedger, type LoMembership, type LoPackage, type LoPlan, type LoSetting, type LoSummary, type LoTier, type LoWalletTx, type BrandKit, type DesignRow, type DesignVersion, type BkClosure, type BkOffer, type BkOfferView, type BkPublicBooking, type BkPublicCatalog, type BkResource, type BkService, type BkSetting, type BkStaff, type BkTimeOff, type BkWait, type Booking, type ApprovalRequest, type ApprovalRule, type QuoteApprovalState, type MergeEntry, type Segment, type Tag, type PageLayout, type AttachmentRow, type DataApi, type ObjectName, type ReportSubscription, type Row, type SavedReport, type UserRow } from '../types';
import { SbCtx, sbError } from './ctx';
import { growthApis } from './growth';

const VIEW: Record<ObjectName, string> = { lead: 'lead_v', account: 'account_v', contact: 'contact_v', opportunity: 'opportunity_v', quote: 'quote_v', product: 'product_v', activity: 'activity_v' };
type R = Record<string, unknown>;

/** The Supabase implementation of the one data interface the screens use. Every rule is enforced by the database; this only calls it and reshapes the answers. */
const pubB = (b: BkPublicBooking): BkPublicBooking => ({ ...b, starts_at: new Date(b.starts_at).toISOString(), ends_at: new Date(b.ends_at).toISOString() });
export function makeSupabaseApi(ctx: SbCtx, getLlm: () => LlmAdapter = () => fakeLlm): DataApi {
  const sb = ctx.sb;
  const list = async (o: ObjectName): Promise<Row[]> => { ctx.need(o, 'read'); return ctx.q<Row[]>(sb.from(VIEW[o]).select('*')); };
  const get = async (o: ObjectName, id: string): Promise<Row> => { ctx.me(); const r = await ctx.q<Row | null>(sb.from(VIEW[o]).select('*').eq('id', id).maybeSingle()); if (!r) throw new ApiError('NOT_FOUND'); return r; };
  /** rules and tag names are evaluated here, over only the rows the person can read (hidden fields are absent, so rules on them never match) */
  const evalSeg = async (o: ObjectName, kind: 'static' | 'dynamic', rules: SegmentRule[], staticIds: string[]): Promise<Row[]> => {
    const tags = await ctx.q<{ id: string; name: string }[]>(sb.from('tag_v').select('id,name')); const names = new Map(tags.map((t) => [t.id, t.name]));
    const rt = await ctx.q<{ tag_id: string; record_id: string }[]>(sb.from('record_tag_v').select('tag_id,record_id').eq('object', o)); const by: Record<string, string[]> = {}; for (const r of rt) (by[r.record_id] ??= []).push(names.get(r.tag_id) ?? '');
    return segmentMembers({ kind, rules }, await list(o), by, staticIds) as Row[];
  };
  const aiOn = () => ctx.me().company.settings.ai_enabled === true;

  const api: DataApi = {
    mode: 'supabase',
    demoUsers: () => [],
    async signIn() { throw new ApiError('NOT_SUPPORTED', 'use the email code sign-in'); },
    async signOut() { await sb.auth.signOut(); ctx.session = null; ctx.employeeId = null; ctx.grants = {}; ctx.fieldGrants = []; ctx.changed(); },
    session: () => ctx.session,
    subscribe: (cb) => ctx.subscribe(cb),
    auth: {
      async requestCode(email) { const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false } }); if (error) throw new ApiError('BAD_CODE', error.message); },
      async verifyCode(email, code) {
        const { data, error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' }); if (error || !data.user) throw new ApiError('BAD_CODE', error?.message);
        const s = await ctx.refresh(); if (!s) { await sb.auth.signOut(); throw new ApiError('NO_PROFILE'); } return s;
      },
      async restore() { const { data } = await sb.auth.getSession(); return data.session ? ctx.refresh() : null; },
    },

    files: sb.files ? {
      async list(type, id) { return ctx.rpc<AttachmentRow[]>('attachment_list', { p_type: type, p_id: id }); },
      async add(type, id, f) { const r = await sb.files!.put({ type, id, name: f.name, mime: f.type }, f.data); if (r.error) throw sbError(r.error); ctx.changed(); return r.data!.id; },
      async download(id) { const r = await sb.files!.get(id); if (r.error || !r.data) throw sbError(r.error ?? { message: 'NOT_FOUND' }); return r.data; },
      async remove(id) { const r = await sb.files!.remove(id); if (r.error) throw sbError(r.error); ctx.changed(); },
    } : undefined,

    async reportSubscriptions() { ctx.me(); return (await ctx.q<R[]>(sb.from('report_subscription_v').select('*'))).map((r) => ({ id: r.id, report_id: r.report_id, frequency: r.frequency, last_sent_on: (r.last_sent_on as string | null) ?? null }) as ReportSubscription); },
    async subscribeReport(reportId, frequency) { return ctx.write(() => ctx.rpc<string>('report_subscribe', { p_report: reportId, p_frequency: frequency })); },
    async unsubscribeReport(id) { await ctx.write(() => ctx.rpc('report_unsubscribe', { p_id: id })); },
    async automationRules() { ctx.me(); return (await ctx.q<R[]>(sb.from('automation_rule_v').select('*').order('created_at'))).map((r) => ({ id: r.id, name: r.name, active: r.active, trigger: r.trigger, conditions: r.conditions, action: r.action, params: r.params, version: r.version }) as AutomationRule); },
    async saveAutomationRule(id, patch) { return ctx.write(() => ctx.rpc<string>('automation_rule_save', { p_id: id, p: patch })); },
    async deleteAutomationRule(id) { await ctx.write(() => ctx.rpc('automation_rule_delete', { p_id: id })); },
    async automationRuns() { ctx.me(); return (await ctx.q<R[]>(sb.from('automation_run_v').select('*').order('at', { ascending: false }).limit(200))).map((r) => ({ id: String(r.id), rule_name: r.rule_name, record_type: r.record_type, record_id: r.record_id, ok: r.ok, detail: r.detail, at: r.at }) as AutomationRun); },
    async outbox() { ctx.me(); return (await ctx.q<R[]>(sb.from('email_event_v').select('*').order('id', { ascending: false }).limit(200))).map((r) => ({ ...r, id: String(r.id) }) as OutboxRow); },

    list, get,
    async users() { ctx.me(); return ctx.q(sb.from('user_profile').select('id,name,role_id').eq('active', true).order('name')); },
    async stages() { ctx.me(); const rows = await ctx.q<R[]>(sb.from('stage_def').select('*').order('position')); return rows.map((s) => ({ id: s.id as string, name: { en: s.name_en as string, ar: s.name_ar as string }, position: s.position as number, probability: s.probability as number, category: s.category as StageDef['category'], is_closed: s.is_closed as boolean, is_won: s.is_won as boolean })); },
    async customFields(object) {
      ctx.me(); const rows = await ctx.q<R[]>(object ? sb.from('custom_field_def').select('*').eq('object', object) : sb.from('custom_field_def').select('*'));
      return rows.filter((d) => !d.sensitive || ctx.canSeeField(d.object as string, `custom.${d.key}`)).map((d) => ({ id: d.id as string, object: d.object as string, key: d.key as string, label: { en: d.label_en as string, ar: d.label_ar as string }, type: d.type as CustomFieldDef['type'], required: d.required as boolean, options: (d.options as string[] | null) ?? undefined, sensitive: d.sensitive as boolean }));
    },
    async timeline(type, id) {
      ctx.me();
      const [activities, notes, emails, history] = await Promise.all([
        ctx.q<Row[]>(sb.from('activity_v').select('*').eq('related_type', type).eq('related_id', id).order('created_at', { ascending: false })),
        ctx.q<Note[]>(sb.from('note_v').select('*').eq('related_type', type).eq('related_id', id).order('created_at', { ascending: false })).catch(() => [] as Note[]),
        ctx.q<EmailLog[]>(sb.from('email_log_v').select('*').eq('related_type', type).eq('related_id', id).order('at', { ascending: false })).catch(() => [] as EmailLog[]),
        type === 'opportunity' ? ctx.q<R[]>(sb.from('opportunity_stage_history_v').select('*').eq('opportunity_id', id).order('at')).catch(() => [] as R[]) : Promise.resolve([] as R[]),
      ]);
      return { activities, notes, emails, history: history.map((h) => ({ ...h, by: (h.by_user as string | null) ?? null })) as unknown as StageHistory[] };
    },
    async quoteLines(quoteId) { ctx.me(); return ctx.q<QuoteLine[]>(sb.from('quote_line_v').select('*').eq('quote_id', quoteId)); },

    async create(o, values) { return ctx.write(() => ctx.rpc<string>('record_create', { p_object: o, p_values: values })); },
    async update(o, id, patch, version) { return ctx.write(() => ctx.rpc<number>('record_update', { p_object: o, p_id: id, p_patch: patch, p_version: version })); },
    async remove(o, id) { await ctx.write(() => ctx.rpc('record_delete', { p_object: o, p_id: id })); },
    async searchServer(q) { ctx.me(); return ctx.rpc('search_all', { p_q: q, p_limit: 8 }); },
    async convertLead(id, o) {
      return ctx.write(() => ctx.rpc<{ account_id: string; contact_id: string; opportunity_id: string | null }>('lead_convert', { p_lead: id, p_opts: { create_opportunity: o.createOpportunity, opportunity_name: o.opportunityName ?? '', owner_id: o.ownerId, account_id: o.accountId ?? null, contact_id: o.contactId ?? null } }));
    },
    async moveStage(oppId, stageId, version, lostReason) { await ctx.write(() => ctx.rpc('move_stage', { p_opp: oppId, p_stage: stageId, p_version: version, p_lost_reason: lostReason ?? null })); return get('opportunity', oppId); },
    async saveQuote(id, input, version) {
      const { lines, ...header } = input;
      return ctx.write(() => ctx.rpc<string>('quote_save', { p_id: id, p_header: header, p_lines: lines.map((l) => ({ product_id: l.product_id ?? null, description: l.description, qty: l.qty, unit_price: l.unit_price, discount_bp: l.discount_bp })), p_version: version ?? 0 }));
    },
    async setQuoteStatus(id, to, version) { return ctx.write(() => ctx.rpc<number>('quote_set_status', { p_id: id, p_to: to, p_version: version })); },
    async logActivity(v) { return ctx.write(() => ctx.rpc<string>('activity_log', { p_values: v })); },
    async addNote(type, id, body, key) { return ctx.write(() => ctx.rpc<string>('note_add', { p_related_type: type, p_related_id: id, p_body: body, p_key: key ?? null })); },
    async duplicates(o, v) {
      ctx.me();
      if (o === 'account') return findAccountDuplicates({ name: String(v.name ?? ''), website: String(v.website ?? '') }, (await list('account')) as never);
      const cand = { id: (v.id as string | undefined) ?? '', first_name: String(v.first_name ?? ''), last_name: String(v.last_name ?? ''), email: String(v.email ?? ''), phone: String(v.phone ?? ''), mobile: String(v.mobile ?? ''), company_name: String(v.company_name ?? '') };
      const [leads, contacts] = await Promise.all([list('lead').catch(() => [] as Row[]), list('contact').catch(() => [] as Row[])]);
      const pool = [...leads.filter((l) => l.status !== 'converted'), ...contacts];
      return findPersonDuplicates(cand, pool.map((x) => ({ id: x.id, first_name: String(x.first_name ?? ''), last_name: String(x.last_name ?? ''), email: String(x.email ?? ''), phone: String(x.phone ?? ''), mobile: String(x.mobile ?? ''), company_name: String(x.company_name ?? '') })));
    },

    async forecast(period) {
      const rows = await ctx.rpc<R[]>('forecast', { p_period: period }); const users = await ctx.q<{ id: string; role_id: string | null }[]>(sb.from('user_profile').select('id,role_id'));
      return rows.map((r) => { const team = { closed: Number(r.team_closed), commit: Number(r.team_commit), best_case: Number(r.team_best_case), pipeline: Number(r.team_pipeline), count: 0 };
        return { user_id: r.user_id as string, role_id: users.find((u) => u.id === r.user_id)?.role_id ?? null, own: { closed: Number(r.own_closed), commit: Number(r.own_commit), best_case: Number(r.own_best_case), pipeline: Number(r.own_pipeline), count: 0 }, team, quota: Number(r.quota), team_quota: Number(r.team_quota),
          attainment_bp: r.attainment_bp === null ? null : Number(r.attainment_bp), projected: team.closed + team.commit, best: team.closed + team.commit + team.best_case } satisfies ForecastRow; });
    },
    async runReport(def) {
      const res = await ctx.rpc<{ rows?: R[]; groups?: { key: string; count: number; value: number }[] }>('run_report', { p_def: def }); const rows = res.rows ?? [];
      return { columns: def.columns, rows, groups: (res.groups ?? []).map((g) => ({ key: String(g.key), count: Number(g.count), value: Number(g.value) })), total: res.groups ? res.groups.reduce((s, g) => s + Number(g.count), 0) : rows.length, truncated: false } satisfies ReportResult;
    },
    async reports() {
      ctx.me(); const rows = await ctx.q<R[]>(sb.from('report').select('*').order('name'));
      return rows.map((r) => { const { on_dashboard, ...definition } = r.definition as R; return { id: r.id as string, name: r.name as string, definition: definition as never, shared: r.shared as boolean, on_dashboard: on_dashboard === true, owner_id: r.owner_id as string } satisfies SavedReport; });
    },
    async saveReport(r) { const s = ctx.me(); const row = await ctx.write(() => ctx.q<R[]>(sb.from('report').insert({ company_id: s.company.id, owner_id: s.user.id, name: r.name, definition: { ...r.definition, on_dashboard: r.on_dashboard }, shared: r.shared }))); return row[0]!.id as string; },
    async deleteReport(id) { await ctx.write(() => ctx.q(sb.from('report').delete().eq('id', id))); },

    async importValidate(o, csv, mapping) {
      ctx.me(); const rows = parseCsv(csv); if (rows.length < 2) throw new ApiError('EMPTY_FILE');
      const header = rows[0]!; const map = mapping ?? autoMap(header, IMPORT_FIELDS[o]!);
      const [leads, contacts] = await Promise.all([list('lead').catch(() => [] as Row[]), list('contact').catch(() => [] as Row[])]);
      const existing = new Set([...leads, ...contacts].map((x) => String(x.email ?? '')).filter(Boolean).map(normalizeEmail));
      return { header, mapping: map, report: validateImport(o, header, rows.slice(1), map, existing) };
    },
    async importCommit(o, csv, mapping) {
      ctx.need(o, 'create'); const { report } = await api.importValidate(o, csv, mapping);
      const res = await ctx.write(() => ctx.rpc<{ created: number; skipped: number }>('import_rows', { p_object: o, p_rows: report.valid.map((v) => v.values) }));
      return { created: res.created, skipped: report.total - res.created };
    },
    async exportCsv(o) {
      const rows = await list(o); const keys = rows.length ? Object.keys(rows[0]!).filter((k) => k !== 'custom' && k !== 'company_id') : []; const customKeys = [...new Set(rows.flatMap((r) => Object.keys(r.custom ?? {})))];
      await ctx.rpc('export_log', { p_object: o, p_count: rows.length });
      return toCsv([[...keys, ...customKeys.map((k) => `custom.${k}`)], ...rows.map((r) => [...keys.map((k) => r[k]), ...customKeys.map((k) => r.custom?.[k])])]);
    },

    async scoreLead(id) {
      if (!aiOn()) throw new ApiError('AI_DISABLED'); const lead = await get('lead', id); const acts = await ctx.q<{ created_at: string; done_at: string | null }[]>(sb.from('activity_v').select('created_at,done_at').eq('related_type', 'lead').eq('related_id', id));
      const llm = getLlm(); const r = await llm.scoreLead(leadFeatures(lead as never, acts, new Date()));
      await ctx.write(() => ctx.rpc('lead_score_save', { p_lead: id, p_score: r.score, p_reasons: r.reasons, p_confidence: r.confidence, p_provider: llm.id })); return r;
    },
    async suggestions(type, id) {
      if (!aiOn()) throw new ApiError('AI_DISABLED'); const llm = getLlm();
      if (type === 'lead') {
        const lead = await get('lead', id); const acts = await ctx.q<{ created_at: string; done_at: string | null }[]>(sb.from('activity_v').select('created_at,done_at').eq('related_type', 'lead').eq('related_id', id)); const f = leadFeatures(lead as never, acts, new Date());
        await ctx.rpc('ai_log', { p_kind: 'next_action', p_type: 'lead', p_id: id, p_provider: llm.id });
        return llm.nextActions({ type: 'lead', status_or_stage: String(lead.status), is_closed: lead.status === 'converted', days_in_stage: f.age_days, days_since_last_activity: f.days_since_last_activity, close_date_passed: false, has_contact: true, open_quote_age_days: null, has_quote: false, amount_band: null } as never);
      }
      const opp = await get('opportunity', id); const acts = await ctx.q<{ created_at: string; done_at: string | null }[]>(sb.from('activity_v').select('created_at,done_at').eq('related_type', 'opportunity').eq('related_id', id));
      const quotes = await ctx.q<never[]>(sb.from('quote_v').select('*').eq('opportunity_id', id)).catch(() => [] as never[]);
      await ctx.rpc('ai_log', { p_kind: 'next_action', p_type: 'opportunity', p_id: id, p_provider: llm.id });
      return llm.nextActions(opportunitySummary(opp as never, acts as never, !!opp.primary_contact_id, quotes, new Date()));
    },

    async settings() { ctx.me(); await ctx.refresh(); return ctx.session!.company.settings; },
    async saveSettings(s) { const m = ctx.me(); if (!ctx.isAdmin) throw new ApiError('FORBIDDEN'); await ctx.write(() => ctx.q(sb.from('company').update({ settings: s }).eq('id', m.company.id))); await ctx.refresh(); },
    async saveCompany(c) { await ctx.write(() => ctx.rpc('company_profile_save', { p: c })); await ctx.refresh(); },
    async saveRole(id, name, parentId) { return ctx.write(() => ctx.rpc<string>('role_save', { p_id: id, p_name: name, p_parent: parentId })); },
    async deleteRole(id) { await ctx.write(() => ctx.rpc('role_delete', { p_id: id })); },
    async saveStage(id, patch) { const { name, ...rest } = patch; return ctx.write(() => ctx.rpc<string>('stage_save', { p_id: id, p: { ...rest, ...(name ? { name_en: name.en, name_ar: name.ar } : {}) } })); },
    async deleteStage(id) { await ctx.write(() => ctx.rpc('stage_delete', { p_id: id })); },
    async assignmentRules() { ctx.need('lead', 'read'); if (!ctx.isAdmin) throw new ApiError('FORBIDDEN'); return ctx.q<AssignmentRule[]>(sb.from('assignment_rule').select('*').order('position')); },
    async saveAssignmentRule(id, patch) { return ctx.write(() => ctx.rpc<string>('assignment_rule_save', { p_id: id, p: patch })); },
    async deleteAssignmentRule(id) { await ctx.write(() => ctx.rpc('assignment_rule_delete', { p_id: id })); },
    async moveAssignmentRule(id, dir) { await ctx.write(() => ctx.rpc('assignment_rule_move', { p_id: id, p_dir: dir })); },
    async reorderStage(id, dir) { await ctx.write(() => ctx.rpc('stage_move', { p_id: id, p_dir: dir })); },
    async layouts() { ctx.me(); return ctx.q<PageLayout[]>(sb.from('page_layout_v').select('*')); },
    async saveLayout(object, roleId, fields) { return ctx.write(() => ctx.rpc<string>('page_layout_save', { p_object: object, p_role: roleId, p_fields: fields })); },
    async deleteLayout(object, roleId) { await ctx.write(() => ctx.rpc('page_layout_delete', { p_object: object, p_role: roleId })); },
    async tags() { ctx.me(); return ctx.q<Tag[]>(sb.from('tag_v').select('id,name,color,uses').order('name')); },
    async saveTag(id, name, color) { return ctx.write(() => ctx.rpc<string>('tag_save', { p_id: id, p_name: name, p_color: color })); },
    async deleteTag(id) { await ctx.write(() => ctx.rpc('tag_delete', { p_id: id })); },
    async recordTags(o) { ctx.me(); const rows = await ctx.q<{ tag_id: string; record_id: string }[]>(sb.from('record_tag_v').select('tag_id,record_id').eq('object', o)); const out: Record<string, string[]> = {}; for (const r of rows) (out[r.record_id] ??= []).push(r.tag_id); return out; },
    async applyTag(tagId, o, ids, add) { return ctx.write(() => ctx.rpc<number>('tag_apply', { p_tag: tagId, p_object: o, p_ids: ids, p_add: add })); },
    async segments() { ctx.me(); return ctx.q<Segment[]>(sb.from('segment_v').select('id,name,object,kind,rules,version,static_count').order('name')); },
    async saveSegment(id, input) { return ctx.write(() => ctx.rpc<string>('segment_save', { p_id: id, p_name: input.name, p_object: input.object, p_kind: input.kind, p_rules: input.rules })); },
    async setSegmentMembers(id, ids) { await ctx.write(() => ctx.rpc('segment_set_members', { p_segment: id, p_ids: ids })); },
    async deleteSegment(id) { await ctx.write(() => ctx.rpc('segment_delete', { p_id: id })); },
    async segmentMembers(id) { const s = (await api.segments()).find((x) => x.id === id); if (!s) throw new ApiError('NOT_FOUND'); const staticIds = s.kind === 'static' ? (await ctx.q<{ record_id: string }[]>(sb.from('segment_member_v').select('record_id').eq('segment_id', id))).map((m) => m.record_id) : []; return evalSeg(s.object, s.kind, s.rules, staticIds); },
    async previewSegment(o, rules) { ctx.need(o, 'read'); if (rules.length > 50) throw new ApiError('INVALID_INPUT', 'rules'); const all = await evalSeg(o, 'dynamic', rules, []); return { count: all.length, sample: all.slice(0, 20) }; },
    async duplicatePairs(o) { ctx.need(o, 'read'); const rows = await list(o); const d = await ctx.q<{ a_id: string; b_id: string }[]>(sb.from('duplicate_dismissed_v').select('a_id,b_id').eq('object', o)); return duplicatePairs(o, rows, new Set(d.map((x) => pairKey(x.a_id, x.b_id)))) as DupPair<Row>[]; },
    async dismissDuplicate(o, a, b) { await ctx.write(() => ctx.rpc('duplicate_dismiss', { p_object: o, p_a: a, p_b: b })); },
    async mergeRecords(o, masterId, loserId, take) { return ctx.write(() => ctx.rpc<string>('record_merge', { p_object: o, p_master: masterId, p_loser: loserId, p_take: take })); },
    async merges() { ctx.me(); return ctx.q<MergeEntry[]>(sb.from('merge_log_v').select('id,object,master_id,loser_id,loser_title,taken,dropped,merged_at,undone_at,can_undo').order('merged_at', { ascending: false })); },
    async undoMerge(id) { await ctx.write(() => ctx.rpc('merge_undo', { p_id: id })); },
    async mergeRedirect(o, id) { ctx.me(); return ctx.rpc<string | null>('merge_redirect', { p_object: o, p_id: id }); },
    ...growthApis(ctx),
    loyalty: {
      async me() { const s = ctx.me(); return { read: ctx.can('loyalty', 'read'), create: ctx.can('loyalty', 'create'), admin: !!s.isAdmin }; },
      async setting() { ctx.me(); const r = await ctx.q<LoSetting[]>(sb.from('loyalty_setting_v').select('enabled,points_per_aed,points_per_visit,fils_per_100_points,expiry_months')); const x = r[0] ?? { enabled: false, points_per_aed: 1, points_per_visit: 0, fils_per_100_points: 500, expiry_months: 12 }; return { ...x, points_per_aed: Number(x.points_per_aed) }; },
      async saveSetting(s) { await ctx.write(() => ctx.rpc('loyalty_setting_save', { p: s })); },
      async tiers() { ctx.me(); return ctx.q<LoTier[]>(sb.from('loyalty_tier_v').select('id,name,min_points,multiplier_bp').order('min_points')); },
      async saveTier(id, t) { return ctx.write(() => ctx.rpc<string>('loyalty_tier_save', { p_id: id, p: t })); },
      async deleteTier(id) { await ctx.write(() => ctx.rpc('loyalty_tier_delete', { p_id: id })); },
      async summary(c) { return ctx.rpc<LoSummary>('loyalty_summary', { p_contact: c }); },
      async ledger(c) { ctx.me(); return ctx.q<LoLedger[]>(sb.from('loyalty_ledger_v').select('id,contact_id,kind,points,ref,note,reverses,created_at').eq('contact_id', c).order('created_at', { ascending: false }).limit(200)); },
      async earn(c, amount, visit, ref) { return ctx.write(() => ctx.rpc<number>('loyalty_earn', { p_contact: c, p_amount_fils: amount, p_visit: visit, p_ref: ref })); },
      async redeem(c, points) { return ctx.write(() => ctx.rpc<number>('loyalty_redeem', { p_contact: c, p_points: points })); },
      async adjust(c, points, note) { await ctx.write(() => ctx.rpc('loyalty_adjust', { p_contact: c, p_points: points, p_note: note })); },
      async reverse(id, note) { await ctx.write(() => ctx.rpc('loyalty_reverse', { p_id: id, p_note: note })); },
      async expire() { return ctx.write(() => ctx.rpc<number>('loyalty_expire', {})); },
      async packages() { ctx.me(); return ctx.q<LoPackage[]>(sb.from('loyalty_package_v').select('id,name,sessions,price_fils,valid_days,active').order('name')); },
      async savePackage(id, p) { return ctx.write(() => ctx.rpc<string>('loyalty_package_save', { p_id: id, p })); },
      async sell(c, pid) { return ctx.write(() => ctx.rpc<string>('package_sell', { p_contact: c, p_package: pid })); },
      async customerPackages(c) { ctx.me(); return ctx.q<LoCustomerPackage[]>(sb.from('customer_package_v').select('id,contact_id,package_id,sessions_left,expires_on').eq('contact_id', c)); },
      async usePackage(id) { return ctx.write(() => ctx.rpc<number>('package_use', { p_id: id })); },
      async plans() { ctx.me(); return ctx.q<LoPlan[]>(sb.from('membership_plan_v').select('id,name,monthly_fils,discount_bp,bonus_points,active').order('name')); },
      async savePlan(id, p) { return ctx.write(() => ctx.rpc<string>('membership_plan_save', { p_id: id, p })); },
      async join(c, pid) { return ctx.write(() => ctx.rpc<string>('membership_join', { p_contact: c, p_plan: pid })); },
      async memberships(c) { ctx.me(); return ctx.q<LoMembership[]>(sb.from('customer_membership_v').select('id,contact_id,plan_id,status,started_on,cancelled_on').eq('contact_id', c)); },
      async cancelMembership(id) { await ctx.write(() => ctx.rpc('membership_cancel', { p_id: id })); },
      async wallet(c) { ctx.me(); return ctx.q<LoWalletTx[]>(sb.from('wallet_tx_v').select('id,contact_id,amount_fils,kind,note,created_at').eq('contact_id', c).order('created_at', { ascending: false }).limit(100)); },
      async walletAdd(c, amount, kind, note) { return ctx.write(() => ctx.rpc<number>('wallet_add', { p_contact: c, p_amount: amount, p_kind: kind, p_note: note })); },
    },
    studio: {
      async me() { const s = ctx.me(); return { read: ctx.can('studio', 'read'), create: ctx.can('studio', 'create'), admin: !!s.isAdmin, userId: s.user.id }; },
      async kits() { ctx.me(); return ctx.q<BrandKit[]>(sb.from('brand_kit_v').select('id,name,colors,fonts,tone,disclaimer,brand_only').order('name')); },
      async saveKit(id, k) { return ctx.write(() => ctx.rpc<string>('brand_kit_save', { p_id: id, p: k })); },
      async deleteKit(id) { await ctx.write(() => ctx.rpc('brand_kit_delete', { p_id: id })); },
      async designs() { ctx.me(); return ctx.q<DesignRow[]>(sb.from('design_v').select('id,name,w,h,kit_id,template_id,is_template,owner_id,version,created_at,updated_at,status,review_note,reviewed_at').order('updated_at', { ascending: false }).limit(500)); },
      async submit(id) { await ctx.write(() => ctx.rpc('design_submit', { p_id: id })); },
      async decide(id, approve, note) { await ctx.write(() => ctx.rpc('design_decide', { p_id: id, p_approve: approve, p_note: note })); },
      async design(id) { ctx.me(); const r = await ctx.q<(DesignRow & { pages: Scene['pages'] })[]>(sb.from('design_v').select('*').eq('id', id)); if (!r[0]) throw new ApiError('NOT_FOUND'); const { pages, ...d } = r[0]; return { ...d, scene: { pages } }; },
      async save(id, i, version) { return ctx.write(() => ctx.rpc<{ id: string; version: number }>('design_save', { p_id: id, p: { name: i.name, w: i.w, h: i.h, kit_id: i.kit_id, pages: i.scene.pages }, p_version: version })); },
      async snapshot(id, name) { await ctx.write(() => ctx.rpc('design_snapshot', { p_id: id, p_name: name })); },
      async versions(id) { ctx.me(); return (await ctx.q<(Omit<DesignVersion, 'scene'> & { pages: Scene['pages'] })[]>(sb.from('design_version_v').select('id,n,name,created_at,pages,w,h').eq('design_id', id).order('n', { ascending: false }).limit(60))).map(({ pages, ...v }) => ({ ...v, scene: { pages } })); },
      async duplicate(id) { return ctx.write(() => ctx.rpc<string>('design_duplicate', { p_id: id })); },
      async remove(id) { await ctx.write(() => ctx.rpc('design_delete', { p_id: id })); },
      async setTemplate(id, on) { await ctx.write(() => ctx.rpc('design_set_template', { p_id: id, p_on: on })); },
      async fromTemplate(tid, name) { return ctx.write(() => ctx.rpc<string>('design_from_template', { p_template: tid, p_name: name })); },
    },
    booking: {
      async me() { ctx.me(); return { read: ctx.can('booking', 'read'), create: ctx.can('booking', 'create'), edit: ctx.can('booking', 'edit'), admin: !!ctx.me().isAdmin }; },
      async setting() { ctx.me(); const r = await ctx.q<BkSetting[]>(sb.from('booking_setting_v').select('slug,enabled,title_en,title_ar,grid_min,cutoff_hours,grace_min')); return r[0] ?? { slug: null, enabled: false, title_en: '', title_ar: '', grid_min: 15, cutoff_hours: 4, grace_min: 15 }; },
      async saveSetting(s) { await ctx.write(() => ctx.rpc('booking_setting_save', { p: s })); },
      async resources() { ctx.me(); return ctx.q<BkResource[]>(sb.from('booking_resource_v').select('id,name,capacity,active').order('name')); },
      async saveResource(id, r) { return ctx.write(() => ctx.rpc<string>('booking_resource_save', { p_id: id, p: r })); },
      async services() { ctx.me(); return ctx.q<BkService[]>(sb.from('booking_service_v').select('*').order('name_en')); },
      async saveService(id, s) { return ctx.write(() => ctx.rpc<string>('booking_service_save', { p_id: id, p: s })); },
      async deleteService(id) { await ctx.write(() => ctx.rpc('booking_service_delete', { p_id: id })); },
      async staff() { ctx.me(); return ctx.q<BkStaff[]>(sb.from('booking_staff_v').select('id,name,user_id,active,service_ids,shifts').order('name')); },
      async saveStaff(id, s, serviceIds, shifts) { return ctx.write(() => ctx.rpc<string>('booking_staff_save', { p_id: id, p: s, p_services: serviceIds, p_shifts: shifts })); },
      async timeOff() { ctx.me(); return ctx.q<BkTimeOff[]>(sb.from('booking_time_off_v').select('id,staff_id,from_date,to_date,reason').order('from_date')); },
      async addTimeOff(staffId, from, to, reason) { return ctx.write(() => ctx.rpc<string>('booking_time_off_add', { p_staff: staffId, p_from: from, p_to: to, p_reason: reason })); },
      async deleteTimeOff(id) { await ctx.write(() => ctx.rpc('booking_time_off_delete', { p_id: id })); },
      async closures() { ctx.me(); return ctx.q<BkClosure[]>(sb.from('booking_closure_v').select('id,day,reason').order('day')); },
      async setClosure(day, reason, closed) { await ctx.write(() => ctx.rpc('booking_closure_set', { p_day: day, p_reason: reason, p_closed: closed })); },
      async slots(serviceId, from, to, staffId) { const r = await ctx.rpc<{ slot_at: string; slot_staff: string }[]>('booking_slots', { p_service: serviceId, p_from: from, p_to: to, p_staff: staffId ?? null }); return (r ?? []).map((x) => ({ at: new Date(x.slot_at).toISOString(), staff_id: x.slot_staff })); },
      async list() { ctx.me(); return (await ctx.q<Booking[]>(sb.from('booking_v').select('*').order('starts_at').limit(2000))).map((b) => ({ ...b, starts_at: new Date(b.starts_at).toISOString(), ends_at: new Date(b.ends_at).toISOString() })); },
      async create(i) { return ctx.write(() => ctx.rpc<string>('booking_create', { p: i })); },
      async cancel(id, reason) { await ctx.write(() => ctx.rpc('booking_cancel', { p_id: id, p_reason: reason })); },
      async reschedule(id, start, staffId) { await ctx.write(() => ctx.rpc('booking_reschedule', { p_id: id, p_start: start, p_staff: staffId ?? null })); },
      async checkIn(id) { await ctx.write(() => ctx.rpc('booking_check_in', { p_id: id })); },
      async complete(id) { await ctx.write(() => ctx.rpc('booking_complete', { p_id: id })); },
      async noShow(id) { await ctx.write(() => ctx.rpc('booking_no_show', { p_id: id })); },
      async depositPaid(id) { await ctx.write(() => ctx.rpc('booking_deposit_paid', { p_id: id })); },
      async waitlist() { ctx.me(); return ctx.q<BkWait[]>(sb.from('booking_waitlist_v').select('id,service_id,customer_name,customer_phone,customer_email,from_date,to_date,status').order('created_at', { ascending: false })); },
      async offers() { ctx.me(); return (await ctx.q<BkOffer[]>(sb.from('booking_offer_v').select('id,waitlist_id,service_id,staff_id,starts_at,token,expires_at,status').order('created_at', { ascending: false }).limit(200))).map((o) => ({ ...o, starts_at: new Date(o.starts_at).toISOString(), expires_at: new Date(o.expires_at).toISOString() })); },
      async removeWaiting(id) { await ctx.write(() => ctx.rpc('booking_waitlist_remove', { p_id: id })); },
      async runReminders() { return ctx.write(() => ctx.rpc<number>('booking_reminders', {})); },
      async catalog(slug) { return ctx.rpc<BkPublicCatalog>('booking_public_catalog', { p_slug: slug }); },
      async publicSlots(slug, serviceId, from, to) { return ((await ctx.rpc<string[]>('booking_public_slots', { p_slug: slug, p_service: serviceId, p_from: from, p_to: to })) ?? []).map((x) => new Date(x).toISOString()); },
      async publicCreate(slug, i) { return pubB(await ctx.rpc<BkPublicBooking>('booking_public_create', { p_slug: slug, p: i })); },
      async publicView(token) { return pubB(await ctx.rpc<BkPublicBooking>('booking_public_view', { p_token: token })); },
      async manageSlots(token, from, to) { return ((await ctx.rpc<string[]>('booking_manage_slots', { p_token: token, p_from: from, p_to: to })) ?? []).map((x) => new Date(x).toISOString()); },
      async publicCancel(token) { await ctx.rpc('booking_public_cancel', { p_token: token }); },
      async publicReschedule(token, start) { await ctx.rpc('booking_public_reschedule', { p_token: token, p_start: start }); },
      async joinWaitlist(slug, i) { return ctx.rpc<string>('booking_waitlist_join', { p_slug: slug, p: i }); },
      async offerView(token) { const o = await ctx.rpc<BkOfferView>('booking_offer_view', { p_token: token }); return { ...o, starts_at: new Date(o.starts_at).toISOString() }; },
      async offerAccept(token) { return pubB(await ctx.rpc<BkPublicBooking>('booking_offer_accept', { p_token: token })); },
    },
    async approvalRules() { ctx.me(); return ctx.q<ApprovalRule[]>(sb.from('approval_rule_v').select('id,name,min_discount_bp,min_total_fils,approver_kind,approver_user_id,active').order('name')); },
    async saveApprovalRule(id, i) { return ctx.write(() => ctx.rpc<string>('approval_rule_save', { p_id: id, p_name: i.name, p_min_discount_bp: i.min_discount_bp, p_min_total: i.min_total_fils, p_kind: i.approver_kind, p_user: i.approver_user_id, p_active: i.active })); },
    async deleteApprovalRule(id) { await ctx.write(() => ctx.rpc('approval_rule_delete', { p_id: id })); },
    async approvals() { ctx.me(); return ctx.q<ApprovalRequest[]>(sb.from('approval_request_v').select('id,rule_id,rule_name,record_id,record_label,amount_fils,discount_bp,reason,status,decision_note,requested_by,decided_by,decided_at,created_at,can_decide').order('created_at', { ascending: false })); },
    async requestApproval(quoteId, reason) { return ctx.write(() => ctx.rpc<string>('quote_approval_request', { p_quote: quoteId, p_reason: reason })); },
    async decideApproval(id, approve, note) { await ctx.write(() => ctx.rpc('approval_decide', { p_id: id, p_approve: approve, p_note: note })); },
    async recallApproval(id) { await ctx.write(() => ctx.rpc('approval_recall', { p_id: id })); },
    async quoteApproval(quoteId) { ctx.me(); return ctx.rpc<QuoteApprovalState | null>('quote_approval_state', { p_quote: quoteId }); },
    async teams() { ctx.me(); if (!ctx.isAdmin) throw new ApiError('FORBIDDEN'); return (await ctx.q<R[]>(sb.from('team_v').select('*').order('name'))).map((t) => ({ id: t.id as string, name: t.name as string, sharing: t.sharing === true, memberIds: (t.member_ids as string[]) ?? [] })); },
    async saveTeam(id, name, sharing) { return ctx.write(() => ctx.rpc<string>('team_save', { p_id: id, p_name: name, p_sharing: sharing })); },
    async setTeamMembers(id, userIds) { await ctx.write(() => ctx.rpc('team_set_members', { p_team: id, p_users: userIds })); },
    async deleteTeam(id) { await ctx.write(() => ctx.rpc('team_delete', { p_id: id })); },
    async roles() { ctx.me(); const rows = await ctx.q<R[]>(sb.from('app_role').select('*').order('name')); return rows.map((r) => ({ id: r.id as string, name: r.name as string, parentId: (r.parent_id as string | null) ?? null }) satisfies Role); },
    async permissionSets() {
      if (!ctx.canManage) throw new ApiError('FORBIDDEN'); const [sets, fields] = await Promise.all([ctx.q<R[]>(sb.from('permission_set').select('*').order('name')), ctx.q<R[]>(sb.from('field_permission').select('*'))]);
      return sets.map((s) => ({ id: s.id as string, name: s.name as string, grants: s.grants as Record<string, Grants>, fields: Object.fromEntries(fields.filter((f) => f.set_id === s.id).map((f) => [`${f.object}.${f.field}`, { read: f.can_read as boolean, edit: f.can_edit as boolean }])) }) satisfies PermissionSet);
    },
    async adminUsers() {
      if (!ctx.canManage) throw new ApiError('FORBIDDEN'); const [users, asg, um] = await Promise.all([ctx.q<R[]>(sb.from('user_profile').select('*').order('name')), ctx.q<R[]>(sb.from('permission_set_assignment').select('*')), ctx.q<R[]>(sb.from('user_module').select('*'))]);
      return users.map((u) => ({ id: u.id as string, name: u.name as string, email: u.email as string, role_id: (u.role_id as string | null) ?? null, is_admin: u.is_admin as boolean, active: u.active as boolean, can_manage_access: u.can_manage_access === true, set_ids: asg.filter((a) => a.user_id === u.id).map((a) => a.set_id as string), modules: Object.fromEntries(um.filter((m) => m.user_id === u.id).map((m) => [m.module as string, { web: m.web_on as boolean, mobile: m.mobile_on as boolean, desktop: m.desktop_on !== false }])) }) satisfies UserRow);
    },
    async companyModules() { ctx.me(); const rows = await ctx.q<R[]>(sb.from('company_module').select('*')); return Object.fromEntries(MODULES.map((m) => { const r = rows.find((x) => x.module === m); return [m, { web: r ? r.web_on === true : true, mobile: r ? r.mobile_on === true : true, desktop: r ? r.desktop_on !== false : true }]; })) as Record<ModuleKey, ModuleFlags>; },
    async setCompanyModule(module, f) { await ctx.write(() => ctx.rpc('admin_set_module', { p_module: module, p_web: f.web, p_mobile: f.mobile, p_desktop: f.desktop })); await ctx.refresh(); },
    async setUserModule(userId, module, f) { await ctx.write(() => ctx.rpc('admin_set_user_module', { p_user: userId, p_module: module, p_web: f ? f.web : null, p_mobile: f ? f.mobile : null, p_desktop: f ? f.desktop : null })); await ctx.refresh(); },
    async setManager(userId, on) { await ctx.write(() => ctx.rpc('admin_set_manager', { p_user: userId, p_on: on })); },
    async saveSetGrants(setId, grants, fields) { await ctx.write(() => ctx.rpc('admin_set_grants', { p_set: setId, p_grants: grants, p_fields: fields })); await ctx.refresh(); },
    async assignSets(userId, setIds) { await ctx.write(() => ctx.rpc('admin_assign_sets', { p_user: userId, p_sets: setIds })); },
    async setUserRole(userId, roleId) { await ctx.write(() => ctx.rpc('admin_set_user', { p_user: userId, p_role: roleId, p_set_role: true, p_active: false, p_set_active: false })); },
    async setUserActive(userId, active) { await ctx.write(() => ctx.rpc('admin_set_user', { p_user: userId, p_role: null, p_set_role: false, p_active: active, p_set_active: true })); },
    async saveCustomField(def) {
      const m = ctx.me(); if (!ctx.isAdmin) throw new ApiError('FORBIDDEN');
      const row = { object: def.object, key: def.key, label_en: def.label.en, label_ar: def.label.ar, type: def.type, required: def.required, options: def.options ?? null, sensitive: def.sensitive };
      await ctx.write(() => ctx.q(def.id ? sb.from('custom_field_def').update(row).eq('id', def.id) : sb.from('custom_field_def').insert({ ...row, company_id: m.company.id })));
    },
    async deleteCustomField(id) { if (!ctx.isAdmin) throw new ApiError('FORBIDDEN'); await ctx.write(() => ctx.q(sb.from('custom_field_def').delete().eq('id', id))); },
    async audit(filter) {
      if (!ctx.isAdmin) throw new ApiError('FORBIDDEN'); let q = sb.from('audit_log').select('*');
      if (filter?.object) q = q.eq('object', filter.object); if (filter?.recordId) q = q.eq('record_id', filter.recordId); if (filter?.actorId) q = q.eq('actor_id', filter.actorId);
      const rows = await ctx.q<R[]>(q.order('at', { ascending: false }).limit(500));
      return rows.map((a) => ({ id: String(a.id), at: a.at as string, actorId: (a.actor_id as string | null) ?? null, action: a.action as AuditEntry['action'], object: a.object as string, recordId: (a.record_id as string | null) ?? '', before: a.before as AuditEntry['before'], after: a.after as AuditEntry['after'], note: (a.note as string | null) ?? undefined }) satisfies AuditEntry);
    },

    async consents(type, id) { ctx.me(); return ctx.q<Consent[]>(sb.from('consent').select('*').eq('subject_type', type).eq('subject_id', id).order('at', { ascending: false })); },
    async setConsent(type, id, purpose, granted, proof) { await ctx.write(() => ctx.rpc('consent_set', { p_subject_type: type, p_subject_id: id, p_purpose: purpose, p_granted: granted, p_proof: proof })); },
    async requestDeletion(type, id) { await ctx.write(() => ctx.rpc('request_deletion', { p_subject_type: type, p_subject_id: id })); },
    async exportSubject(type, id) { return ctx.rpc('export_subject', { p_subject_type: type, p_subject_id: id }); },
    async deletionRequests() { if (!ctx.isAdmin) throw new ApiError('FORBIDDEN'); return ctx.q(sb.from('deletion_request').select('*').order('requested_at', { ascending: false })); },
  };
  return api;
}
