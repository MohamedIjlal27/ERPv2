import { Banner } from '@app/ui';
import { CtaBand, MarketingShell, Section, useM } from '@/components/MarketingShell';

/** S98 pricing. Placeholder: numbers and rationale come from replica-launch (written to replica/launch.md). */
export default function Pricing() {
  const M = useM();
  return (
    <MarketingShell>
      <Section hero eyebrow={M({ en: 'Pricing', ar: 'الأسعار' })} title={M({ en: 'Simple pricing, paid by the venue', ar: 'أسعار بسيطة تتحملها المنشأة' })}
        body={M({ en: 'Guests never pay a fee to pay the bill. You pay a monthly plan and a payment rate agreed with our payment partner.', ar: 'لا يدفع الضيوف أي رسوم لدفع الفاتورة. تدفع أنت اشتراكًا شهريًا ونسبة دفع متفقًا عليها مع شريك الدفع.' })} />
      <Banner tone="info" body={M({ en: 'Plans are being finalised. Book a demo for a quote.', ar: 'يجري إعداد الباقات. احجز عرضًا للحصول على عرض سعر.' })} />
      <CtaBand />
    </MarketingShell>
  );
}
