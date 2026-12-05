import { daysBetween, dubaiDate } from '@kit/dates';
import { emailDomain, FREE_MAIL } from './leads';
import type { Activity, Lead, Opportunity, Quote } from './records';

/**
 * The only thing the scoring adapter sees: derived signals, never names, emails, phone numbers or free text.
 * (A real provider receives this and nothing more; tests assert no personal data is in it.)
 */
export interface LeadFeatures {
  has_business_email: boolean; has_phone: boolean; employees: number | null; revenue_aed: number | null; source: string; status: string; rating: string | null;
  activities_14d: number; days_since_last_activity: number | null; age_days: number;
}
export interface Reason { code: string; points: number; text: { en: string; ar: string } }
export interface ScoreResult { score: number; confidence: number; reasons: Reason[] }
export interface Suggestion { id: string; kind: 'call' | 'follow_up' | 'update_close_date' | 'chase_quote' | 'add_contact' | 'send_proposal' | 'log_activity'; title: { en: string; ar: string }; why: { en: string; ar: string }; due_in_days: number }
export interface RecordSummary {
  type: 'lead' | 'opportunity'; status_or_stage: string; is_closed: boolean; days_in_stage: number; days_since_last_activity: number | null; close_date_passed: boolean;
  has_contact: boolean; open_quote_age_days: number | null; has_quote: boolean; amount_band: 'small' | 'medium' | 'large' | null;
}
export interface LlmAdapter {
  readonly id: string;
  scoreLead(f: LeadFeatures): Promise<ScoreResult>;
  nextActions(r: RecordSummary): Promise<Suggestion[]>;
}
export const scoreBand = (s: number): 'hot' | 'warm' | 'cold' => (s >= 70 ? 'hot' : s >= 40 ? 'warm' : 'cold');

export function leadFeatures(lead: Lead, activities: Pick<Activity, 'created_at' | 'done_at'>[], now: Date): LeadFeatures {
  const today = dubaiDate(now);
  const last = activities.map((a) => dubaiDate(a.done_at ?? a.created_at)).sort().at(-1) ?? null;
  return {
    has_business_email: !!lead.email && !FREE_MAIL.has(emailDomain(lead.email)), has_phone: !!(lead.phone || lead.mobile),
    employees: lead.employees, revenue_aed: lead.annual_revenue === null ? null : Math.round(lead.annual_revenue / 100), source: lead.source, status: lead.status, rating: lead.rating,
    activities_14d: activities.filter((a) => daysBetween(dubaiDate(a.done_at ?? a.created_at), today) <= 14).length,
    days_since_last_activity: last ? daysBetween(last, today) : null, age_days: daysBetween(dubaiDate(lead.created_at), today),
  };
}
export function opportunitySummary(o: Opportunity, activities: Pick<Activity, 'created_at' | 'done_at'>[], hasContact: boolean, quotes: Pick<Quote, 'status' | 'created_at'>[], now: Date): RecordSummary {
  const today = dubaiDate(now);
  const last = activities.map((a) => dubaiDate(a.done_at ?? a.created_at)).sort().at(-1) ?? null;
  const open = quotes.filter((q) => q.status === 'sent').map((q) => daysBetween(dubaiDate(q.created_at), today)).sort((a, b) => b - a)[0] ?? null;
  return {
    type: 'opportunity', status_or_stage: o.stage_id, is_closed: o.is_closed, days_in_stage: Math.max(0, daysBetween(dubaiDate(o.last_stage_change_at), today)),
    days_since_last_activity: last ? daysBetween(last, today) : null, close_date_passed: !o.is_closed && o.close_date < today, has_contact: hasContact, open_quote_age_days: open, has_quote: quotes.length > 0,
    amount_band: o.amount >= 500_000_00 ? 'large' : o.amount >= 50_000_00 ? 'medium' : 'small',
  };
}

/** Deterministic, explainable stand-in for a real model. Same input, same output, every reason listed with its points. */
export const fakeLlm: LlmAdapter = {
  id: 'fake',
  async scoreLead(f) {
    const reasons: Reason[] = []; let score = 20;
    const add = (code: string, points: number, en: string, ar: string) => { reasons.push({ code, points, text: { en, ar } }); score += points; };
    if (f.has_business_email) add('business_email', 10, 'Uses a company email address', 'يستخدم بريد شركة');
    if (f.has_phone) add('phone', 5, 'Phone number on file', 'رقم هاتف متوفر');
    if ((f.employees ?? 0) >= 50) add('size', 10, 'Company has 50 or more employees', 'الشركة لديها 50 موظفًا أو أكثر');
    if ((f.revenue_aed ?? 0) >= 5_000_000) add('revenue', 10, 'Annual revenue of AED 5 million or more', 'إيرادات سنوية 5 ملايين درهم أو أكثر');
    if (f.source.toLowerCase() === 'referral') add('referral', 15, 'Came by referral', 'جاء عن طريق توصية');
    else if (f.source.toLowerCase() === 'web') add('web', 5, 'Asked for contact on the website', 'طلب التواصل عبر الموقع');
    else if (f.source.toLowerCase() === 'list') add('cold_list', -5, 'From a purchased or cold list', 'من قائمة باردة');
    if (f.activities_14d > 0) add('engaged', Math.min(20, f.activities_14d * 5), `${f.activities_14d} touchpoint(s) in the last 14 days`, `${f.activities_14d} تواصل خلال آخر 14 يومًا`);
    if (f.status === 'working') add('working', 10, 'Already being worked', 'قيد المتابعة حاليًا');
    if (f.rating === 'hot') add('hot', 15, 'Marked hot by the owner', 'مصنّف ساخنًا من المالك');
    if (f.days_since_last_activity === null ? f.age_days > 7 : f.days_since_last_activity > 30) add('stale', -15, 'No contact for a long time', 'لا يوجد تواصل منذ فترة طويلة');
    const known = [f.has_business_email, f.has_phone, f.employees !== null, f.revenue_aed !== null, f.source !== ''].filter(Boolean).length;
    return { score: Math.max(0, Math.min(100, score)), confidence: Math.round((known / 5) * 100) / 100, reasons };
  },
  async nextActions(r) {
    const s: Suggestion[] = [];
    if (r.is_closed) return s;
    const k = (kind: Suggestion['kind'], title: [string, string], why: [string, string], due: number) => s.push({ id: `${kind}`, kind, title: { en: title[0], ar: title[1] }, why: { en: why[0], ar: why[1] }, due_in_days: due });
    if (r.type === 'lead' && r.days_since_last_activity === null) k('call', ['Call within 24 hours', 'اتصل خلال 24 ساعة'], ['Nobody has contacted this lead yet.', 'لم يتواصل أحد مع هذا العميل المحتمل بعد.'], 1);
    if (r.type === 'lead' && r.days_since_last_activity !== null && r.days_since_last_activity > 14) k('follow_up', ['Follow up', 'تابع التواصل'], [`Last contact was ${r.days_since_last_activity} days ago.`, `آخر تواصل كان قبل ${r.days_since_last_activity} يومًا.`], 1);
    if (r.type === 'opportunity') {
      if (!r.has_contact) k('add_contact', ['Add a contact', 'أضف جهة اتصال'], ['This deal has no contact person.', 'لا توجد جهة اتصال لهذه الصفقة.'], 2);
      if (r.close_date_passed) k('update_close_date', ['Update the close date', 'حدّث تاريخ الإغلاق'], ['The expected close date has passed.', 'تاريخ الإغلاق المتوقع قد مضى.'], 1);
      if (r.open_quote_age_days !== null && r.open_quote_age_days >= 7) k('chase_quote', ['Chase the quote', 'تابع عرض السعر'], [`The quote was sent ${r.open_quote_age_days} days ago and is still open.`, `أُرسل عرض السعر قبل ${r.open_quote_age_days} أيام ولا يزال مفتوحًا.`], 1);
      if (!r.has_quote && r.days_in_stage > 5) k('send_proposal', ['Send a quote', 'أرسل عرض سعر'], ['No quote yet and the deal has been in this stage for a while.', 'لا يوجد عرض سعر والصفقة في هذه المرحلة منذ فترة.'], 3);
      if (r.days_since_last_activity === null || r.days_since_last_activity > 10) k('log_activity', ['Log a call or meeting', 'سجّل مكالمة أو اجتماعًا'], ['No recent activity on this deal.', 'لا يوجد نشاط حديث على هذه الصفقة.'], 1);
    }
    return s;
  },
};
