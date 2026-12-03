import { View } from 'react-native';
import { Link, useLocalSearchParams } from 'expo-router';
import { Button, Row, Stack, Text, space } from '@app/ui';
import { CtaBand, MarketingShell, Section, Tile, useM } from '@/components/MarketingShell';

type T = { en: string; ar: string };
interface Product { title: T; lead: T; points: [T, T][]; demo?: string; note?: T }

const P: Record<string, Product> = {
  'pay-at-table': {
    title: { en: 'Pay at the table', ar: 'الدفع على الطاولة' },
    lead: { en: 'Guests scan the code on the table, see the live bill, split it the way they want and pay in a few taps.', ar: 'يمسح الضيوف الرمز على الطاولة، ويرون الفاتورة مباشرة، ويقسمونها كما يريدون، ويدفعون بنقرات قليلة.' },
    points: [
      [{ en: 'Every way to split', ar: 'كل طرق التقسيم' }, { en: 'All of it, evenly, by the dishes you had (even half a shared plate), or any amount.', ar: 'الكل، أو بالتساوي، أو حسب الأطباق التي تناولتها (حتى نصف طبق مشترك)، أو أي مبلغ.' }],
      [{ en: 'Two people paying at once', ar: 'شخصان يدفعان معًا' }, { en: 'Each guest’s amount is held while they pay, so nobody pays twice and the bill always closes exactly.', ar: 'يُحجز مبلغ كل ضيف أثناء الدفع، فلا يدفع أحد مرتين وتُغلق الفاتورة بدقة دائمًا.' }],
      [{ en: 'Bill changed mid-payment', ar: 'تغيّر الفاتورة أثناء الدفع' }, { en: 'If an item is added in the POS while someone is paying, they see the change before they pay.', ar: 'إذا أُضيف عنصر في نقاط البيع أثناء الدفع، يرى الضيف التغيير قبل أن يدفع.' }],
      [{ en: 'Honest checkout', ar: 'دفع شفاف' }, { en: 'No fee to pay by phone, “No tip” as the default, VAT and service charge shown as lines. A card-machine button if a guest prefers.', ar: 'لا رسوم للدفع عبر الهاتف، و«بدون إكرامية» افتراضيًا، والضريبة ورسوم الخدمة كبنود واضحة. وزر لجهاز البطاقات لمن يفضّله.' }],
      [{ en: 'After paying', ar: 'بعد الدفع' }, { en: 'A receipt with your TRN, a quick rating that routes happy guests to your public reviews, and a “report a problem” link with a reference.', ar: 'إيصال برقمك الضريبي، وتقييم سريع يوجّه الضيوف الراضين إلى تقييماتك العامة، ورابط «الإبلاغ عن مشكلة» برقم مرجعي.' }],
    ],
    demo: '/t/demo-12',
  },
  'order-and-pay': {
    title: { en: 'Order from the table', ar: 'الطلب من الطاولة' },
    lead: { en: 'Guests browse the live menu, choose options, add a note for the kitchen and pay now or later on the table bill.', ar: 'يتصفح الضيوف القائمة المباشرة، ويختارون الإضافات، ويضيفون ملاحظة للمطبخ، ويدفعون الآن أو لاحقًا على فاتورة الطاولة.' },
    points: [
      [{ en: 'Prices checked on our side', ar: 'الأسعار يتحقق منها النظام' }, { en: 'Every order is re-priced from the live menu, so sold-out items and old prices never slip through.', ar: 'يُعاد تسعير كل طلب من القائمة المباشرة، فلا تمر عناصر نافدة أو أسعار قديمة.' }],
      [{ en: 'Kitchen in control', ar: 'المطبخ يتحكم' }, { en: 'Accept, preparing, served or reject from the dashboard or the staff app; guests see it live.', ar: 'قبول أو تحضير أو تقديم أو رفض من لوحة التحكم أو تطبيق الموظفين؛ ويرى الضيوف ذلك مباشرة.' }],
      [{ en: 'Pool, terrace, counter', ar: 'المسبح والتراس والكاونتر' }, { en: 'Any spot with a code becomes a table: sunbeds, lounge seats, hotel rooms.', ar: 'أي مكان يحمل رمزًا يصبح طاولة: كراسي المسبح ومقاعد الصالة وغرف الفندق.' }],
    ],
    demo: '/t/demo-5/menu',
  },
  'digital-menu': {
    title: { en: 'Live menu', ar: 'قائمة مباشرة' },
    lead: { en: 'One menu in Arabic and English for every table, updated the second you change it.', ar: 'قائمة واحدة بالعربية والإنجليزية لكل الطاولات، تتحدث لحظة تغييرها.' },
    points: [
      [{ en: 'Sold out in one tap', ar: 'النفاد بنقرة واحدة' }, { en: 'Staff switch an item off from their phone; every guest sees it straight away.', ar: 'يوقف الموظفون العنصر من هواتفهم؛ ويراه كل الضيوف فورًا.' }],
      [{ en: 'Allergens and options', ar: 'مسببات الحساسية والإضافات' }, { en: 'Clear allergen labels, required and optional choices, price changes in one place.', ar: 'تسميات واضحة لمسببات الحساسية، وخيارات إلزامية واختيارية، وتغيير الأسعار من مكان واحد.' }],
    ],
    demo: '/t/demo-12/menu',
  },
  'payment-links': {
    title: { en: 'Payment links', ar: 'روابط الدفع' },
    lead: { en: 'Take deposits and pay-ahead orders without a card machine.', ar: 'استلم العربون والطلبات المدفوعة مسبقًا دون جهاز بطاقات.' },
    points: [
      [{ en: 'Fixed or guest chooses', ar: 'مبلغ محدد أو يختاره الضيف' }, { en: 'A fixed amount for catering, or a minimum deposit for a booking.', ar: 'مبلغ محدد للتموين، أو حد أدنى للعربون عند الحجز.' }],
      [{ en: 'Share where guests are', ar: 'شارك حيث يتواجد الضيوف' }, { en: 'Copy the link or send it on WhatsApp; it expires when you say.', ar: 'انسخ الرابط أو أرسله عبر واتساب؛ وينتهي متى شئت.' }],
    ],
    demo: '/l/deposit-terrace',
  },
  terminal: {
    title: { en: 'Phone as a terminal', ar: 'الهاتف كجهاز دفع' },
    lead: { en: 'Staff pull up the table’s bill on their phone, the guest picks a tip, and they tap their card or phone.', ar: 'يعرض الموظف فاتورة الطاولة على هاتفه، ويختار الضيف الإكرامية، ثم يلمس بطاقته أو هاتفه.' },
    points: [
      [{ en: 'Same bill, same rules', ar: 'الفاتورة نفسها والقواعد نفسها' }, { en: 'A tap payment and a QR payment on the same table can never both take the full amount.', ar: 'لا يمكن لدفعة باللمس ودفعة عبر QR على الطاولة نفسها أن تأخذا المبلغ الكامل معًا.' }],
      [{ en: 'Closes the table', ar: 'يغلق الطاولة' }, { en: 'When the bill is paid, the table shows as free and the server gets an alert.', ar: 'عند دفع الفاتورة تظهر الطاولة متاحة ويتلقى النادل تنبيهًا.' }],
    ],
    note: { en: 'Contactless on a phone needs a certified payment partner and device approval. It is not live yet; the demo uses a simulated terminal.', ar: 'يتطلب الدفع اللاتلامسي على الهاتف شريك دفع معتمدًا وموافقة على الأجهزة. هذه الميزة غير مفعّلة بعد؛ ويستخدم العرض جهازًا محاكيًا.' },
  },
  pos: {
    title: { en: 'Halabill POS', ar: 'نقطة البيع Halabill' },
    lead: { en: 'A tablet register, a kitchen display and a cash drawer in one, built on the same bill guests pay by QR. No integration to set up.', ar: 'جهاز كاشير على الجهاز اللوحي وشاشة مطبخ ودرج نقد في نظام واحد، مبني على الفاتورة نفسها التي يدفعها الضيوف عبر QR. بدون أي تكامل.' },
    points: [
      [{ en: 'One bill, everywhere', ar: 'فاتورة واحدة في كل مكان' }, { en: 'What a server rings in shows on the guest’s phone a second later; when the guest pays by QR, the register sees it.', ar: 'ما يدخله النادل يظهر على هاتف الضيف خلال ثانية؛ وعندما يدفع الضيف عبر QR يراه الكاشير.' }],
      [{ en: 'Seats, courses, kitchen and bar', ar: 'المقاعد والأطباق والمطبخ والبار' }, { en: 'Ring in by seat, hold mains until you fire them, send food to the kitchen and drinks to the bar.', ar: 'أدخل حسب المقعد، وأجّل الأطباق الرئيسية حتى تطلقها، وأرسل الطعام للمطبخ والمشروبات للبار.' }],
      [{ en: 'Kitchen display', ar: 'شاشة المطبخ' }, { en: 'Tickets by station, oldest first, turning amber then red as they wait, with all-day counts and one-tap bump.', ar: 'تذاكر حسب القسم، الأقدم أولًا، تتحول للبرتقالي ثم الأحمر مع الانتظار، مع إجمالي الكميات وإنجاز بنقرة.' }],
      [{ en: 'Controls that hold up', ar: 'ضوابط موثوقة' }, { en: 'Staff sign in with a PIN. Voids after sending, big discounts and opening the drawer need a manager PIN, and every one is in the audit log.', ar: 'يدخل الموظفون برمز. الإلغاء بعد الإرسال والخصومات الكبيرة وفتح الدرج تتطلب رمز المدير، وكلها في سجل التدقيق.' }],
      [{ en: 'Cash that balances', ar: 'نقد متوازن' }, { en: 'Open with a float, record paid-outs, count blind at close and see over or short straight away.', ar: 'ابدأ بمبلغ افتتاحي، وسجّل المصروفات، وعدّ دون رؤية المتوقع عند الإغلاق، واعرف الزيادة أو العجز فورًا.' }],
    ],
    demo: '/pos',
    note: { en: 'Runs in the browser on any tablet. Receipt printers, cash drawers and a certified card reader are hardware integrations still to add.', ar: 'يعمل في المتصفح على أي جهاز لوحي. ما زال يلزم ربط طابعات الإيصالات وأدراج النقد وقارئ بطاقات معتمد.' },
  },
  rewards: {
    title: { en: 'Rewards that pay off', ar: 'مكافآت مجزية' },
    lead: { en: 'A diner membership that brings guests back, with discounts that come off the bill they’re paying.', ar: 'عضوية للزبائن تعيدهم إليك، بخصومات تُخصم من الفاتورة التي يدفعونها.' },
    points: [
      [{ en: 'No sign-ups at the table', ar: 'بدون تسجيل على الطاولة' }, { en: 'Membership starts only in the app, on its own screen, with the price and renewal date shown.', ar: 'تبدأ العضوية في التطبيق فقط، على شاشة خاصة، مع عرض السعر وتاريخ التجديد.' }],
      [{ en: 'Points you can spend', ar: 'نقاط يمكن استخدامها' }, { en: '100 points = AED 1 off, at any partner, any day. Points last a year.', ar: '100 نقطة = خصم درهم واحد لدى أي شريك وفي أي يوم. تبقى النقاط صالحة عامًا.' }],
      [{ en: 'Fair to cancel', ar: 'إلغاء عادل' }, { en: 'Cancel in one tap, no fee. A reminder before the free month ends; cancel within 48 hours of a charge for a full refund.', ar: 'ألغِ بنقرة واحدة بدون رسوم. تذكير قبل انتهاء الشهر المجاني؛ وإذا ألغيت خلال 48 ساعة من الخصم نرد المبلغ بالكامل.' }],
    ],
  },
};

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  return Object.keys(P).map((slug) => ({ slug }));
}

/** S91 product pages */
export default function ProductPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const M = useM();
  const p = P[String(slug)] ?? P['pay-at-table']!;
  return (
    <MarketingShell>
      <Section hero eyebrow={M({ en: 'Product', ar: 'المنتج' })} title={M(p.title)} body={M(p.lead)}>
        <Row gap={3} style={{ flexWrap: 'wrap' }}>
          <Link href="/book-demo" asChild><Button label={M({ en: 'Book a demo', ar: 'احجز عرضًا' })} /></Link>
          {p.demo ? <Link href={p.demo as never} asChild><Button variant="secondary" label={M({ en: 'Try it', ar: 'جرّبه' })} /></Link> : null}
        </Row>
        {p.note ? <Text variant="label" tone="warning">{M(p.note)}</Text> : null}
      </Section>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
        {p.points.map(([t, b], i) => <Tile key={i} title={M(t)} body={M(b)} />)}
      </View>
      <Stack gap={2}>
        <Text variant="h3">{M({ en: 'Other products', ar: 'منتجات أخرى' })}</Text>
        <Row gap={4} style={{ flexWrap: 'wrap' }}>
          {Object.entries(P).filter(([k]) => k !== slug).map(([k, v]) => <Link key={k} href={`/products/${k}` as never}><Text variant="label" tone="accent">{M(v.title)}</Text></Link>)}
        </Row>
      </Stack>
      <CtaBand />
    </MarketingShell>
  );
}
