/** Types for the engagement modules: inbox, outreach (cadences, forms, reviews), collaboration (calls, meetings, team chat) and platform (API keys, webhooks, signals, territories). */

// ---------------------------------------------------------------- inbox
export type MsgChannel = 'whatsapp' | 'sms' | 'email';
export interface MsgTemplate { id: string; name: string; channel: MsgChannel; body: string; active: boolean }
export interface BotFlow { id: string; name: string; keywords: string[]; reply: string; capture_lead: boolean; active: boolean }
export interface MsgThread { id: string; channel: MsgChannel; handle: string; display_name: string; contact_id: string | null; lead_id: string | null; status: 'open' | 'closed'; assignee_id: string | null; unread: number; last_at: string; last_text: string }
export interface MsgMessage { id: string; thread_id: string; direction: 'in' | 'out' | 'bot'; body: string; created_at: string }
export interface InboxApi {
  me(): Promise<{ read: boolean; create: boolean; edit: boolean }>;
  templates(): Promise<MsgTemplate[]>; saveTemplate(id: string | null, t: Omit<MsgTemplate, 'id'>): Promise<string>; deleteTemplate(id: string): Promise<void>;
  flows(): Promise<BotFlow[]>; saveFlow(id: string | null, f: Omit<BotFlow, 'id'>): Promise<string>; deleteFlow(id: string): Promise<void>;
  threads(): Promise<MsgThread[]>; messages(threadId: string): Promise<MsgMessage[]>; markRead(threadId: string): Promise<void>;
  /** what a channel provider's webhook would call; here it is typed in by hand on the demo channel */
  receive(channel: MsgChannel, handle: string, name: string, body: string): Promise<string>;
  reply(threadId: string, body: string): Promise<string>; assign(threadId: string, userId: string | null): Promise<void>; setStatus(threadId: string, status: 'open' | 'closed'): Promise<void>; link(threadId: string, contactId: string | null): Promise<void>;
}

// ---------------------------------------------------------------- outreach: cadences, forms, reviews
export interface CadenceStep { day: number; kind: 'task' | 'message'; title: string; body: string }
export interface Cadence { id: string; name: string; steps: CadenceStep[]; active: boolean }
export interface CadenceEnrollment { id: string; cadence_id: string; subject_type: 'lead' | 'contact'; subject_id: string; owner_id: string | null; started_on: string; step_index: number; status: 'active' | 'done' | 'stopped'; stopped_reason: string }
export type FormKey = 'first_name' | 'last_name' | 'company_name' | 'email' | 'phone' | 'message';
export interface FormField { key: FormKey; label: string; type: 'text' | 'email' | 'phone' | 'textarea'; required: boolean }
export interface OutForm { id: string; name: string; slug: string; title: string; intro: string; thanks: string; consent_text: string; fields: FormField[]; cadence_id: string | null; owner_id: string | null; active: boolean; submissions: number }
export interface FormSubmission { id: string; form_id: string; lead_id: string | null; values: Record<string, string>; created_at: string }
export interface FormPublic { name: string; title: string; intro: string; fields: FormField[]; consent_text: string; company: string }
export interface ReviewSetting { review_url: string; review_threshold: number; review_message: string }
export interface ReviewRow { id: string; contact_id: string; token: string; status: 'sent' | 'rated'; rating: number | null; comment: string; created_at: string; rated_at: string | null }
export interface ReviewPublic { company: string; first_name: string; status: 'sent' | 'rated' }
export interface OutreachApi {
  me(): Promise<{ read: boolean; create: boolean; edit: boolean }>;
  cadences(): Promise<Cadence[]>; saveCadence(id: string | null, c: Omit<Cadence, 'id'>): Promise<string>; deleteCadence(id: string): Promise<void>;
  enrollments(): Promise<CadenceEnrollment[]>; enroll(cadenceId: string, type: 'lead' | 'contact', subjectId: string): Promise<string>; stopEnrollment(id: string): Promise<void>;
  /** does every step that is due today, once; returns how many ran (a scheduled job would call this each morning) */
  runCadences(): Promise<number>;
  forms(): Promise<OutForm[]>; saveForm(id: string | null, f: Omit<OutForm, 'id' | 'submissions'>): Promise<string>; deleteForm(id: string): Promise<void>; submissions(formId: string): Promise<FormSubmission[]>;
  formView(slug: string): Promise<FormPublic>; formSubmit(slug: string, values: Record<string, string>, consent: boolean): Promise<{ thanks: string }>;
  reviewSetting(): Promise<ReviewSetting>; saveReviewSetting(s: ReviewSetting): Promise<void>; requestReview(contactId: string): Promise<{ id: string; token: string }>; reviews(): Promise<ReviewRow[]>;
  reviewView(token: string): Promise<ReviewPublic>; reviewSubmit(token: string, rating: number, comment: string): Promise<{ share_url: string | null }>;
}

// ---------------------------------------------------------------- collaboration: calls, meetings, team chat
export type CallOutcome = 'answered' | 'no_answer' | 'voicemail' | 'busy' | 'wrong_number';
export interface CallRow { id: string; contact_id: string | null; lead_id: string | null; direction: 'in' | 'out'; duration_s: number; outcome: CallOutcome; note: string; called_at: string; created_by: string | null }
export interface MeetingAction { id: string; text: string; assignee_id: string | null; done: boolean }
export interface Meeting { id: string; title: string; starts_at: string; ends_at: string; location: string; contact_id: string | null; lead_id: string | null; agenda: string; notes: string; status: 'scheduled' | 'done' | 'cancelled'; created_by: string | null; attendees: string[]; actions: MeetingAction[] }
export interface MeetingInput { title: string; starts_at: string; ends_at: string; location: string; contact_id: string | null; lead_id: string | null; agenda: string; attendees: string[] }
export interface ChatChannel { id: string; name: string; kind: 'channel' | 'dm'; last_at: string; member_ids: string[]; unread: number }
export interface ChatMessage { id: string; channel_id: string; sender_id: string | null; body: string; created_at: string }
export interface CollabApi {
  me(): Promise<{ read: boolean; create: boolean }>;
  calls(): Promise<CallRow[]>; logCall(c: { contact_id: string | null; lead_id: string | null; direction: 'in' | 'out'; duration_s: number; outcome: CallOutcome; note: string }): Promise<string>; setCallNote(id: string, note: string): Promise<void>;
  meetings(): Promise<Meeting[]>; saveMeeting(id: string | null, m: MeetingInput): Promise<string>; setMeetingStatus(id: string, status: Meeting['status']): Promise<void>; saveNotes(id: string, notes: string): Promise<void>;
  addAction(meetingId: string, text: string, assigneeId: string | null): Promise<string>; setActionDone(actionId: string, done: boolean): Promise<void>;
  channels(): Promise<ChatChannel[]>; createChannel(name: string): Promise<string>; openDm(userId: string): Promise<string>; chatMessages(channelId: string): Promise<ChatMessage[]>; send(channelId: string, body: string): Promise<string>; markChatRead(channelId: string): Promise<void>;
}

// ---------------------------------------------------------------- automation: API keys, webhooks, smart alerts, territories
export type KeyScope = 'read_leads' | 'read_contacts' | 'write_leads' | 'read_products' | 'read_orders';
export const KEY_SCOPES: KeyScope[] = ['read_leads', 'read_contacts', 'write_leads', 'read_products', 'read_orders'];
export type HookEvent = 'lead.created' | 'opportunity.won' | 'activity.created';
export type SignalKind = 'stale_deal' | 'hot_lead_untouched' | 'overdue_task' | 'quote_unanswered';
export interface ApiKeyRow { id: string; name: string; prefix: string; scopes: KeyScope[]; last_used_at: string | null; revoked_at: string | null; created_at: string; /** after this the key stops working (null: never) */ expires_at?: string | null; /** the key works only from these addresses or ranges (empty: anywhere) */ allowed_ips?: string[] }
export interface WebhookRow { id: string; url: string; events: HookEvent[]; secret: string; active: boolean; created_at: string; failed: number }
export interface DeliveryRow { id: string; webhook_id: string; event: string; payload: Record<string, unknown>; signature: string; status: 'pending' | 'sent' | 'failed'; attempts: number; response_code: number | null; created_at: string; last_attempt_at: string | null }
export interface SignalRule { kind: SignalKind; days: number; active: boolean }
export interface SignalRow { id: string; kind: SignalKind; subject_type: string; subject_id: string; message: string; owner_id: string | null; status: 'open' | 'acked' | 'snoozed' | 'resolved'; snooze_until: string | null; created_at: string }
export interface Territory { id: string; name: string; city: string; industry: string; owner_id: string; priority: number; active: boolean }
export interface TerritoryInput { name: string; city: string; industry: string; owner_id: string; priority: number; active?: boolean }
export interface AutomationApi {
  me(): Promise<{ read: boolean; create: boolean; admin: boolean }>;
  keys(): Promise<ApiKeyRow[]>; createKey(name: string, scopes: KeyScope[]): Promise<string>; setKeyLimits(id: string, expiresOn: string | null, ips: string[]): Promise<void>; revokeKey(id: string): Promise<void>; apiLeads(key: string): Promise<Record<string, unknown>[]>;
  webhooks(): Promise<WebhookRow[]>; saveWebhook(id: string | null, w: { url: string; events: HookEvent[]; active: boolean }): Promise<string>; deleteWebhook(id: string): Promise<void>; testWebhook(id: string): Promise<void>;
  deliveries(): Promise<DeliveryRow[]>; sendDelivery(id: string): Promise<'sent' | 'failed'>; sendPending(): Promise<number>;
  rules(): Promise<SignalRule[]>; setRule(kind: SignalKind, days: number, active: boolean): Promise<void>; signals(): Promise<SignalRow[]>; scan(): Promise<number>; setSignal(id: string, status: SignalRow['status'], days?: number): Promise<void>;
  territories(): Promise<Territory[]>; saveTerritory(id: string | null, t: TerritoryInput): Promise<string>; deleteTerritory(id: string): Promise<void>; applyTerritories(): Promise<number>;
}

// ---------------------------------------------------------------- platform: integrations hub, SMS, backups, sandbox, contact API
export type Provider = 'sms' | 'whatsapp' | 'email' | 'calendar' | 'payments' | 'slack' | 'accounting' | 'ads';
export interface IntegrationRow { provider: Provider; account: string; connected_at: string; last_sync_at: string | null; synced: number; /** true when events really go out to your provider's relay (off in the demo) */ live?: boolean }
export interface SmsRow { id: string; to_phone: string; body: string; status: 'sent' | 'failed'; error: string | null; ref_type: 'lead' | 'contact' | null; ref_id: string | null; created_by: string | null; created_at: string }
export interface BackupRow { id: string; label: string; kind: 'manual' | 'auto'; counts: { lead: number; contact: number; account: number }; created_at: string }
export interface PlatformApi {
  integrations(): Promise<IntegrationRow[]>; connect(provider: Provider, account: string): Promise<void>; disconnect(provider: Provider): Promise<void>; setLive(provider: Provider, live: boolean): Promise<void>; sync(provider: Provider): Promise<number>;
  sms(): Promise<SmsRow[]>; sendSms(to: string, body: string, ref?: { type: 'lead' | 'contact'; id: string }): Promise<'sent' | 'failed'>;
  backups(): Promise<BackupRow[]>; createBackup(label: string): Promise<string>; restoreBackup(id: string): Promise<{ lead: number; contact: number; account: number }>; exportBackup(id: string): Promise<Record<string, unknown>>; deleteBackup(id: string): Promise<void>;
  sandboxCount(): Promise<number>; loadSandbox(): Promise<number>; clearSandbox(): Promise<number>;
  apiContacts(key: string): Promise<Record<string, unknown>[]>;
}
