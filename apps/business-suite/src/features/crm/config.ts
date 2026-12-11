import type { Pair } from '@/i18n';
import type { ObjectName } from '@/data';

export type FieldType = 'text' | 'email' | 'phone' | 'number' | 'money' | 'date' | 'select' | 'lookup' | 'checkbox' | 'textarea';
export interface FieldDef { key: string; label: Pair; type: FieldType; options?: { value: string; label: Pair }[]; lookup?: 'account' | 'contact' | 'user' | 'opportunity' | 'product'; required?: boolean; ltr?: boolean; readOnlyOnEdit?: boolean; /** a section heading shown above this field (from a page layout) */ heading?: Pair }
const o = (...v: [string, string, string][]) => v.map(([value, en, ar]) => ({ value, label: { en, ar } }));
export const SOURCES = o(['web', 'Website', 'الموقع'], ['referral', 'Referral', 'توصية'], ['event', 'Event', 'فعالية'], ['list', 'Purchased list', 'قائمة'], ['partner', 'Partner', 'شريك'], ['other', 'Other', 'أخرى']);
export const STATUSES = o(['new', 'New', 'جديد'], ['working', 'Working', 'قيد المتابعة'], ['nurturing', 'Nurturing', 'رعاية'], ['qualified', 'Qualified', 'مؤهل'], ['unqualified', 'Unqualified', 'غير مؤهل'], ['converted', 'Converted', 'تم التحويل']);
const RATING = o(['hot', 'Hot', 'ساخن'], ['warm', 'Warm', 'دافئ'], ['cold', 'Cold', 'بارد']);
export const KINDS = o(['task', 'Task', 'مهمة'], ['call', 'Call', 'مكالمة'], ['meeting', 'Meeting', 'اجتماع'], ['email', 'Email', 'بريد']);
const ACC_TYPE = o(['customer', 'Customer', 'عميل'], ['prospect', 'Prospect', 'محتمل'], ['partner', 'Partner', 'شريك']);
export const CITIES = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras Al Khaimah', 'Fujairah', 'Umm Al Quwain', 'Al Ain'];

export interface ObjectConfig { label: Pair; plural: Pair; route: string; fields: FieldDef[]; title: (r: Record<string, unknown>) => string; searchKeys: string[] }
const t = (k: string, en: string, ar: string, type: FieldType = 'text', extra: Partial<FieldDef> = {}): FieldDef => ({ key: k, label: { en, ar }, type, ...extra });
const cityField = t('city', 'City', 'المدينة');

export const OBJ: Record<ObjectName, ObjectConfig> = {
  lead: {
    label: { en: 'Lead', ar: 'عميل محتمل' }, plural: { en: 'Leads', ar: 'العملاء المحتملون' }, route: '/crm/leads',
    title: (r) => [r.first_name, r.last_name].filter(Boolean).join(' ') || String(r.company_name ?? ''), searchKeys: ['first_name', 'last_name', 'company_name', 'email', 'mobile', 'phone'],
    fields: [t('first_name', 'First name', 'الاسم الأول'), t('last_name', 'Last name', 'اسم العائلة', 'text', { required: true }), t('company_name', 'Company', 'الشركة'), t('title', 'Job title', 'المسمى الوظيفي'),
      t('email', 'Email', 'البريد الإلكتروني', 'email', { ltr: true }), t('mobile', 'Mobile', 'الجوال', 'phone', { ltr: true }), t('phone', 'Phone', 'الهاتف', 'phone', { ltr: true }),
      { key: 'source', label: { en: 'Source', ar: 'المصدر' }, type: 'select', options: SOURCES }, { key: 'status', label: { en: 'Status', ar: 'الحالة' }, type: 'select', options: STATUSES.filter((s) => s.value !== 'converted') },
      { key: 'rating', label: { en: 'Rating', ar: 'التقييم' }, type: 'select', options: RATING }, t('industry', 'Industry', 'القطاع'), t('employees', 'Employees', 'عدد الموظفين', 'number'), t('annual_revenue', 'Annual revenue (AED)', 'الإيرادات السنوية (درهم)', 'money'),
      cityField, t('description', 'Notes', 'ملاحظات', 'textarea'), t('do_not_call', 'Do not call', 'عدم الاتصال', 'checkbox'), t('email_opt_out', 'Opted out of email', 'إلغاء الاشتراك بالبريد', 'checkbox')],
  },
  account: {
    label: { en: 'Account', ar: 'حساب' }, plural: { en: 'Accounts', ar: 'الحسابات' }, route: '/crm/accounts', title: (r) => String(r.name ?? ''), searchKeys: ['name', 'industry', 'billing_city', 'website'],
    fields: [t('name', 'Account name', 'اسم الحساب', 'text', { required: true }), { key: 'parent_id', label: { en: 'Parent account', ar: 'الحساب الأعلى' }, type: 'lookup', lookup: 'account' }, { key: 'type', label: { en: 'Type', ar: 'النوع' }, type: 'select', options: ACC_TYPE }, t('industry', 'Industry', 'القطاع'), t('employees', 'Employees', 'عدد الموظفين', 'number'),
      t('annual_revenue', 'Annual revenue (AED)', 'الإيرادات السنوية (درهم)', 'money'), t('website', 'Website', 'الموقع', 'text', { ltr: true }), t('phone', 'Phone', 'الهاتف', 'phone', { ltr: true }), t('billing_city', 'City', 'المدينة'),
      t('trn', 'Tax registration number (15 digits)', 'الرقم الضريبي (15 رقمًا)', 'text', { ltr: true })],
  },
  contact: {
    label: { en: 'Contact', ar: 'جهة اتصال' }, plural: { en: 'Contacts', ar: 'جهات الاتصال' }, route: '/crm/contacts', title: (r) => [r.first_name, r.last_name].filter(Boolean).join(' '), searchKeys: ['first_name', 'last_name', 'email', 'mobile', 'title'],
    fields: [t('first_name', 'First name', 'الاسم الأول'), t('last_name', 'Last name', 'اسم العائلة', 'text', { required: true }), { key: 'account_id', label: { en: 'Account', ar: 'الحساب' }, type: 'lookup', lookup: 'account' }, t('title', 'Job title', 'المسمى الوظيفي'),
      t('email', 'Email', 'البريد الإلكتروني', 'email', { ltr: true }), t('mobile', 'Mobile', 'الجوال', 'phone', { ltr: true }), t('phone', 'Phone', 'الهاتف', 'phone', { ltr: true }),
      t('do_not_call', 'Do not call', 'عدم الاتصال', 'checkbox'), t('email_opt_out', 'Opted out of email', 'إلغاء الاشتراك بالبريد', 'checkbox')],
  },
  opportunity: {
    label: { en: 'Opportunity', ar: 'فرصة' }, plural: { en: 'Opportunities', ar: 'الفرص' }, route: '/crm/opportunities', title: (r) => String(r.name ?? ''), searchKeys: ['name', 'next_step', 'lead_source'],
    fields: [t('name', 'Opportunity name', 'اسم الفرصة', 'text', { required: true }), { key: 'account_id', label: { en: 'Account', ar: 'الحساب' }, type: 'lookup', lookup: 'account', required: true, readOnlyOnEdit: true }, { key: 'primary_contact_id', label: { en: 'Main contact', ar: 'جهة الاتصال الرئيسية' }, type: 'lookup', lookup: 'contact' },
      t('amount', 'Amount (AED, excl. VAT)', 'المبلغ (درهم، بدون ضريبة)', 'money'), t('close_date', 'Expected close date', 'تاريخ الإغلاق المتوقع', 'date', { required: true }), { key: 'type', label: { en: 'Type', ar: 'النوع' }, type: 'select', options: o(['new', 'New business', 'عمل جديد'], ['renewal', 'Renewal', 'تجديد'], ['upsell', 'Upsell', 'بيع إضافي']) },
      { key: 'lead_source', label: { en: 'Source', ar: 'المصدر' }, type: 'select', options: SOURCES }, t('next_step', 'Next step', 'الخطوة التالية')],
  },
  quote: { label: { en: 'Quote', ar: 'عرض سعر' }, plural: { en: 'Quotes', ar: 'عروض الأسعار' }, route: '/crm/quotes', title: (r) => String(r.number ?? ''), searchKeys: ['number', 'status'], fields: [] },
  product: {
    label: { en: 'Product', ar: 'منتج' }, plural: { en: 'Products', ar: 'المنتجات' }, route: '/crm/products', title: (r) => String(r.name_en ?? ''), searchKeys: ['sku', 'name_en', 'name_ar', 'family'],
    fields: [t('sku', 'SKU', 'رمز المنتج', 'text', { required: true, ltr: true }), t('name_en', 'Name (English)', 'الاسم (إنجليزي)', 'text', { required: true }), t('name_ar', 'Name (Arabic)', 'الاسم (عربي)'), t('family', 'Family', 'الفئة'),
      t('unit_price', 'Price (AED, excl. VAT)', 'السعر (درهم، بدون ضريبة)', 'money'), t('cost', 'Cost (AED)', 'التكلفة (درهم)', 'money'), t('active', 'Active', 'نشط', 'checkbox')],
  },
  activity: {
    label: { en: 'Activity', ar: 'نشاط' }, plural: { en: 'Activities', ar: 'الأنشطة' }, route: '/crm/activities', title: (r) => String(r.subject ?? ''), searchKeys: ['subject', 'kind'],
    fields: [{ key: 'kind', label: { en: 'Type', ar: 'النوع' }, type: 'select', options: KINDS }, t('subject', 'Subject', 'الموضوع', 'text', { required: true }), t('due_date', 'Due date', 'تاريخ الاستحقاق', 'date'), t('description', 'Details', 'التفاصيل', 'textarea')],
  },
};
export const label = (opts: { value: string; label: Pair }[] | undefined, v: unknown, L: (p: Pair) => string): string => { const f = opts?.find((x) => x.value === v); return f ? L(f.label) : String(v ?? ''); };
