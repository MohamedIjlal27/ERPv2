import type { Pair } from '@/i18n';

/** Plain-language help for fields, shown under the field in every record form. Keyed by field name; add a line here and every form that has that field shows it. */
export const FIELD_HELP: Record<string, Pair> = {
  last_name: { en: 'Required. Use the family name; for a business with no named person, write the company name.', ar: 'مطلوب. اكتب اسم العائلة؛ وإن لم يكن هناك شخص محدد فاكتب اسم الشركة.' },
  company_name: { en: 'The business this person works for. It becomes the account when you convert the lead.', ar: 'الشركة التي يعمل بها الشخص. تصبح حسابًا عند تحويل العميل المحتمل.' },
  email: { en: 'Used for emails and to spot duplicates. Leave blank if unknown.', ar: 'يُستخدم للرسائل ولاكتشاف التكرار. اتركه فارغًا إن لم يكن معروفًا.' },
  mobile: { en: 'With the country code, for example +971 50 123 4567. Used for call and WhatsApp buttons.', ar: 'مع رمز الدولة مثل ‎+971 50 123 4567‎. يُستخدم لأزرار الاتصال والواتساب.' },
  phone: { en: 'A landline or office number. Spaces and dashes are fine.', ar: 'رقم ثابت أو رقم المكتب. المسافات والشرطات مقبولة.' },
  source: { en: 'Where this person first came from. It feeds the lead source report.', ar: 'من أين جاء هذا الشخص أول مرة. يغذي تقرير مصادر العملاء.' },
  status: { en: 'Where the lead is in your follow-up. Converted leads cannot be set back here.', ar: 'مرحلة متابعة العميل المحتمل. لا يمكن إعادة العملاء المحوّلين من هنا.' },
  rating: { en: 'Your own feeling about how likely this is to become a customer.', ar: 'تقديرك لمدى احتمال أن يصبح عميلًا.' },
  annual_revenue: { en: 'In dirhams, a rough figure is fine. Used to size accounts.', ar: 'بالدرهم، ويكفي رقم تقريبي. يُستخدم لتقدير حجم الحساب.' },
  do_not_call: { en: 'Tick if the person asked not to be phoned. Call buttons are then switched off.', ar: 'حدد إن طلب الشخص عدم الاتصال به. تُعطَّل أزرار الاتصال عندها.' },
  email_opt_out: { en: 'Tick if the person asked not to get emails. Campaigns skip them.', ar: 'حدد إن طلب الشخص عدم استلام رسائل البريد. تتخطاه الحملات.' },
  trn: { en: 'The 15-digit UAE tax registration number from the tax certificate. It appears on tax invoices.', ar: 'الرقم الضريبي المكوّن من 15 رقمًا من الشهادة الضريبية. يظهر في الفواتير الضريبية.' },
  website: { en: 'The company site, for example example.ae', ar: 'موقع الشركة مثل example.ae' },
  amount: { en: 'The expected deal value in dirhams before VAT.', ar: 'القيمة المتوقعة للصفقة بالدرهم قبل ضريبة القيمة المضافة.' },
  close_date: { en: 'When you expect to win or lose it. It places the deal in the forecast month.', ar: 'متى تتوقع كسبها أو خسارتها. تحدد شهر التوقعات.' },
  probability: { en: 'Percent chance of winning. It follows the stage unless you change it.', ar: 'نسبة احتمال الفوز. تتبع المرحلة ما لم تغيّرها.' },
  description: { en: 'Free notes. Everyone who can see the record can read them.', ar: 'ملاحظات حرة. يقرؤها كل من يرى السجل.' },
};
export const helpFor = (key: string, custom?: Pair): Pair | undefined => custom ?? FIELD_HELP[key];
