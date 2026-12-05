import { westernDigits } from '@kit/dates';
import type { Account, AssignmentRule, Contact, Lead } from './records';

export const FREE_MAIL = new Set(['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'live.com', 'proton.me', 'protonmail.com', 'aol.com']);

export const normalizeEmail = (e: string): string => e.trim().toLowerCase();
export function emailDomain(email: string): string { const m = /@([^@\s]+)$/.exec(normalizeEmail(email)); return m ? m[1]! : ''; }
export function websiteDomain(url: string): string {
  const s = url.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0] ?? '';
  return s.includes('.') ? s : '';
}
/** UAE-aware phone key: digits only, with 05x / 5x / 00971 / +971 forms reduced to the same national number. */
export function normalizePhone(p: string): string {
  let d = westernDigits(p).replace(/[^\d+]/g, '');
  if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('971')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  return d.length >= 7 ? d : '';
}
const SUFFIX = /\b(llc|l\.l\.c|fz-?llc|fze|fzco|ltd|limited|inc|co|company|trading|group|est|establishment|pjsc|llp)\b\.?/g;
export function normalizeName(n: string): string {
  return n.toLowerCase().replace(/[ً-ٟ]/g, '').replace(/[أإآ]/g, 'ا').replace(SUFFIX, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
const tokenSet = (s: string) => new Set(normalizeName(s).split(' ').filter(Boolean));
function jaccard(a: string, b: string): number {
  const x = tokenSet(a); const y = tokenSet(b);
  if (!x.size || !y.size) return 0;
  let inter = 0; x.forEach((t) => { if (y.has(t)) inter++; });
  return inter / (x.size + y.size - inter);
}

export interface DuplicateMatch { id: string; score: number; reasons: ('email' | 'phone' | 'name' | 'company' | 'domain')[] }
type Person = { id: string; first_name: string; last_name: string; email: string; phone: string; mobile: string; company_name?: string };

/** Likely duplicates of a person (lead or contact), best first. Email = certain; phone = very likely; name + company = likely. */
export function findPersonDuplicates(candidate: Person, existing: Person[], threshold = 70): DuplicateMatch[] {
  const out: DuplicateMatch[] = [];
  const email = normalizeEmail(candidate.email);
  const phones = [candidate.phone, candidate.mobile].map(normalizePhone).filter(Boolean);
  for (const e of existing) {
    if (e.id === candidate.id) continue;
    const reasons: DuplicateMatch['reasons'] = []; let score = 0;
    if (email && normalizeEmail(e.email) === email) { reasons.push('email'); score = 100; }
    const ephones = [e.phone, e.mobile].map(normalizePhone).filter(Boolean);
    if (phones.some((p) => ephones.includes(p))) { reasons.push('phone'); score = Math.max(score, 90); }
    const sameName = normalizeName(`${candidate.first_name} ${candidate.last_name}`) === normalizeName(`${e.first_name} ${e.last_name}`) && normalizeName(candidate.last_name) !== '';
    if (sameName) { reasons.push('name'); score = Math.max(score, 60); if (candidate.company_name && e.company_name && jaccard(candidate.company_name, e.company_name) >= 0.5) { reasons.push('company'); score = Math.max(score, 80); } }
    if (score >= threshold) out.push({ id: e.id, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Likely duplicate accounts: same normalised name (certain), or same web/e-mail domain (likely), or very similar names. */
export function findAccountDuplicates(candidate: { id?: string; name: string; website: string; email?: string }, existing: Pick<Account, 'id' | 'name' | 'website'>[], threshold = 70): DuplicateMatch[] {
  const out: DuplicateMatch[] = [];
  const dom = websiteDomain(candidate.website) || (candidate.email && !FREE_MAIL.has(emailDomain(candidate.email)) ? emailDomain(candidate.email) : '');
  for (const a of existing) {
    if (a.id === candidate.id) continue;
    const reasons: DuplicateMatch['reasons'] = []; let score = 0;
    if (normalizeName(a.name) && normalizeName(a.name) === normalizeName(candidate.name)) { reasons.push('name'); score = 100; }
    else if (jaccard(a.name, candidate.name) >= 0.8) { reasons.push('name'); score = 75; }
    if (dom && websiteDomain(a.website) === dom) { reasons.push('domain'); score = Math.max(score, 85); }
    if (score >= threshold) out.push({ id: a.id, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score);
}

export type ConvertError = 'ALREADY_CONVERTED' | 'MISSING_LAST_NAME' | 'MISSING_COMPANY' | 'ACCOUNT_NOT_FOUND' | 'CONTACT_NOT_FOUND' | 'OPPORTUNITY_NAME_REQUIRED';
export interface ConvertOptions {
  /** reuse an existing account instead of creating one */ accountId?: string | null;
  /** reuse an existing contact instead of creating one */ contactId?: string | null;
  createOpportunity: boolean; opportunityName?: string; ownerId: string | null;
}
export interface ConvertPlan {
  createAccount: Pick<Account, 'name' | 'industry' | 'employees' | 'annual_revenue' | 'phone' | 'billing_city' | 'billing_country' | 'website'> | null;
  createContact: Pick<Contact, 'first_name' | 'last_name' | 'title' | 'email' | 'phone' | 'mobile' | 'do_not_call' | 'email_opt_out'> | null;
  createOpportunity: { name: string; lead_source: string } | null;
  ownerId: string | null;
}
/** Pure plan for converting a lead. A lead converts once; the caller applies the plan atomically (SQL does this in one function). */
export function planConversion(lead: Lead, opts: ConvertOptions, accounts: Pick<Account, 'id'>[], contacts: Pick<Contact, 'id'>[]): { ok: true; plan: ConvertPlan } | { ok: false; error: ConvertError } {
  if (lead.converted_at || lead.status === 'converted') return { ok: false, error: 'ALREADY_CONVERTED' };
  if (!lead.last_name.trim()) return { ok: false, error: 'MISSING_LAST_NAME' };
  if (opts.accountId && !accounts.some((a) => a.id === opts.accountId)) return { ok: false, error: 'ACCOUNT_NOT_FOUND' };
  if (opts.contactId && !contacts.some((c) => c.id === opts.contactId)) return { ok: false, error: 'CONTACT_NOT_FOUND' };
  if (!opts.accountId && !lead.company_name.trim()) return { ok: false, error: 'MISSING_COMPANY' };
  if (opts.createOpportunity && !(opts.opportunityName ?? '').trim()) return { ok: false, error: 'OPPORTUNITY_NAME_REQUIRED' };
  return {
    ok: true,
    plan: {
      createAccount: opts.accountId ? null : { name: lead.company_name.trim(), industry: lead.industry, employees: lead.employees, annual_revenue: lead.annual_revenue, phone: lead.phone, billing_city: lead.city, billing_country: lead.country, website: '' },
      createContact: opts.contactId ? null : { first_name: lead.first_name, last_name: lead.last_name, title: lead.title, email: lead.email, phone: lead.phone, mobile: lead.mobile, do_not_call: lead.do_not_call, email_opt_out: lead.email_opt_out },
      createOpportunity: opts.createOpportunity ? { name: opts.opportunityName!.trim(), lead_source: lead.source } : null,
      ownerId: opts.ownerId,
    },
  };
}

/** First active rule whose condition matches picks the owner (round robin through its list); '*' matches everything. Falls back to `fallback`. */
export function assignOwner(rules: AssignmentRule[], lead: Pick<Lead, 'source' | 'industry' | 'country' | 'city'>, counters: Record<string, number>, fallback: string | null): { ownerId: string | null; ruleId: string | null; counters: Record<string, number> } {
  for (const r of [...rules].filter((x) => x.active && x.owner_ids.length).sort((a, b) => a.position - b.position)) {
    const hit = r.field === '*' || (lead[r.field] ?? '').toLowerCase() === r.equals.toLowerCase();
    if (!hit) continue;
    const n = counters[r.id] ?? 0;
    return { ownerId: r.owner_ids[n % r.owner_ids.length]!, ruleId: r.id, counters: { ...counters, [r.id]: n + 1 } };
  }
  return { ownerId: fallback, ruleId: null, counters };
}
