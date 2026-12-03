import { Banner, Text } from '@app/ui';
import { MarketingShell, Section, useM } from '@/components/MarketingShell';

/** S99 terms: placeholder until counsel drafts them. */
export default function Terms() {
  const M = useM();
  return (
    <MarketingShell>
      <Section hero title={M({ en: 'Terms (draft)', ar: 'الشروط (مسودة)' })} />
      <Banner tone="warning" body={M({ en: 'Venue and diner terms will be written with UAE counsel before launch. Not in force.', ar: 'ستُكتب شروط المنشآت والزبائن مع مستشار قانوني إماراتي قبل الإطلاق. غير سارية.' })} />
      <Text variant="body" tone="text-muted">{M({ en: 'Key commitments already decided: no fee for guests paying by phone; no preselected tips; staff keep 100% of tips; membership cancellable in one tap with no fee.', ar: 'التزامات تقررت بالفعل: لا رسوم على الضيوف للدفع عبر الهاتف؛ لا إكراميات محددة مسبقًا؛ يحتفظ الموظفون بـ 100% من الإكراميات؛ يمكن إلغاء العضوية بنقرة بدون رسوم.' })}</Text>
    </MarketingShell>
  );
}
