import type { Account, Contact, Lead } from './records';

export const ANON = 'Deleted person';
/** PDPL erasure: remove everything that identifies a person, keep the row (and the numbers on deals and quotes) so records and tax history stay intact. */
export function anonymiseContact(c: Contact, at: string): Contact {
  return { ...c, first_name: '', last_name: ANON, title: '', email: '', phone: '', mobile: '', reports_to_id: null, custom: {}, anonymised_at: at, updated_at: at };
}
export function anonymiseLead(l: Lead, at: string): Lead {
  return { ...l, first_name: '', last_name: ANON, title: '', email: '', phone: '', mobile: '', description: '', custom: {}, updated_at: at };
}
export function anonymiseAccountPerson(a: Account, at: string): Account { return { ...a, phone: '', custom: {}, anonymised_at: at, updated_at: at }; }

/** Everything held about one person, for a subject-access request. */
export function subjectExport(subject: Contact | Lead, related: { activities: unknown[]; notes: unknown[]; emails: unknown[]; consents: unknown[] }) {
  return { exported_at: new Date().toISOString(), subject, ...related };
}
export const EMAIL_CONSENT_REQUIRED = (c: { email_opt_out: boolean }, hasMarketingConsent: boolean): boolean => !c.email_opt_out && hasMarketingConsent;
