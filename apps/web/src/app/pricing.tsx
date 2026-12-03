import { View } from 'react-native';
import { Link } from 'expo-router';
import { Check } from 'lucide-react-native';
import { Banner, Button, Row, Stack, Text, radius, space, useTheme } from '@app/ui';
import { CtaBand, MarketingShell, Section, useM } from '@/components/MarketingShell';

type L = { en: string; ar: string };
/** S98 pricing. PLACEHOLDER numbers: rationale in replica/launch/pricing.md. Final rates depend on the payment partner's cost. */
const TIERS: { name: L; who: L; price: L; rate: L; items: L[]; cta: L }[] = [
  {
    name: { en: 'Café', ar: 'مقهى' }, who: { en: 'One counter or a few tables', ar: 'كاونتر واحد أو طاولات قليلة' },
    price: { en: 'AED 0 / month', ar: '0 درهم / شهريًا' }, rate: { en: 'Payment rate: 2.5% per payment (placeholder)', ar: 'نسبة الدفع: 2.5% لكل عملية (مبدئية)' },
    items: [{ en: 'Pay at the table, all splits', ar: 'الدفع على الطاولة بكل طرق التقسيم' }, { en: 'Live menu in Arabic and English', ar: 'قائمة مباشرة بالعربية والإنجليزية' }, { en: 'Payment links', ar: 'روابط الدفع' }, { en: 'Staff app with tips per person', ar: 'تطبيق الموظفين مع إكراميات كل شخص' }],
    cta: { en: 'Start free', ar: 'ابدأ مجانًا' },
  },
  {
    name: { en: 'Restaurant', ar: 'مطعم' }, who: { en: 'Full service, one location', ar: 'خدمة كاملة، فرع واحد' },
    price: { en: 'AED 199 / month (placeholder)', ar: '199 درهم / شهريًا (مبدئي)' }, rate: { en: 'Payment rate: 2.2% per payment (placeholder)', ar: 'نسبة الدفع: 2.2% لكل عملية (مبدئية)' },
    items: [{ en: 'Everything in Café', ar: 'كل ما في باقة المقهى' }, { en: 'Order from the table, kitchen alerts', ar: 'الطلب من الطاولة وتنبيهات المطبخ' }, { en: 'POS connection (where available)', ar: 'ربط نظام نقاط البيع (حيث يتوفر)' }, { en: 'Reconciliation, refunds, reports', ar: 'المطابقة والاسترداد والتقارير' }, { en: 'Member offers that come off the bill', ar: 'عروض للأعضاء تُخصم من الفاتورة' }],
    cta: { en: 'Book a demo', ar: 'احجز عرضًا' },
  },
  {
    name: { en: 'Group', ar: 'مجموعة' }, who: { en: 'Several venues or brands', ar: 'عدة منشآت أو علامات' },
    price: { en: 'Quoted per group', ar: 'سعر حسب المجموعة' }, rate: { en: 'Rate agreed on volume', ar: 'نسبة متفق عليها حسب الحجم' },
    items: [{ en: 'Everything in Restaurant', ar: 'كل ما في باقة المطعم' }, { en: 'Multi-venue roles and reporting', ar: 'أدوار وتقارير لعدة منشآت' }, { en: 'Phone as a terminal (with a certified partner)', ar: 'الهاتف كجهاز دفع (مع شريك معتمد)' }, { en: 'Onboarding on site', ar: 'تجهيز في الموقع' }],
    cta: { en: 'Talk to us', ar: 'تحدث معنا' },
  },
];

export default function Pricing() {
  const M = useM();
  const { c } = useTheme();
  return (
    <MarketingShell>
      <Section hero eyebrow={M({ en: 'Pricing', ar: 'الأسعار' })} title={M({ en: 'The venue pays. Guests never do.', ar: 'تدفع المنشأة. والضيوف لا يدفعون أبدًا.' })}
        body={M({ en: 'No fee is ever added to a guest’s bill for paying by phone. You pay a monthly plan and a rate per payment. No setup fee, no contract: monthly plans cancel from the dashboard. Annual plans get two months free.', ar: 'لا تُضاف أي رسوم على فاتورة الضيف للدفع عبر الهاتف. تدفع اشتراكًا شهريًا ونسبة لكل عملية دفع. بدون رسوم تجهيز وبدون عقد: تُلغى الباقات الشهرية من لوحة التحكم. والباقات السنوية تحصل على شهرين مجانًا.' })} />
      <Banner tone="info" body={M({ en: 'Prices shown are placeholders until our payment partner’s rates are final. A demo gets you a written quote.', ar: 'الأسعار المعروضة مبدئية حتى تُعتمد أسعار شريك الدفع. احجز عرضًا لتحصل على عرض سعر مكتوب.' })} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
        {TIERS.map((t) => (
          <View key={t.name.en} style={{ flexBasis: 300, flexGrow: 1, backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: space[6], gap: space[3] }}>
            <Text variant="h2" level={2}>{M(t.name)}</Text>
            <Text variant="body" tone="text-muted">{M(t.who)}</Text>
            <Text variant="h3">{M(t.price)}</Text>
            <Text variant="label" tone="text-muted">{M(t.rate)}</Text>
            <Stack gap={2}>
              {t.items.map((i) => (
                <Row key={i.en} gap={2}><Check size={18} color={c.accent} /><Text variant="body" style={{ flex: 1 }}>{M(i)}</Text></Row>
              ))}
            </Stack>
            <Link href="/book-demo" asChild><Button label={M(t.cta)} variant={t.name.en === 'Restaurant' ? 'primary' : 'secondary'} /></Link>
          </View>
        ))}
      </View>
      <Section title={M({ en: 'For diners: membership', ar: 'للزبائن: العضوية' })}
        body={M({ en: 'Optional, in the Halabill Rewards app: AED 19 a month (placeholder) after a free trial. One tap to cancel. If you cancel within 48 hours of a charge, you get it back.', ar: 'اختيارية، في تطبيق Halabill Rewards: 19 درهمًا شهريًا (مبدئي) بعد تجربة مجانية. الإلغاء بنقرة واحدة. إذا ألغيت خلال 48 ساعة من الخصم، يُعاد إليك المبلغ.' })} />
      <CtaBand />
    </MarketingShell>
  );
}
