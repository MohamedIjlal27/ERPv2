import { BRAND } from '@/brand';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { westernDigits, isValidYmd } from '@kit/dates';
import { filsToInput, parseAmount } from '@/core/money';
import type { CustomFieldDef } from '@/core/customFields';
import { api, ApiError, type ObjectName, type PageLayout, type Row } from '@/data';
import { applyLayout, pickLayout } from '@/core/layout';
import { useSession } from './session';
import { useI18n, type Pair } from '@/i18n';
import { Banner, Button, Checkbox, PAGE_MAX, Row as HRow, Select, Stack, Text, TextField, useWide } from '@/ui';
import { helpFor } from '@/core/help';
import { OBJ, label as optLabel, type FieldDef } from './crm/config';

/** Loads data and reloads when the data layer changes. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(true); const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    let alive = true; setLoading(true);
    fn().then((d) => { if (alive) { setData(d); setError(null); setLoading(false); } }).catch((e: unknown) => { if (alive) { setError(e instanceof ApiError ? e.code : 'UNKNOWN'); setLoading(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  useEffect(() => api.subscribe(reload), [reload]);
  return { data, error, loading, reload };
}

export function Page({ title, actions, children, narrow }: { title: string; actions?: ReactNode; children: ReactNode; narrow?: boolean }) {
  const wide = useWide();
  useEffect(() => { if (Platform.OS === 'web') document.title = `${title} · ${BRAND.name.en}`; }, [title]);
  return (
    <ScrollView contentContainerStyle={{ padding: wide ? 24 : 16, paddingBottom: 96, alignItems: 'center' }} keyboardShouldPersistTaps="handled">
      <View style={{ width: '100%', maxWidth: narrow ? 760 : PAGE_MAX, gap: 16 }}>
        <HRow justify="space-between" wrap gap={3}><Text variant="h1" style={{ flexShrink: 1 }}>{title}</Text>{actions ? <HRow gap={2} wrap>{actions}</HRow> : null}</HRow>
        {children}
      </View>
    </ScrollView>
  );
}

const ERR: Record<string, Pair> = {
  TOO_MANY_SUBSCRIPTIONS: { en: 'You already get 20 reports by email. Stop one first.', ar: 'تصلك 20 تقريرًا بالبريد بالفعل. أوقف أحدها أولًا.' },
  TOO_MANY_ADDRESSES: { en: 'You can keep up to 10 addresses.', ar: 'يمكنك حفظ 10 عناوين كحد أقصى.' },
  OPEN_ORDERS: { en: 'You still have an order on its way. Try again when it is delivered.', ar: 'لديك طلب قيد التنفيذ. حاول مجددًا بعد تسليمه.' },
  BAD_CODE: { en: 'That code did not work. Ask for a new one.', ar: 'الرمز غير صالح. اطلب رمزًا جديدًا.' },
  TOO_MANY_RULES: { en: 'You have 50 rules already. Delete one first.', ar: 'لديك 50 قاعدة بالفعل. احذف واحدة أولًا.' },
  FILE_TYPE_NOT_ALLOWED: { en: 'That file type is not allowed. Use PDF, PNG, JPEG, WebP, text, CSV, Word or Excel.', ar: 'نوع الملف غير مسموح. استخدم PDF أو PNG أو JPEG أو WebP أو نصًا أو CSV أو Word أو Excel.' },
  FILE_TYPE_MISMATCH: { en: 'The file does not match its type, so it was refused.', ar: 'الملف لا يطابق نوعه فتم رفضه.' },
  TOO_LARGE: { en: 'That file is too large (the limit is 10 MB).', ar: 'الملف كبير جدًا (الحد 10 ميغابايت).' },
  TOO_MANY_FILES: { en: 'This record already has 50 files.', ar: 'لهذا السجل 50 ملفًا بالفعل.' },
  STORAGE_FULL: { en: 'The browser has no room left for demo files.', ar: 'لا توجد مساحة كافية في المتصفح لملفات العرض.' },
  TRN_REQUIRED: { en: 'Add the company tax registration number (TRN) in Admin before issuing a tax invoice.', ar: 'أضف الرقم الضريبي للشركة في الإدارة قبل إصدار فاتورة ضريبية.' },
  ALREADY_INVOICED: { en: 'This quote already has an invoice.', ar: 'لهذا العرض فاتورة بالفعل.' },
  QUOTE_TOTAL_MISMATCH: { en: 'The invoice total does not match the quote, so it was not made.', ar: 'إجمالي الفاتورة لا يطابق عرض السعر، لذلك لم تُنشأ.' },
  NAME_MISMATCH: { en: 'The name does not match the one the sender asked for.', ar: 'الاسم لا يطابق الاسم الذي طلبه المرسل.' },
  ALREADY_SIGNED: { en: 'This has already been signed.', ar: 'تم توقيع هذا بالفعل.' },
  EXPIRED: { en: 'This request has expired. Ask the sender for a new link.', ar: 'انتهت صلاحية هذا الطلب. اطلب رابطا جديدا من المرسل.' },
  RATE_LIMITED: { en: 'Too many tries. Please wait a minute and try again.', ar: 'محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.' },
  INVALID_AMOUNT: { en: 'That amount is more than what is left to refund.', ar: 'هذا المبلغ أكبر من المتبقي للاسترداد.' },
  PROMO_USED: { en: 'You have already used this code the most times it allows.', ar: 'استخدمت هذا الرمز بالحد الأقصى المسموح.' },
  ACCOUNT_CYCLE: { en: 'That would make an account its own parent. Pick a different parent account.', ar: 'سيجعل ذلك الحساب تابعًا لنفسه. اختر حسابًا أعلى آخر.' },
  ROLE_CYCLE: { en: 'That would make the role hierarchy loop.', ar: 'سيؤدي ذلك إلى حلقة في تسلسل الأدوار.' },
  ROLE_IN_USE: { en: 'People still have this role. Move them to another role first.', ar: 'ما زال أشخاص بهذا الدور. انقلهم إلى دور آخر أولًا.' },
  ROLE_HAS_CHILDREN: { en: 'Other roles report to this one. Move them first.', ar: 'أدوار أخرى تتبع هذا الدور. انقلها أولًا.' },
  STAGE_REQUIRED: { en: 'There must always be an open stage, a won stage and a lost stage.', ar: 'يجب دائمًا وجود مرحلة مفتوحة ومرحلة ناجحة ومرحلة خاسرة.' },
  STAGE_IN_USE: { en: 'Deals are still in this stage. Move them first.', ar: 'ما زالت صفقات في هذه المرحلة. انقلها أولًا.' },
  IN_USE: { en: 'This is still in use, so it cannot be deleted.', ar: 'ما زال قيد الاستخدام فلا يمكن حذفه.' },
  SELF_APPROVAL: { en: 'You cannot approve your own design. Ask another administrator.', ar: 'لا يمكنك اعتماد تصميمك. اطلب من مسؤول آخر.' },
  ALREADY_ENROLLED: { en: 'This person is already in that cadence.', ar: 'هذا الشخص موجود بالفعل في هذا التسلسل.' },
  ALREADY_REQUESTED: { en: 'A review was already requested from this customer in the last 30 days.', ar: 'سبق طلب تقييم من هذا العميل خلال 30 يوما.' },
  ALREADY_RATED: { en: 'This has already been rated.', ar: 'تم التقييم بالفعل.' },
  NOT_CONNECTED: { en: 'Connect it first under Integrations.', ar: 'اربطه أولاً من التكاملات.' },
  CONFLICT: { en: 'Someone invited is already in a meeting at that time.', ar: 'أحد المدعوين لديه اجتماع في ذلك الوقت.' },
  LOYALTY_OFF: { en: 'Loyalty is switched off. An administrator can turn it on.', ar: 'الولاء متوقف. يمكن للمسؤول تفعيله.' },
  ALREADY_EARNED: { en: 'Points were already given for that reference.', ar: 'سبق منح النقاط لهذا المرجع.' },
  INSUFFICIENT_POINTS: { en: 'Not enough points for that.', ar: 'النقاط لا تكفي لذلك.' },
  ALREADY_REVERSED: { en: 'That entry was already reversed.', ar: 'سبق عكس هذا القيد.' },
  PACKAGE_EXPIRED: { en: 'That package has expired.', ar: 'انتهت صلاحية هذه الباقة.' },
  NO_SESSIONS_LEFT: { en: 'No sessions are left on that package.', ar: 'لا توجد جلسات متبقية في هذه الباقة.' },
  ALREADY_MEMBER: { en: 'This customer already has an active membership.', ar: 'لدى العميل عضوية نشطة بالفعل.' },
  INSUFFICIENT_CREDIT: { en: 'Not enough wallet credit.', ar: 'رصيد المحفظة لا يكفي.' },
  DUPLICATE_NAME: { en: 'That name is already taken.', ar: 'هذا الاسم مستخدم.' },
  DUPLICATE_CODE: { en: 'That code is already taken.', ar: 'هذا الرمز مستخدم.' },
  NO_WORKING_DAYS: { en: 'Those dates are all weekend or public holidays, so no leave is needed.', ar: 'هذه التواريخ كلها عطلة نهاية أسبوع أو رسمية فلا حاجة لإجازة.' },
  OVERLAP: { en: 'You already have leave on some of those dates.', ar: 'لديك إجازة في بعض هذه التواريخ.' },
  INSUFFICIENT_BALANCE: { en: 'Not enough leave balance for that request.', ar: 'رصيد الإجازة لا يكفي لهذا الطلب.' },
  MANAGER_CYCLE: { en: 'That would make the org chart loop (a person cannot report to someone who reports to them).', ar: 'سيؤدي ذلك إلى حلقة في الهيكل التنظيمي.' },
  INVALID_STATE: { en: 'That is no longer possible because the status has changed.', ar: 'لم يعد ذلك ممكنًا لأن الحالة تغيّرت.' },
  REASON_REQUIRED: { en: 'Please give a reason.', ar: 'يرجى ذكر السبب.' },
  ALREADY_CHECKED_IN: { en: 'You are already checked in.', ar: 'لقد سجلت الحضور بالفعل.' },
  NOT_CHECKED_IN: { en: 'You are not checked in.', ar: 'لم تسجّل الحضور.' },
  CONSENT_REQUIRED: { en: 'Tick that the candidate agreed to us keeping their details.', ar: 'حدد أن المرشح وافق على حفظ بياناته.' },
  DUPLICATE_APPLICATION: { en: 'That candidate already applied for this job.', ar: 'هذا المرشح تقدّم لهذه الوظيفة بالفعل.' },
  USE_HIRE: { en: 'Use the Hire button to move someone to hired.', ar: 'استخدم زر «تعيين» لنقل شخص إلى معيّن.' },
  ALREADY_APPLIED: { en: 'You already applied for this job.', ar: 'لقد تقدمت لهذه الوظيفة من قبل.' },
  LOCKED: { en: 'This is locked and cannot be changed now.', ar: 'هذا مقفل ولا يمكن تغييره الآن.' },
  NOT_A_LEAVER: { en: 'Only people who have left can be anonymised.', ar: 'يمكن إخفاء هوية من غادروا فقط.' },
  RETENTION_NOT_REACHED: { en: 'The retention period has not passed yet.', ar: 'لم تنقضِ فترة الاحتفاظ بعد.' },

  FORBIDDEN: { en: 'You do not have permission to do that.', ar: 'ليست لديك صلاحية لتنفيذ ذلك.' }, FORBIDDEN_FIELD: { en: 'You cannot change a field you have no access to.', ar: 'لا يمكنك تغيير حقل ليس لديك صلاحية عليه.' },
  FORBIDDEN_OWNER: { en: 'You cannot assign records to that person.', ar: 'لا يمكنك إسناد السجلات إلى هذا الشخص.' }, NOT_FOUND: { en: 'That record was not found, or you cannot see it.', ar: 'السجل غير موجود أو لا يمكنك رؤيته.' },
  TICKET_CLOSED: { en: 'This ticket is closed. Reopen it to reply.', ar: 'هذه التذكرة مغلقة. أعد فتحها للرد.' },
  STALE_VERSION: { en: 'Someone else changed this record. Reload it and try again.', ar: 'قام شخص آخر بتغيير هذا السجل. أعد تحميله وحاول مجددًا.' }, ALREADY_CONVERTED: { en: 'This lead was already converted.', ar: 'تم تحويل هذا العميل المحتمل مسبقًا.' },
  MISSING_COMPANY: { en: 'Add a company name, or pick an existing account.', ar: 'أضف اسم الشركة أو اختر حسابًا موجودًا.' }, MISSING_LAST_NAME: { en: 'The lead needs a last name.', ar: 'يحتاج العميل المحتمل إلى اسم عائلة.' },
  OPPORTUNITY_NAME_REQUIRED: { en: 'Name the opportunity.', ar: 'سمِّ الفرصة.' }, LOST_REASON_REQUIRED: { en: 'Say why the deal was lost.', ar: 'اذكر سبب خسارة الصفقة.' },
  APPROVAL_REQUIRED: { en: 'This quote needs approval before it can be sent. Ask for approval first.', ar: 'يحتاج عرض السعر هذا إلى موافقة قبل إرساله. اطلب الموافقة أولا.' }, APPROVAL_PENDING: { en: 'This quote is waiting for approval and cannot be changed. Recall the request to edit it.', ar: 'عرض السعر بانتظار الموافقة ولا يمكن تغييره. اسحب الطلب لتعديله.' }, APPROVAL_NOT_NEEDED: { en: 'This quote does not need approval.', ar: 'عرض السعر هذا لا يحتاج إلى موافقة.' }, NOTE_REQUIRED: { en: 'Give a reason when you reject.', ar: 'اذكر السبب عند الرفض.' },
  SLOT_UNAVAILABLE: { en: 'That time was just taken. Pick another time.', ar: 'تم حجز هذا الوقت للتو. اختر وقتا آخر.' }, CUTOFF_PASSED: { en: 'It is too close to the appointment to change it online. Please call us.', ar: 'الموعد قريب جدا للتغيير عبر الإنترنت. يرجى الاتصال بنا.' }, OFFER_GONE: { en: 'Sorry, this time was taken or the offer expired.', ar: 'عذرا، تم أخذ هذا الوقت أو انتهى العرض.' }, ALREADY_ACCEPTED: { en: 'This offer was already accepted.', ar: 'تم قبول هذا العرض بالفعل.' }, TOO_EARLY: { en: 'Too early: wait until the grace period after the start time has passed.', ar: 'مبكر جدا: انتظر حتى تنتهي فترة السماح بعد وقت البدء.' }, TOO_MANY: { en: 'Too many open requests for these details.', ar: 'طلبات مفتوحة كثيرة لهذه البيانات.' },
  OFF_BRAND: { en: 'This brand kit only allows its own colours and fonts. Use the kit palette.', ar: 'تسمح هوية العلامة بألوانها وخطوطها فقط. استخدم ألوان الهوية.' }, LOCKED_ZONE: { en: 'Part of this design is locked by the template and cannot be changed or removed.', ar: 'جزء من هذا التصميم مقفل بواسطة القالب ولا يمكن تغييره أو حذفه.' }, NO_EDITABLE_ZONE: { en: 'A template needs at least one editable zone. Mark an element as editable first.', ar: 'يحتاج القالب إلى منطقة قابلة للتعديل واحدة على الأقل. حدد عنصرا كقابل للتعديل أولا.' },
  QUOTE_LOCKED: { en: 'A sent or accepted quote cannot be edited.', ar: 'لا يمكن تعديل عرض سعر أُرسل أو قُبل.' }, NO_LINES: { en: 'Add at least one line.', ar: 'أضف بندًا واحدًا على الأقل.' },
  BAD_QTY: { en: 'Quantity must be a whole number from 1.', ar: 'يجب أن تكون الكمية رقمًا صحيحًا من 1.' }, BAD_PRICE: { en: 'Check the prices.', ar: 'تحقق من الأسعار.' }, BAD_DISCOUNT: { en: 'Discounts must be between 0% and 100%.', ar: 'يجب أن يكون الخصم بين 0% و100%.' },
  BAD_TRANSITION: { en: 'That status change is not allowed.', ar: 'تغيير الحالة هذا غير مسموح.' }, AI_DISABLED: { en: 'AI suggestions are off. An administrator can turn them on in Settings.', ar: 'اقتراحات الذكاء الاصطناعي متوقفة. يمكن للمسؤول تفعيلها من الإعدادات.' },
  PROOF_REQUIRED: { en: 'Say how consent was given.', ar: 'اذكر كيف تم الحصول على الموافقة.' }, FIELD_IN_USE: { en: 'Records already use this field.', ar: 'هناك سجلات تستخدم هذا الحقل.' },
  EMPTY_FILE: { en: 'The file has no rows.', ar: 'الملف لا يحتوي على صفوف.' }, INVALID_PERIOD: { en: 'Choose a valid period.', ar: 'اختر فترة صحيحة.' },
  FIELD_NOT_ALLOWED: { en: 'You cannot use a field you have no access to.', ar: 'لا يمكنك استخدام حقل ليس لديك صلاحية عليه.' }, UNKNOWN_FIELD: { en: 'That field is not available.', ar: 'هذا الحقل غير متاح.' },
};
const CUSTOM: Record<string, Pair> = { REQUIRED: { en: 'is required', ar: 'مطلوب' }, TYPE: { en: 'has the wrong type', ar: 'نوعه غير صحيح' }, NOT_IN_OPTIONS: { en: 'is not one of the choices', ar: 'ليس من الخيارات' }, BAD_DATE: { en: 'is not a valid date', ar: 'ليس تاريخًا صحيحًا' }, TOO_LONG: { en: 'is too long', ar: 'طويل جدًا' }, UNKNOWN_FIELD: { en: 'is unknown', ar: 'غير معروف' }, NEGATIVE: { en: 'cannot be negative', ar: 'لا يمكن أن يكون سالبًا' } };
export function useErrorText() {
  const { L } = useI18n();
  return (e: unknown): string => {
    if (!(e instanceof ApiError)) return L({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' });
    if (e.code === 'INVALID_INPUT' && e.detail) {
      return e.detail.split(',').map((d) => { const [k, c] = d.split(':'); return c && CUSTOM[c] ? `${k} ${L(CUSTOM[c]!)}` : d.startsWith('protected:') ? L({ en: 'That field cannot be edited directly.', ar: 'لا يمكن تعديل هذا الحقل مباشرة.' }) : `${L({ en: 'Check', ar: 'تحقق من' })} ${d}`; }).join('. ');
    }
    return ERR[e.code] ? L(ERR[e.code]!) : `${L({ en: 'Could not complete that', ar: 'تعذّر إتمام ذلك' })} (${e.code})`;
  };
}

/** Names for ids, loaded once per screen. */
export function useLookups() {
  const { data } = useLoad(async () => {
    const [accounts, contacts, users, stages, products] = await Promise.all([api.list('account').catch(() => []), api.list('contact').catch(() => []), api.users(), api.stages(), api.list('product').catch(() => [])]);
    return { accounts, contacts, users, stages, products };
  }, []);
  return useMemo(() => {
    const d = data ?? { accounts: [], contacts: [], users: [], stages: [], products: [] };
    return { ...d, loaded: !!data, account: (id: unknown) => (d.accounts.find((a) => a.id === id)?.name as string | undefined) ?? '', contact: (id: unknown) => { const c = d.contacts.find((x) => x.id === id); return c ? [c.first_name, c.last_name].filter(Boolean).join(' ') : ''; }, user: (id: unknown) => d.users.find((u) => u.id === id)?.name ?? '', stage: (id: unknown) => d.stages.find((s) => s.id === id) };
  }, [data]);
}
export type Lookups = ReturnType<typeof useLookups>;

export function download(filename: string, text: string, type = 'text/csv;charset=utf-8') {
  if (Platform.OS !== 'web') return;
  const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------- generic form
export type FormValues = Record<string, string | boolean>;
const toForm = (fields: FieldDef[], row?: Row | null): FormValues => Object.fromEntries(fields.map((f) => { const v = row?.[f.key]; return [f.key, f.type === 'checkbox' ? v === true : f.type === 'money' ? (typeof v === 'number' ? filsToInput(v) : '') : v === null || v === undefined ? '' : String(v)]; }));
/** Turns what the person typed into the values the API takes. Returns the first problem as a field error instead of sending bad data. */
export function fromForm(fields: FieldDef[], values: FormValues, L: (p: Pair) => string, only?: string[]): { out: Record<string, unknown>; errors: Record<string, string> } {
  const out: Record<string, unknown> = {}; const errors: Record<string, string> = {};
  for (const f of fields) {
    if (only && !only.includes(f.key)) continue;
    const raw = values[f.key]; const s = typeof raw === 'string' ? raw.trim() : '';
    if (f.type === 'checkbox') { out[f.key] = raw === true; continue; }
    if (!s) { if (f.required) errors[f.key] = L({ en: 'Required', ar: 'مطلوب' }); else if (only) out[f.key] = f.type === 'number' || f.type === 'money' || f.type === 'date' || f.type === 'lookup' ? null : ''; continue; }
    if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) { errors[f.key] = L({ en: 'Enter a valid email', ar: 'أدخل بريدًا إلكترونيًا صحيحًا' }); continue; }
    if (f.type === 'money') { const m = parseAmount(s); if (m === null) errors[f.key] = L({ en: 'Enter an amount like 1,250.50', ar: 'أدخل مبلغًا مثل 1,250.50' }); else out[f.key] = m; continue; }
    if (f.type === 'number') { const n = Number(westernDigits(s).replace(/,/g, '')); if (!Number.isInteger(n) || n < 0) errors[f.key] = L({ en: 'Enter a whole number', ar: 'أدخل رقمًا صحيحًا' }); else out[f.key] = n; continue; }
    if (f.type === 'date') { const d = westernDigits(s); if (!isValidYmd(d)) errors[f.key] = L({ en: 'Use the form 2027-01-31', ar: 'استخدم الصيغة 2027-01-31' }); else out[f.key] = d; continue; }
    out[f.key] = s;
  }
  return { out, errors };
}
/** the built-in fields of a CRM object, arranged by the page layout that applies to this person (their role's, else the default) */
export function useLayoutFields(object: ObjectName): FieldDef[] {
  const { session } = useSession(); const layouts = useLoad(() => api.layouts().catch(() => [] as PageLayout[]), []);
  return useMemo(() => applyLayout(OBJ[object].fields, pickLayout(layouts.data ?? [], object, session?.user.role_id ?? null)), [object, layouts.data, session?.user.role_id]);
}
export function RecordForm({ fields, customDefs, initial, lookups, onSubmit, onCancel, submitLabel, serverError, busy, lockKeys }: {
  fields: FieldDef[]; customDefs: CustomFieldDef[]; initial?: Row | null; lookups: Lookups; onSubmit: (changes: Record<string, unknown>, custom: Record<string, unknown>) => void; onCancel?: () => void; submitLabel: string; serverError?: string | null; busy?: boolean; lockKeys?: string[];
}) {
  const { L, locale } = useI18n(); const wide = useWide(900);
  const [v, setV] = useState<FormValues>(() => toForm(fields, initial));
  const [cv, setCv] = useState<Record<string, string | boolean>>(() => Object.fromEntries(customDefs.map((d) => { const x = initial?.custom?.[d.key]; return [d.key, d.type === 'checkbox' ? x === true : x === undefined || x === null ? '' : d.type === 'currency' && typeof x === 'number' ? filsToInput(x) : String(x)]; })));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const set = (k: string, val: string | boolean) => setV((x) => ({ ...x, [k]: val }));
  const submit = () => {
    const r = fromForm(fields.filter((f) => !lockKeys?.includes(f.key)), v, L, initial ? fields.filter((f) => !lockKeys?.includes(f.key)).map((f) => f.key) : undefined);
    const custom: Record<string, unknown> = {}; const ce: Record<string, string> = {};
    for (const d of customDefs) {
      const raw = cv[d.key]; const s = typeof raw === 'string' ? raw.trim() : '';
      if (d.type === 'checkbox') { custom[d.key] = raw === true; continue; }
      if (!s) { if (d.required) ce[d.key] = L({ en: 'Required', ar: 'مطلوب' }); else if (initial && d.key in (initial.custom ?? {})) custom[d.key] = null; continue; }
      if (d.type === 'number') { const n = Number(westernDigits(s)); if (!Number.isFinite(n)) ce[d.key] = L({ en: 'Enter a number', ar: 'أدخل رقمًا' }); else custom[d.key] = n; }
      else if (d.type === 'currency') { const m = parseAmount(s); if (m === null) ce[d.key] = L({ en: 'Enter an amount', ar: 'أدخل مبلغًا' }); else custom[d.key] = m; }
      else if (d.type === 'date') { const x = westernDigits(s); if (!isValidYmd(x)) ce[d.key] = L({ en: 'Use the form 2027-01-31', ar: 'استخدم الصيغة 2027-01-31' }); else custom[d.key] = x; }
      else custom[d.key] = s;
    }
    const all = { ...r.errors, ...Object.fromEntries(Object.entries(ce).map(([k, m]) => [`custom.${k}`, m])) };
    setErrs(all);
    if (Object.keys(all).length) return;
    onSubmit(r.out, custom);
  };
  const lookupOptions = (f: FieldDef) => {
    const none = { value: '', label: '' };
    if (f.lookup === 'account') return [none, ...lookups.accounts.map((a) => ({ value: a.id, label: String(a.name) }))];
    if (f.lookup === 'contact') return [none, ...lookups.contacts.map((c) => ({ value: c.id, label: [c.first_name, c.last_name].filter(Boolean).join(' ') }))];
    if (f.lookup === 'user') return lookups.users.map((u) => ({ value: u.id, label: u.name }));
    return [none];
  };
  const cell = (child: ReactNode, key: string) => <View key={key} style={{ flexBasis: wide ? '48%' : '100%', flexGrow: 1 }}>{child}</View>;
  return (
    <Stack gap={4}>
      {serverError ? <Banner tone="danger" body={serverError} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        {fields.map((f) => {
          const heading = f.heading ? <View key={`h-${f.key}`} style={{ flexBasis: '100%' }}><Text variant="h3" level={3}>{L(f.heading)}</Text></View> : null;
          const el = (() => {
          const readOnly = !!lockKeys?.includes(f.key) || (!!initial && !!f.readOnlyOnEdit);
          const lab = L(f.label); const err = errs[f.key]; const hp = helpFor(f.key); const hint = hp ? L(hp) : undefined;
          if (f.type === 'checkbox') return cell(<Checkbox label={lab} checked={v[f.key] === true} onChange={(x) => set(f.key, x)} disabled={readOnly} hint={hint} />, f.key);
          if (f.type === 'select') return cell(<Select label={lab} value={String(v[f.key] ?? '')} onChange={(x) => set(f.key, x)} options={f.options!.map((o) => ({ value: o.value, label: L(o.label) }))} placeholder="" error={err} disabled={readOnly} hint={hint} />, f.key);
          if (f.type === 'lookup') return cell(<Select label={lab} value={String(v[f.key] ?? '')} onChange={(x) => set(f.key, x)} options={lookupOptions(f)} error={err} disabled={readOnly} />, f.key);
          return cell(<TextField label={lab} value={String(v[f.key] ?? '')} onChangeText={(x) => set(f.key, x)} error={err} hint={hint} multiline={f.type === 'textarea'} inputMode={f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : f.type === 'money' ? 'decimal' : f.type === 'number' ? 'numeric' : 'text'} ltr={f.ltr || f.type === 'date' || f.type === 'money' || f.type === 'number'} required={f.required} readOnly={readOnly} placeholder={f.type === 'date' ? '2027-01-31' : undefined} />, f.key);
        })(); return heading ? [heading, el] : el;
        })}
        {customDefs.map((d) => {
          const lab = locale === 'ar' ? d.label.ar : d.label.en; const err = errs[`custom.${d.key}`];
          if (d.type === 'checkbox') return cell(<Checkbox label={lab} checked={cv[d.key] === true} onChange={(x) => setCv((s) => ({ ...s, [d.key]: x }))} />, `c-${d.key}`);
          if (d.type === 'picklist') return cell(<Select label={lab} value={String(cv[d.key] ?? '')} onChange={(x) => setCv((s) => ({ ...s, [d.key]: x }))} options={(d.options ?? []).map((x) => ({ value: x, label: x }))} placeholder="" error={err} />, `c-${d.key}`);
          return cell(<TextField label={lab} value={String(cv[d.key] ?? '')} onChangeText={(x) => setCv((s) => ({ ...s, [d.key]: x }))} error={err} required={d.required} ltr={d.type !== 'text' && d.type !== 'lookup'} inputMode={d.type === 'currency' ? 'decimal' : d.type === 'number' ? 'decimal' : 'text'} />, `c-${d.key}`);
        })}
      </View>
      <HRow gap={2} wrap>{<Button label={submitLabel} onPress={submit} loading={busy} />}{onCancel ? <Button label={L({ en: 'Cancel', ar: 'إلغاء' })} variant="ghost" onPress={onCancel} /> : null}</HRow>
    </Stack>
  );
}

export const display = (f: FieldDef, row: Record<string, unknown>, L: (p: Pair) => string, money: (n: number) => string, lk: Lookups): string => {
  const v = row[f.key];
  if (!(f.key in row)) return L({ en: 'No access', ar: 'لا صلاحية' });
  if (v === null || v === undefined || v === '') return '–';
  if (f.type === 'money') return money(v as number);
  if (f.type === 'checkbox') return v ? L({ en: 'Yes', ar: 'نعم' }) : L({ en: 'No', ar: 'لا' });
  if (f.type === 'select') return optLabel(f.options, v, L);
  if (f.type === 'lookup') return f.lookup === 'account' ? lk.account(v) : f.lookup === 'contact' ? lk.contact(v) : lk.user(v);
  return String(v);
};
export const ownerOf = OBJ;
