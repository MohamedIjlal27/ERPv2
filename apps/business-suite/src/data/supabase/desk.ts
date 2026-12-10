import { DEFAULT_SLA } from '@/core/desk';
import type { DeskApi, SlaHours, Ticket, TicketComment } from '../deskTypes';
import type { SbCtx } from './ctx';

/** Service desk over Supabase / the Node server. Visibility is the database's job (ticket_v, ticket_comment_v). */
export function makeSupabaseDesk(ctx: SbCtx): DeskApi {
  const sb = ctx.sb;
  return {
    async me() { ctx.me(); return { canRead: ctx.can('ticket', 'read'), canCreate: ctx.can('ticket', 'create'), canEdit: ctx.can('ticket', 'edit'), isAdmin: ctx.isAdmin }; },
    async tickets() { ctx.me(); return ctx.q<Ticket[]>(sb.from('ticket_v').select('*').order('number', { ascending: false })); },
    async comments(id) { ctx.me(); return ctx.q<TicketComment[]>(sb.from('ticket_comment_v').select('*').eq('ticket_id', id).order('created_at', { ascending: true })); },
    async saveTicket(id, patch, version) { return ctx.write(() => ctx.rpc<string>('ticket_save', { p_id: id, p: patch, p_version: version ?? null })); },
    async addComment(id, body, internal) { return ctx.write(() => ctx.rpc<string>('ticket_comment_add', { p_ticket: id, p_body: body, p_internal: internal })); },
    async sla() { ctx.me(); return { ...DEFAULT_SLA, ...(await ctx.rpc<Partial<SlaHours>>('desk_settings')) }; },
    async saveSla(hours) { await ctx.write(() => ctx.rpc('desk_settings_save', { p: hours })); },
  };
}
