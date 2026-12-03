import { View } from 'react-native';
import { Link } from 'expo-router';
import { BookOpen, Check, Gift, Link2, Monitor, QrCode, Smartphone, UtensilsCrossed } from 'lucide-react-native';
import { Button, Row, Stack, Text, radius, space, useTheme } from '@app/ui';
import { BRAND, CtaBand, MarketingShell, Section, Tile, useM, useWide } from '@/components/MarketingShell';
import { PhoneMock } from '@/components/PhoneMock';

/** S90 home. Positioning A from replica/fixes.md: pay-at-table with nothing added. Original copy. */
export default function Home() {
  const { c: col } = useTheme();
  const ic = (I: typeof QrCode) => <I size={20} color={col.accent} />;
  const ICONS: Record<string, React.ReactNode> = {
    'pay-at-table': ic(QrCode), 'order-and-pay': ic(UtensilsCrossed), 'digital-menu': ic(BookOpen), 'payment-links': ic(Link2),
    pos: ic(Monitor), terminal: ic(Smartphone), rewards: ic(Gift),
  };
  const M = useM();
  const { c } = useTheme();
  const wide = useWide(960);
  const promise = (en: string, ar: string) => (
    <Row gap={2} key={en}>
      <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: c['accent-soft'], alignItems: 'center', justifyContent: 'center' }}><Check size={13} color={c.accent} strokeWidth={3} /></View>
      <Text variant="label" weight="medium">{M({ en, ar })}</Text>
    </Row>
  );
  return (
    <MarketingShell>
      <View style={{ flexDirection: wide ? 'row' : 'column', alignItems: 'center', gap: wide ? space[12] : space[8] }}>
        <Stack gap={5} style={{ flex: wide ? 1.15 : undefined, width: wide ? undefined : '100%' }}>
          <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space[2], backgroundColor: c['accent-soft'], borderRadius: radius.pill, paddingHorizontal: space[3], paddingVertical: 6 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.accent }} />
            <Text variant="caption" weight="semibold" tone="on-accent-soft">{M({ en: 'For restaurants, cafés, hotels and lounges in the UAE', ar: 'للمطاعم والمقاهي والفنادق والصالات في الإمارات' })}</Text>
          </View>
          <Text variant="display" style={wide ? { fontSize: 56, lineHeight: 62, letterSpacing: -1.6 } : { fontSize: 36, lineHeight: 42, letterSpacing: -0.9 }}>
            {M({ en: 'Let guests pay at the table. Nothing added.', ar: 'دع ضيوفك يدفعون على الطاولة. بدون أي إضافات.' })}
          </Text>
          <Text variant="bodyLg" tone="text-muted" style={{ maxWidth: 560, fontSize: 19, lineHeight: 30 }}>
            {M({ en: `${BRAND} puts the bill on the guest's phone: split it, tip if they want, pay in seconds. No fee for paying by phone, no tip picked for them, no sign-ups at the table.`, ar: `يعرض ${BRAND} الفاتورة على هاتف الضيف: يقسمها ويضيف إكرامية إن أراد ويدفع في ثوانٍ. لا رسوم للدفع عبر الهاتف، ولا إكرامية تُحدَّد عنه، ولا تسجيل إجباري على الطاولة.` })}
          </Text>
          <Row gap={3} style={{ flexWrap: 'wrap' }}>
            <Link href="/book-demo" asChild><Button size="lg" label={M({ en: 'Book a demo', ar: 'احجز عرضًا' })} /></Link>
            <Link href="/demo" asChild><Button size="lg" variant="secondary" label={M({ en: 'Try it now, no sign-up', ar: 'جرّبه الآن بدون تسجيل' })} /></Link>
          </Row>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4], marginTop: space[2] }}>
            {promise('No guest fee', 'بدون رسوم على الضيف')}
            {promise('“No tip” by default', '«بدون إكرامية» افتراضيًا')}
            {promise('100% of tips to staff', '100% من الإكراميات للموظفين')}
            {promise('Arabic and English', 'العربية والإنجليزية')}
          </View>
        </Stack>
        <View style={{ flex: wide ? 1 : undefined, alignItems: 'center', width: '100%' }}>
          <PhoneMock />
        </View>
      </View>

      <Section eyebrow={M({ en: 'Why it matters', ar: 'لماذا يهم ذلك' })} title={M({ en: 'Guests like paying by phone. They don’t like surprises.', ar: 'يحب الضيوف الدفع عبر الهاتف. لكنهم لا يحبون المفاجآت.' })}
        body={M({ en: 'When a QR payment adds a fee or a tip the guest didn’t choose, they ask for the card machine next time, and the table turns slower. We built the opposite: the guest sees exactly what they owe, and nothing else is added.', ar: 'عندما تضيف عملية الدفع عبر QR رسومًا أو إكرامية لم يخترها الضيف، يطلب جهاز البطاقات في المرة التالية ويتأخر دوران الطاولة. بنينا العكس: يرى الضيف ما عليه بالضبط، ولا يُضاف شيء آخر.' })} />

      <Section eyebrow={M({ en: 'Products', ar: 'المنتجات' })} title={M({ en: 'One platform for the whole bill', ar: 'منصة واحدة للفاتورة بالكامل' })}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
          {[
            ['pay-at-table', { en: 'Pay at the table', ar: 'الدفع على الطاولة' }, { en: 'Scan, split any way, tip, pay with Apple Pay, Google Pay or card. The table updates live for everyone.', ar: 'امسح، قسّم كما تشاء، أضف إكرامية، وادفع عبر Apple Pay أو Google Pay أو البطاقة. تتحدث الطاولة مباشرة للجميع.' }],
            ['order-and-pay', { en: 'Order from the table', ar: 'الطلب من الطاولة' }, { en: 'Guests order with modifiers and notes, pay now or later. The kitchen accepts in one tap.', ar: 'يطلب الضيوف مع الإضافات والملاحظات، ويدفعون الآن أو لاحقًا. يقبل المطبخ الطلب بنقرة.' }],
            ['digital-menu', { en: 'Live menu', ar: 'قائمة مباشرة' }, { en: 'Arabic and English, allergens, sold-out in seconds, prices updated from one place.', ar: 'بالعربية والإنجليزية، مع مسببات الحساسية، وإظهار النفاد خلال ثوانٍ، وتحديث الأسعار من مكان واحد.' }],
            ['payment-links', { en: 'Payment links', ar: 'روابط الدفع' }, { en: 'Deposits, catering and events. Share on WhatsApp, set an expiry, see it paid.', ar: 'العربون والتموين والفعاليات. شاركه عبر واتساب، حدد مدة الصلاحية، وتابع الدفع.' }],
            ['pos', { en: 'Halabill POS', ar: 'نقطة البيع Halabill' }, { en: 'Tablet register, kitchen display and cash drawer on the same bill guests pay by QR. Or keep your POS.', ar: 'كاشير على الجهاز اللوحي وشاشة مطبخ ودرج نقد على الفاتورة نفسها التي يدفعها الضيوف. أو احتفظ بنظامك.' }],
            ['terminal', { en: 'Phone as a terminal', ar: 'الهاتف كجهاز دفع' }, { en: 'Staff take contactless payments on their phone, tied to the table’s bill. (Needs a certified payment partner.)', ar: 'يستلم الموظفون المدفوعات اللاتلامسية على هواتفهم مرتبطة بفاتورة الطاولة. (يتطلب شريك دفع معتمدًا.)' }],
            ['rewards', { en: 'Rewards that pay off', ar: 'مكافآت مجزية' }, { en: 'A diner membership whose discount and points come off the bill they’re paying. No sign-ups at the table.', ar: 'عضوية للزبائن يُخصم فيها الخصم والنقاط من الفاتورة نفسها. بدون تسجيل على الطاولة.' }],
          ].map(([slug, t, b]) => (
            <Tile key={slug as string} icon={ICONS[slug as string]} title={M(t as { en: string; ar: string })} body={M(b as { en: string; ar: string })}
              footer={<Link href={`/products/${slug as string}` as never}><Text variant="label" tone="accent" weight="semibold">{M({ en: 'Learn more', ar: 'اعرف المزيد' })}</Text></Link>} />
          ))}
        </View>
      </Section>

      <Section eyebrow={M({ en: 'How it works', ar: 'كيف يعمل' })} title={M({ en: 'Set up without changing your POS', ar: 'جاهز دون تغيير نظام نقاط البيع' })}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
          {[
            [{ en: '1. Connect', ar: '1. الربط' }, { en: 'Use Halabill POS on a tablet, or keep your current POS and we connect to it where a partner integration exists.', ar: 'استخدم نقطة البيع Halabill على جهاز لوحي، أو احتفظ بنظامك الحالي ونربطه حيث يتوفر تكامل.' }],
            [{ en: '2. Print your QR codes', ar: '2. اطبع رموز QR' }, { en: 'One per table, from the dashboard. Assign servers so tips reach the right person.', ar: 'رمز لكل طاولة من لوحة التحكم. عيّن النادل لتصل الإكرامية للشخص الصحيح.' }],
            [{ en: '3. Serve', ar: '3. قدّم الخدمة' }, { en: 'Guests pay when they’re ready; your team gets an alert the moment a table is paid.', ar: 'يدفع الضيوف عندما يكونون جاهزين؛ ويتلقى فريقك تنبيهًا فور دفع الطاولة.' }],
          ].map(([t, b], i) => <Tile key={i} title={M(t!)} body={M(b!)} />)}
        </View>
      </Section>

      <View style={{ backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border, padding: space[8], gap: space[3] }}>
        <Text variant="h2">{M({ en: 'Built for the people doing the serving', ar: 'مصمم لمن يقدمون الخدمة' })}</Text>
        <Text variant="bodyLg" tone="text-muted">{M({ en: 'Waiters see their tables, their alerts and every dirham of their tips in real time. We take nothing from tips.', ar: 'يرى النُدُل طاولاتهم وتنبيهاتهم وكل درهم من إكرامياتهم لحظة بلحظة. لا نأخذ أي شيء من الإكراميات.' })}</Text>
      </View>

      <Section eyebrow={M({ en: 'Questions', ar: 'أسئلة' })} title={M({ en: 'What venues ask us first', ar: 'ما تسألنا عنه المنشآت أولًا' })}>
        <Stack gap={4}>
          {[
            [{ en: 'Do guests pay anything extra?', ar: 'هل يدفع الضيوف أي مبلغ إضافي؟' }, { en: 'No. The guest pays the bill and any tip they choose. The venue pays the plan and the payment rate.', ar: 'لا. يدفع الضيف الفاتورة وأي إكرامية يختارها. تدفع المنشأة الاشتراك ونسبة الدفع.' }],
            [{ en: 'Will it work with our POS?', ar: 'هل يعمل مع نظام نقاط البيع لدينا؟' }, { en: 'POS connections are built per partner and listed on the integrations page as they go live. Without one, you build bills in our staff app.', ar: 'تُبنى روابط أنظمة نقاط البيع مع كل شريك وتظهر في صفحة التكاملات عند إطلاقها. وبدونها، تنشئ الفواتير من تطبيق الموظفين.' }],
            [{ en: 'Who holds the money?', ar: 'من يحتفظ بالأموال؟' }, { en: 'A licensed payment partner processes every payment and settles to your bank account. Card details are entered on their page, never ours.', ar: 'يعالج شريك دفع مرخّص كل عملية دفع ويحوّلها إلى حسابك البنكي. تُدخل بيانات البطاقة في صفحته، لا في صفحتنا.' }],
            [{ en: 'What happens when two guests pay at once?', ar: 'ماذا يحدث إذا دفع ضيفان في الوقت نفسه؟' }, { en: 'Each payment holds its amount while the guest pays, so the table can never be paid twice.', ar: 'تحجز كل عملية دفع مبلغها أثناء الدفع، فلا يمكن دفع الطاولة مرتين.' }],
            [{ en: 'Can we leave?', ar: 'هل يمكننا الإلغاء؟' }, { en: 'Monthly plans cancel from the dashboard, effective at the end of the month.', ar: 'تُلغى الباقات الشهرية من لوحة التحكم وتسري في نهاية الشهر.' }],
          ].map(([q, a], i) => (
            <Stack key={i} gap={1}>
              <Text variant="h3">{M(q!)}</Text>
              <Text variant="body" tone="text-muted">{M(a!)}</Text>
            </Stack>
          ))}
        </Stack>
      </Section>

      <CtaBand />
    </MarketingShell>
  );
}
