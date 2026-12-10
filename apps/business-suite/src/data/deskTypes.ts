export type TicketStatus = 'open' | 'pending' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export const TICKET_STATUSES: TicketStatus[] = ['open', 'pending', 'resolved', 'closed'];
export const TICKET_PRIORITIES: TicketPriority[] = ['urgent', 'high', 'normal', 'low'];
export interface Ticket {
  id: string; number: number; subject: string; description: string; status: TicketStatus; priority: TicketPriority; category: string;
  account_id: string | null; contact_id: string | null; owner_id: string | null; due_at: string; first_response_at: string | null; resolved_at: string | null;
  version: number; created_at: string; updated_at: string;
}
export interface TicketComment { id: string; ticket_id: string; author_id: string | null; body: string; internal: boolean; created_at: string }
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
}
