export type TicketStatus = 'open' | 'pending' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export const TICKET_STATUSES: TicketStatus[] = ['open', 'pending', 'resolved', 'closed'];
export const TICKET_PRIORITIES: TicketPriority[] = ['urgent', 'high', 'normal', 'low'];
export interface Ticket {
  id: string; number: number; subject: string; description: string; status: TicketStatus; priority: TicketPriority; category: string;
  account_id: string | null; contact_id: string | null; owner_id: string | null; due_at: string; first_response_at: string | null; resolved_at: string | null;
  version: number; created_at: string; updated_at: string; /** who asked, when the request came through the help portal */ requester_name?: string; requester_email?: string;
}
export interface TicketComment { id: string; ticket_id: string; author_id: string | null; body: string; internal: boolean; created_at: string; from_customer?: boolean }
export type SlaHours = Record<TicketPriority, number>;
export type TicketPatch = Partial<Pick<Ticket, 'subject' | 'description' | 'status' | 'priority' | 'category' | 'account_id' | 'contact_id' | 'owner_id'>>;

/** The service desk's data layer. Who sees which ticket is decided by the database (or the demo store), not by the screens. */
export interface DeskApi {
  me(): Promise<{ canRead: boolean; canCreate: boolean; canEdit: boolean; isAdmin: boolean }>;
  tickets(): Promise<Ticket[]>;
  comments(ticketId: string): Promise<TicketComment[]>;
  /** create (id null) or change; a new ticket takes no status, and a changed priority moves the reply-by time */
  saveTicket(id: string | null, patch: TicketPatch, version?: number): Promise<string>;
  addComment(ticketId: string, body: string, internal: boolean): Promise<string>;
  sla(): Promise<SlaHours>;
  saveSla(hours: SlaHours): Promise<void>;
  /** the public help portal: on or off, and its public handle (administrators change it) */
  portal(): Promise<{ enabled: boolean; slug: string | null }>;
  savePortal(enabled: boolean, slug: string): Promise<void>;
  /** knowledge base: articles for staff and (when public and published) the help page; drafts only for editors */
  kbRights(): Promise<{ canRead: boolean; canCreate: boolean; canEdit: boolean }>;
  articles(): Promise<KbArticle[]>;
  saveArticle(id: string | null, input: KbInput, version?: number): Promise<string>;
  deleteArticle(id: string): Promise<void>;
}
export interface KbArticle { id: string; title_en: string; title_ar: string; body_en: string; body_ar: string; category: string; audience: 'staff' | 'public'; status: 'draft' | 'published'; version: number; updated_at: string }
export type KbInput = Partial<Pick<KbArticle, 'title_en' | 'title_ar' | 'body_en' | 'body_ar' | 'category' | 'audience' | 'status'>>;
export interface PortalFile { name: string; size: number; created_at: string }
export interface PortalTicket { number: number; subject: string; status: TicketStatus; created_at: string; message: string; files?: PortalFile[]; replies: { from_customer: boolean; body: string; created_at: string }[] }
/** What a customer can do without signing in: open a request, then follow it and reply with the private link (a long random token) they were given. */
export interface PortalApi {
  create(slug: string, v: { name: string; email: string; subject: string; message: string }): Promise<{ number: number; token: string }>;
  status(slug: string, number: number, token: string): Promise<PortalTicket>;
  reply(slug: string, number: number, token: string, body: string): Promise<void>;
  /** adds a file to the request (at most 10 a day, 4 MB each, common document and image types) */
  attach(slug: string, number: number, token: string, file: { name: string; type: string; data: ArrayBuffer }): Promise<void>;
  /** published public articles */
  articles(slug: string): Promise<Pick<KbArticle, 'id' | 'title_en' | 'title_ar' | 'body_en' | 'body_ar' | 'category'>[]>;
}
