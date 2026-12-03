import { Banner, Stack, Text } from '@app/ui';
import { MarketingShell, Section, useM } from '@/components/MarketingShell';

/** S99 privacy notice: DRAFT outline only. Needs review by UAE counsel (PDPL) before launch. */
export default function Privacy() {
  const M = useM();
  const items = [
    { en: 'Guests paying a bill: we process the amount, table, time and the payment result from our payment partner. We never see full card numbers.', ar: 'الضيوف الذين يدفعون فاتورة: نعالج المبلغ والطاولة والوقت ونتيجة الدفع من شريك الدفع. لا نطّلع على أرقام البطاقات كاملة.' },
    { en: 'Receipts by email: only if you type an email, only to send that receipt.', ar: 'الإيصالات بالبريد الإلكتروني: فقط إذا أدخلت بريدك، ولإرسال ذلك الإيصال فقط.' },
    { en: 'Members: name, mobile number, membership, points and payments at partner venues, with your consent per purpose. Change choices or delete your account in the app.', ar: 'الأعضاء: الاسم ورقم الجوال والعضوية والنقاط والمدفوعات لدى الشركاء، بموافقتك لكل غرض. غيّر اختياراتك أو احذف حسابك من التطبيق.' },
    { en: 'Venues see their own payments and tips. They see a member’s name only if the member agreed to share visits.', ar: 'ترى المنشآت مدفوعاتها وإكرامياتها فقط. ولا ترى اسم العضو إلا إذا وافق على مشاركة زياراته.' },
  ];
  return (
    <MarketingShell>
      <Section hero title={M({ en: 'Privacy notice (draft)', ar: 'إشعار الخصوصية (مسودة)' })} />
      <Banner tone="warning" body={M({ en: 'Draft for legal review under the UAE Personal Data Protection Law. Not in force.', ar: 'مسودة للمراجعة القانونية وفق قانون حماية البيانات الشخصية الإماراتي. غير سارية.' })} />
      <Stack gap={3}>{items.map((i, k) => <Text key={k} variant="body">{`• ${M(i)}`}</Text>)}</Stack>
    </MarketingShell>
  );
}
