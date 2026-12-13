import type { Provider } from '@/data/growthTypes';

/** The connections an administrator can switch on. All are stand-ins until real accounts are linked. */
export const PROVIDERS: { id: Provider; en: string; ar: string; hint: { en: string; ar: string } }[] = [
  { id: 'sms', en: 'SMS', ar: 'الرسائل النصية', hint: { en: 'Send text messages to leads and contacts.', ar: 'أرسل رسائل نصية إلى العملاء وجهات الاتصال.' } },
  { id: 'whatsapp', en: 'WhatsApp Business', ar: 'واتساب للأعمال', hint: { en: 'Receive and answer chats in the inbox.', ar: 'استقبل المحادثات وردّ عليها من الصندوق.' } },
  { id: 'email', en: 'Email', ar: 'البريد الإلكتروني', hint: { en: 'Log and send email from records.', ar: 'سجّل وأرسل البريد من السجلات.' } },
  { id: 'calendar', en: 'Calendar', ar: 'التقويم', hint: { en: 'Show meetings and bookings in your calendar.', ar: 'اعرض الاجتماعات والحجوزات في تقويمك.' } },
  { id: 'payments', en: 'Payments', ar: 'المدفوعات', hint: { en: 'Take card payments on invoices and the shop.', ar: 'استلم مدفوعات البطاقات على الفواتير والمتجر.' } },
  { id: 'slack', en: 'Team chat app', ar: 'تطبيق دردشة الفريق', hint: { en: 'Post alerts to a team channel.', ar: 'انشر التنبيهات في قناة الفريق.' } },
  { id: 'accounting', en: 'Accounting', ar: 'المحاسبة', hint: { en: 'Send invoices and payments to your books.', ar: 'أرسل الفواتير والمدفوعات إلى دفاترك.' } },
  { id: 'ads', en: 'Ad platforms', ar: 'منصات الإعلانات', hint: { en: 'Bring leads from ad forms.', ar: 'اجلب العملاء من نماذج الإعلانات.' } },
];

/** What an assistant (MCP) client can do with a key. Read-only on purpose. */
export const MCP_TOOLS = [
  { name: 'list_leads', scope: 'read_leads', en: 'List the newest 100 leads', ar: 'اعرض أحدث 100 عميل محتمل' },
  { name: 'list_contacts', scope: 'read_contacts', en: 'List the newest 100 contacts', ar: 'اعرض أحدث 100 جهة اتصال' },
] as const;
