import { DEFAULT_SLA } from '@/core/desk';
import type { DeskApi, PortalApi, PortalTicket, SlaHours, Ticket, TicketComment } from '../deskTypes';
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
    async portal() { ctx.me(); const r = await ctx.rpc<{ enabled: boolean; slug: string | null }>('desk_portal'); return { enabled: r.enabled === true, slug: r.slug ?? null }; },
    async savePortal(enabled, slug) { await ctx.write(() => ctx.rpc('desk_portal_save', { p_enabled: enabled, p_slug: slug })); },
  };
}
export function makeSupabasePortal(ctx: SbCtx): PortalApi {
  return {
    async create(slug, v) { const r = await ctx.rpc<{ number: number; token: string }>('portal_ticket_create', { p_slug: slug, p: v }); return { number: Number(r.number), token: r.token }; },
    async status(slug, number, token) { const r = await ctx.rpc<PortalTicket>('portal_ticket_status', { p_slug: slug, p_number: number, p_token: token }); return { ...r, number: Number(r.number) }; },
    async reply(slug, number, token, body) { await ctx.rpc('portal_ticket_reply', { p_slug: slug, p_number: number, p_token: token, p_body: body }); },
  };
}
