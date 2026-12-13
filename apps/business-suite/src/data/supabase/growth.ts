import type { BotFlow, Cadence, CadenceEnrollment, FormPublic, FormSubmission, InboxApi, MsgMessage, MsgTemplate, MsgThread, OutForm, OutreachApi, ReviewPublic, ReviewRow, ReviewSetting } from '../growthTypes';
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
  const outreach: OutreachApi = {
    async me() { ctx.me(); return { read: ctx.can('outreach', 'read'), create: ctx.can('outreach', 'create'), edit: ctx.can('outreach', 'edit') }; },
    async cadences() { ctx.me(); return ctx.q<Cadence[]>(sb.from('cadence_v').select('id,name,steps,active').order('name')); },
    async saveCadence(id, c) { return ctx.write(() => ctx.rpc<string>('cadence_save', { p_id: id, p: c })); },
    async deleteCadence(id) { await ctx.write(() => ctx.rpc('cadence_delete', { p_id: id })); },
    async enrollments() { ctx.me(); return ctx.q<CadenceEnrollment[]>(sb.from('cadence_enrollment_v').select('id,cadence_id,subject_type,subject_id,owner_id,started_on,step_index,status,stopped_reason').order('started_on', { ascending: false }).limit(500)); },
    async enroll(cid, type, sid) { return ctx.write(() => ctx.rpc<string>('cadence_enroll', { p_cadence: cid, p_type: type, p_subject: sid })); },
    async stopEnrollment(id) { await ctx.write(() => ctx.rpc('cadence_stop', { p_id: id })); },
    async runCadences() { return ctx.write(() => ctx.rpc<number>('cadence_run', {})); },
    async forms() { ctx.me(); return ctx.q<OutForm[]>(sb.from('outreach_form_v').select('id,name,slug,title,intro,thanks,consent_text,fields,cadence_id,owner_id,active,submissions').order('name')); },
    async saveForm(id, f) { return ctx.write(() => ctx.rpc<string>('outreach_form_save', { p_id: id, p: f })); },
    async deleteForm(id) { await ctx.write(() => ctx.rpc('outreach_form_delete', { p_id: id })); },
    async submissions(fid) { ctx.me(); return ctx.q<FormSubmission[]>(sb.from('form_submission_v').select('id,form_id,lead_id,values,created_at').eq('form_id', fid).order('created_at', { ascending: false }).limit(200)); },
    async formView(slug) { return ctx.rpc<FormPublic>('form_public_view', { p_slug: slug }); },
    async formSubmit(slug, values, consent) { return ctx.rpc<{ thanks: string }>('form_public_submit', { p_slug: slug, p_values: values, p_consent: consent }); },
    async reviewSetting() { ctx.me(); const r = await ctx.q<ReviewSetting[]>(sb.from('outreach_setting_v').select('review_url,review_threshold,review_message')); return r[0] ?? { review_url: '', review_threshold: 4, review_message: 'Hi {{first_name}}, how did we do? Please rate us: {{link}}' }; },
    async saveReviewSetting(s) { await ctx.write(() => ctx.rpc('outreach_setting_save', { p: s })); },
    async requestReview(cid) { return ctx.write(() => ctx.rpc<{ id: string; token: string }>('review_request_send', { p_contact: cid })); },
    async reviews() { ctx.me(); return ctx.q<ReviewRow[]>(sb.from('review_request_v').select('id,contact_id,token,status,rating,comment,created_at,rated_at').order('created_at', { ascending: false }).limit(300)); },
    async reviewView(token) { return ctx.rpc<ReviewPublic>('review_public_view', { p_token: token }); },
    async reviewSubmit(token, rating, comment) { return ctx.rpc<{ share_url: string | null }>('review_public_submit', { p_token: token, p_rating: rating, p_comment: comment }); },
  };
  return { inbox, outreach };
}
