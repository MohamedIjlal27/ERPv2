import type { Fils } from './money';

/** Domain records. Field names are snake_case on purpose: they match the SQL columns exactly, so the Supabase adapter returns rows unchanged. */
export interface Base {
  id: string; company_id: string; owner_id: string | null; created_at: string; updated_at: string; custom: Record<string, unknown>; version: number;
}
export type LeadStatus = 'new' | 'working' | 'nurturing' | 'qualified' | 'unqualified' | 'converted';
export const LEAD_STATUSES: LeadStatus[] = ['new', 'working', 'nurturing', 'qualified', 'unqualified', 'converted'];
export type Rating = 'hot' | 'warm' | 'cold';

export interface Lead extends Base {
  first_name: string; last_name: string; company_name: string; title: string; email: string; phone: string; mobile: string;
  source: string; status: LeadStatus; rating: Rating | null; industry: string; employees: number | null; annual_revenue: Fils | null;
  country: string; city: string; description: string; score: number | null; do_not_call: boolean; email_opt_out: boolean;
  converted_at: string | null; converted_account_id: string | null; converted_contact_id: string | null; converted_opportunity_id: string | null;
}
export interface Account extends Base {
  name: string; parent_id: string | null; type: string; industry: string; employees: number | null; annual_revenue: Fils | null;
  website: string; phone: string; billing_city: string; billing_country: string; trn: string; anonymised_at: string | null;
}
export interface Contact extends Base {
  account_id: string | null; first_name: string; last_name: string; title: string; email: string; phone: string; mobile: string;
  reports_to_id: string | null; do_not_call: boolean; email_opt_out: boolean; anonymised_at: string | null;
}
export interface Opportunity extends Base {
  account_id: string; primary_contact_id: string | null; name: string; stage_id: string; amount: Fils; expected_revenue: Fils; close_date: string; probability: number;
  forecast_category: ForecastCategory; type: string; lead_source: string; next_step: string; is_closed: boolean; is_won: boolean; lost_reason: string;
  last_stage_change_at: string; price_list_id: string | null; synced_quote_id: string | null;
}
export type ForecastCategory = 'pipeline' | 'best_case' | 'commit' | 'closed' | 'omitted';
export interface StageHistory { id: string; company_id: string; opportunity_id: string; from_stage_id: string | null; to_stage_id: string; amount: Fils; close_date: string; at: string; by: string | null }
export interface Product { id: string; company_id: string; sku: string; name_en: string; name_ar: string; family: string; unit_price: Fils; cost: Fils; active: boolean; custom: Record<string, unknown>; created_at: string; updated_at: string; version: number; owner_id: string | null }
export interface PriceList { id: string; company_id: string; name: string; is_default: boolean; active: boolean }
export interface PriceListEntry { id: string; company_id: string; price_list_id: string; product_id: string; unit_price: Fils }
export interface OpportunityLine { id: string; company_id: string; opportunity_id: string; product_id: string | null; description: string; qty: number; unit_price: Fils; discount_bp: number }

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';
export interface Quote extends Base {
  opportunity_id: string; account_id: string; contact_id: string | null; number: string; status: QuoteStatus; expires_on: string;
  discount_bp: number; shipping_fils: Fils; subtotal: Fils; discount_total: Fils; net: Fils; vat: Fils; grand_total: Fils; notes: string; language: 'en' | 'ar' | 'both';
}
export interface QuoteLine { id: string; company_id: string; quote_id: string; product_id: string | null; description: string; qty: number; unit_price: Fils; discount_bp: number; line_net: Fils }

export type ActivityKind = 'task' | 'call' | 'meeting' | 'email';
export type RelatedType = 'lead' | 'account' | 'contact' | 'opportunity' | 'quote';
export interface Activity extends Base { kind: ActivityKind; subject: string; due_date: string | null; done_at: string | null; related_type: RelatedType; related_id: string; description: string; idempotency_key: string | null }
export interface Note { id: string; company_id: string; related_type: RelatedType; related_id: string; body: string; author_id: string; created_at: string; idempotency_key: string | null }
export interface EmailLog { id: string; company_id: string; related_type: RelatedType | null; related_id: string | null; direction: 'in' | 'out'; from_addr: string; to_addr: string; subject: string; body: string; message_id: string; at: string; matched: boolean }
export interface Consent { id: string; company_id: string; subject_type: 'lead' | 'contact'; subject_id: string; purpose: 'service' | 'marketing' | 'analytics'; granted: boolean; proof: string; at: string; withdrawn_at: string | null }
export interface ForecastQuota { id: string; company_id: string; user_id: string; period: string; amount: Fils }
export interface Company { id: string; name: string; trn: string; default_lang: 'en' | 'ar'; settings: { ai_enabled: boolean; email_logging: boolean; commerce_crm_link: boolean } }
export interface AssignmentRule { id: string; company_id: string; position: number; field: 'source' | 'industry' | 'country' | 'city' | '*'; equals: string; owner_ids: string[]; active: boolean }
