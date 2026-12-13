import type { BotFlow, InboxApi, MsgMessage, MsgTemplate, MsgThread } from '../growthTypes';
import type { SbCtx } from './ctx';

/** Inbox, outreach, collaboration and platform for the real database: only calls and reshaping; every rule lives in the database functions. */
export function growthApis(ctx: SbCtx) {
  const sb = ctx.sb;
  const inbox: InboxApi = {
    async me() { ctx.me(); return { read: ctx.can('inbox', 'read'), create: ctx.can('inbox', 'create'), edit: ctx.can('inbox', 'edit') }; },
    async templates() { ctx.me(); return ctx.q<MsgTemplate[]>(sb.from('msg_template_v').select('id,name,channel,body,active').order('name')); },
    async saveTemplate(id, t) { return ctx.write(() => ctx.rpc<string>('inbox_template_save', { p_id: id, p: t })); },
    async deleteTemplate(id) { await ctx.write(() => ctx.rpc('inbox_template_delete', { p_id: id })); },
    async flows() { ctx.me(); return ctx.q<BotFlow[]>(sb.from('bot_flow_v').select('id,name,keywords,reply,capture_lead,active').order('name')); },
    async saveFlow(id, f) { return ctx.write(() => ctx.rpc<string>('inbox_flow_save', { p_id: id, p: f })); },
    async deleteFlow(id) { await ctx.write(() => ctx.rpc('inbox_flow_delete', { p_id: id })); },
    async threads() { ctx.me(); return ctx.q<MsgThread[]>(sb.from('msg_thread_v').select('id,channel,handle,display_name,contact_id,lead_id,status,assignee_id,unread,last_at,last_text').order('last_at', { ascending: false }).limit(300)); },
    async messages(tid) { ctx.me(); return ctx.q<MsgMessage[]>(sb.from('msg_message_v').select('id,thread_id,direction,body,created_at').eq('thread_id', tid).order('created_at').limit(500)); },
    async markRead(tid) { await ctx.write(() => ctx.rpc('inbox_read', { p_thread: tid })); },
    async receive(channel, handle, name, body) { return ctx.write(() => ctx.rpc<string>('inbox_receive', { p_channel: channel, p_handle: handle, p_name: name, p_body: body })); },
    async reply(tid, body) { return ctx.write(() => ctx.rpc<string>('inbox_reply', { p_thread: tid, p_body: body })); },
    async assign(tid, uid) { await ctx.write(() => ctx.rpc('inbox_assign', { p_thread: tid, p_user: uid })); },
    async setStatus(tid, status) { await ctx.write(() => ctx.rpc('inbox_status', { p_thread: tid, p_status: status })); },
    async link(tid, cid) { await ctx.write(() => ctx.rpc('inbox_link', { p_thread: tid, p_contact: cid })); },
  };
  return { inbox };
}
