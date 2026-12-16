import { DEFAULT_SLA } from '@/core/desk';
import type { KbArticle, DeskApi, PortalApi, PortalTicket, SlaHours, Ticket, TicketComment } from '../deskTypes';
import { ApiError } from '../types';
import { sbError, type SbCtx } from './ctx';

/** Service desk over the Node server. Visibility is the database's job (ticket_v, ticket_comment_v). */
export function makeSqlDesk(ctx: SbCtx): DeskApi {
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
    async kbRights() { ctx.me(); return { canRead: ctx.can('kb', 'read'), canCreate: ctx.can('kb', 'create'), canEdit: ctx.can('kb', 'edit') }; },
    async articles() { ctx.me(); return ctx.q<KbArticle[]>(sb.from('kb_article_v').select('*').order('category').order('title_en')); },
    async saveArticle(id, input, version) { return ctx.write(() => ctx.rpc<string>('kb_save', { p_id: id, p: input, p_version: version ?? null })); },
    async deleteArticle(id) { await ctx.write(() => ctx.rpc('kb_delete', { p_id: id })); },
    async savePortal(enabled, slug) { await ctx.write(() => ctx.rpc('desk_portal_save', { p_enabled: enabled, p_slug: slug })); },
  };
}
export function makeSqlPortal(ctx: SbCtx): PortalApi {
  return {
    async create(slug, v) { const r = await ctx.rpc<{ number: number; token: string }>('portal_ticket_create', { p_slug: slug, p: v }); return { number: Number(r.number), token: r.token }; },
    async status(slug, number, token) { const r = await ctx.rpc<PortalTicket>('portal_ticket_status', { p_slug: slug, p_number: number, p_token: token }); return { ...r, number: Number(r.number) }; },
    async articles(slug) { return ctx.rpc('portal_articles', { p_slug: slug }); },
    async attach(slug, number, token, f) { const files = ctx.sb.files; if (!files) throw new ApiError('FILES_NOT_CONFIGURED'); const r = await files.putPortal({ slug, number, token, name: f.name, mime: f.type }, f.data); if (r.error) throw sbError(r.error); },
    async reply(slug, number, token, body) { await ctx.rpc('portal_ticket_reply', { p_slug: slug, p_number: number, p_token: token, p_body: body }); },
  };
}
