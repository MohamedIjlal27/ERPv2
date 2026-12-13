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
