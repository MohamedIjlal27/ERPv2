import { View } from 'react-native';
import { space } from '@app/ui';
import { CtaBand, MarketingShell, Section, Tile, useM } from '@/components/MarketingShell';

/** S97 use cases: restaurants, cafés, hotels, lounges & pools. */
export default function UseCases() {
  const M = useM();
  const cases: [{ en: string; ar: string }, { en: string; ar: string }][] = [
    [{ en: 'Full-service restaurants', ar: 'المطاعم ذات الخدمة الكاملة' }, { en: 'Tables turn faster when nobody waits for the bill. Groups split by dish without a calculator; your team gets an alert as each table pays.', ar: 'تدور الطاولات أسرع عندما لا ينتظر أحد الفاتورة. تقسّم المجموعات حسب الأطباق دون آلة حاسبة؛ ويتلقى فريقك تنبيهًا مع دفع كل طاولة.' }],
    [{ en: 'Cafés without a POS', ar: 'المقاهي بدون نظام نقاط بيع' }, { en: 'Use our live menu and the staff bill builder instead of a POS: tap items onto a table, guests pay by phone or at the counter.', ar: 'استخدم قائمتنا المباشرة وأداة إنشاء الفواتير بدل نظام نقاط البيع: أضف العناصر إلى الطاولة، ويدفع الضيوف عبر الهاتف أو عند الكاونتر.' }],
    [{ en: 'Hotels', ar: 'الفنادق' }, { en: 'Pool, lobby lounge and in-room dining become tables. Payment links take deposits for events and private dining.', ar: 'يصبح المسبح وردهة الاستقبال وخدمة الغرف طاولات. وتستلم روابط الدفع العربون للفعاليات والعشاء الخاص.' }],
    [{ en: 'Lounges and shisha cafés', ar: 'الصالات ومقاهي الشيشة' }, { en: 'Long sessions, many rounds: guests order more from the table and settle when they leave, all on one bill.', ar: 'جلسات طويلة وطلبات متعددة: يطلب الضيوف المزيد من الطاولة ويسددون عند المغادرة، كل ذلك على فاتورة واحدة.' }],
    [{ en: 'Beach clubs and pools', ar: 'نوادي الشاطئ والمسابح' }, { en: 'Every sunbed gets a code. Orders arrive with the spot number; no running back to the bar with a card.', ar: 'لكل كرسي شاطئ رمز. تصل الطلبات مع رقم المكان؛ دون العودة إلى البار بالبطاقة.' }],
    [{ en: 'Groups with several venues', ar: 'المجموعات متعددة الفروع' }, { en: 'One dashboard, staff roles per venue, daily reconciliation per venue, and an audit log of every refund.', ar: 'لوحة تحكم واحدة، وأدوار للموظفين لكل فرع، وتسوية يومية لكل فرع، وسجل تدقيق لكل عملية استرداد.' }],
  ];
  return (
    <MarketingShell>
      <Section hero eyebrow={M({ en: 'Who it’s for', ar: 'لمن هو' })} title={M({ en: 'Wherever guests sit and pay', ar: 'أينما يجلس الضيوف ويدفعون' })} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
        {cases.map(([t, b], i) => <Tile key={i} title={M(t)} body={M(b)} />)}
      </View>
      <CtaBand />
    </MarketingShell>
  );
}
