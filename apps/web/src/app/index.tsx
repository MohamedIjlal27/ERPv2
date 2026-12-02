import { View } from 'react-native';
import { Link } from 'expo-router';
import { Check } from 'lucide-react-native';
import { Button, Row, Stack, Text, radius, space, useTheme } from '@app/ui';
import { BRAND, CtaBand, MarketingShell, Section, Tile, useM } from '@/components/MarketingShell';

/** S90 home. Positioning A from replica/fixes.md: pay-at-table with nothing added. Original copy. */
export default function Home() {
  const M = useM();
  const { c } = useTheme();
  const promise = (en: string, ar: string) => (
    <Row gap={2} key={en}>
      <Check size={20} color={c.accent} />
      <Text variant="bodyLg">{M({ en, ar })}</Text>
    </Row>
  );
  return (
    <MarketingShell>
      <Stack gap={5} style={{ paddingTop: space[8] }}>
        <Text variant="label" tone="accent" weight="semibold">{M({ en: 'For restaurants, cafés, hotels and lounges in the UAE', ar: 'للمطاعم والمقاهي والفنادق والصالات في الإمارات' })}</Text>
        <Text variant="display" style={{ maxWidth: 820 }}>{M({ en: 'Let guests pay at the table. Nothing added.', ar: 'دع ضيوفك يدفعون على الطاولة. بدون أي إضافات.' })}</Text>
        <Text variant="bodyLg" tone="text-muted" style={{ maxWidth: 720 }}>
          {M({ en: `${BRAND} puts the bill on the guest's phone: split it, tip if they want, pay in seconds. No fee for paying by phone, no tip picked for them, no sign-ups at the table. So guests stop asking for the card machine.`, ar: `يعرض ${BRAND} الفاتورة على هاتف الضيف: يقسمها ويضيف إكرامية إن أراد ويدفع في ثوانٍ. لا رسوم للدفع عبر الهاتف، ولا إكرامية تُحدَّد عنه، ولا تسجيل إجباري على الطاولة. فيتوقف الضيوف عن طلب جهاز البطاقات.` })}
        </Text>
        <Stack gap={2}>
          {promise('No extra fee for guests paying by phone', 'لا رسوم إضافية على الضيوف للدفع عبر الهاتف')}
          {promise('“No tip” is the default, and always one tap away', '«بدون إكرامية» هو الخيار الافتراضي ومتاح دائمًا بنقرة')}
          {promise('Staff keep 100% of their tips', 'يحتفظ الموظفون بـ 100% من إكرامياتهم')}
          {promise('Arabic and English, with VAT on every receipt', 'بالعربية والإنجليزية، مع ضريبة القيمة المضافة على كل إيصال')}
        </Stack>
        <Row gap={3} style={{ flexWrap: 'wrap' }}>
          <Link href="/book-demo" asChild><Button size="lg" label={M({ en: 'Book a demo', ar: 'احجز عرضًا' })} /></Link>
          <Link href="/demo" asChild><Button size="lg" variant="secondary" label={M({ en: 'Try it now, no sign-up', ar: 'جرّبه الآن بدون تسجيل' })} /></Link>
        </Row>
      </Stack>

      <Section eyebrow={M({ en: 'Why it matters', ar: 'لماذا يهم ذلك' })} title={M({ en: 'Guests like paying by phone. They don’t like surprises.', ar: 'يحب الضيوف الدفع عبر الهاتف. لكنهم لا يحبون المفاجآت.' })}
        body={M({ en: 'When a QR payment adds a fee or a tip the guest didn’t choose, they ask for the card machine next time, and the table turns slower. We built the opposite: the guest sees exactly what they owe, and nothing else is added.', ar: 'عندما تضيف عملية الدفع عبر QR رسومًا أو إكرامية لم يخترها الضيف، يطلب جهاز البطاقات في المرة التالية ويتأخر دوران الطاولة. بنينا العكس: يرى الضيف ما عليه بالضبط، ولا يُضاف شيء آخر.' })} />

      <Section eyebrow={M({ en: 'Products', ar: 'المنتجات' })} title={M({ en: 'One platform for the whole bill', ar: 'منصة واحدة للفاتورة بالكامل' })}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
          {[
            ['pay-at-table', { en: 'Pay at the table', ar: 'الدفع على الطاولة' }, { en: 'Scan, split any way, tip, pay with Apple Pay, Google Pay or card. The table updates live for everyone.', ar: 'امسح، قسّم كما تشاء، أضف إكرامية، وادفع عبر Apple Pay أو Google Pay أو البطاقة. تتحدث الطاولة مباشرة للجميع.' }],
            ['order-and-pay', { en: 'Order from the table', ar: 'الطلب من الطاولة' }, { en: 'Guests order with modifiers and notes, pay now or later. The kitchen accepts in one tap.', ar: 'يطلب الضيوف مع الإضافات والملاحظات، ويدفعون الآن أو لاحقًا. يقبل المطبخ الطلب بنقرة.' }],
            ['digital-menu', { en: 'Live menu', ar: 'قائمة مباشرة' }, { en: 'Arabic and English, allergens, sold-out in seconds, prices updated from one place.', ar: 'بالعربية والإنجليزية، مع مسببات الحساسية، وإظهار النفاد خلال ثوانٍ، وتحديث الأسعار من مكان واحد.' }],
            ['payment-links', { en: 'Payment links', ar: 'روابط الدفع' }, { en: 'Deposits, catering and events. Share on WhatsApp, set an expiry, see it paid.', ar: 'العربون والتموين والفعاليات. شاركه عبر واتساب، حدد مدة الصلاحية، وتابع الدفع.' }],
            ['terminal', { en: 'Phone as a terminal', ar: 'الهاتف كجهاز دفع' }, { en: 'Staff take contactless payments on their phone, tied to the table’s bill. (Needs a certified payment partner.)', ar: 'يستلم الموظفون المدفوعات اللاتلامسية على هواتفهم مرتبطة بفاتورة الطاولة. (يتطلب شريك دفع معتمدًا.)' }],
            ['rewards', { en: 'Rewards that pay off', ar: 'مكافآت مجزية' }, { en: 'A diner membership whose discount and points come off the bill they’re paying. No sign-ups at the table.', ar: 'عضوية للزبائن يُخصم فيها الخصم والنقاط من الفاتورة نفسها. بدون تسجيل على الطاولة.' }],
          ].map(([slug, t, b]) => (
            <Tile key={slug as string} title={M(t as { en: string; ar: string })} body={M(b as { en: string; ar: string })}
              footer={<Link href={`/products/${slug as string}` as never}><Text variant="label" tone="accent" weight="semibold">{M({ en: 'Learn more', ar: 'اعرف المزيد' })}</Text></Link>} />
          ))}
        </View>
      </Section>

      <Section eyebrow={M({ en: 'How it works', ar: 'كيف يعمل' })} title={M({ en: 'Live in a week, without changing your POS', ar: 'جاهز خلال أسبوع دون تغيير نظام نقاط البيع' })}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
          {[
            [{ en: '1. Connect', ar: '1. الربط' }, { en: 'We connect to your POS, or you run standalone with our menu and bill builder.', ar: 'نربط نظام نقاط البيع لديك، أو تعمل بشكل مستقل بقائمتنا وأداة إنشاء الفواتير.' }],
            [{ en: '2. Print your QR codes', ar: '2. اطبع رموز QR' }, { en: 'One per table, from the dashboard. Assign servers so tips reach the right person.', ar: 'رمز لكل طاولة من لوحة التحكم. عيّن النادل لتصل الإكرامية للشخص الصحيح.' }],
            [{ en: '3. Serve', ar: '3. قدّم الخدمة' }, { en: 'Guests pay when they’re ready; your team gets an alert the moment a table is paid.', ar: 'يدفع الضيوف عندما يكونون جاهزين؛ ويتلقى فريقك تنبيهًا فور دفع الطاولة.' }],
          ].map(([t, b], i) => <Tile key={i} title={M(t!)} body={M(b!)} />)}
        </View>
      </Section>

      <View style={{ backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border, padding: space[8], gap: space[3] }}>
        <Text variant="h2">{M({ en: 'Built for the people doing the serving', ar: 'مصمم لمن يقدمون الخدمة' })}</Text>
        <Text variant="bodyLg" tone="text-muted">{M({ en: 'Waiters see their tables, their alerts and every dirham of their tips in real time. We take nothing from tips.', ar: 'يرى النُدُل طاولاتهم وتنبيهاتهم وكل درهم من إكرامياتهم لحظة بلحظة. لا نأخذ أي شيء من الإكراميات.' })}</Text>
      </View>

      <CtaBand />
    </MarketingShell>
  );
}
