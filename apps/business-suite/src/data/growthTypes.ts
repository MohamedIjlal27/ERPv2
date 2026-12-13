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
