import { useEffect } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BRAND } from '@/brand';
import { useI18n, type Pair } from '@/i18n';
import { Banner, Button, Card, Row, Stack, Text, useTheme, useWide } from '@/ui';
import { Prefs } from '@/features/shell/AppShell';

const STEPS: Pair[] = [{ en: 'Add your people and your delivery areas.', ar: 'أضف فريقك ومناطق التوصيل.' }, { en: 'Add your leads, products and staff records, or import a CSV file.', ar: 'أضف عملاءك المحتملين ومنتجاتك وسجلات موظفيك، أو استورد ملف CSV.' }, { en: 'Work from your phone or computer. Your staff see only what they should.', ar: 'اعمل من هاتفك أو حاسوبك. يرى موظفوك ما يخصهم فقط.' }];
const FEATURES: { t: Pair; b: Pair }[] = [
  { t: { en: 'Easy to run without a consultant', ar: 'سهل التشغيل دون مستشار' }, b: { en: 'Plain words and an explanation on every screen. A guided first run is not built yet.', ar: 'كلمات بسيطة وشرح في كل شاشة. التشغيل الأول الموجَّه غير جاهز بعد.' } },
  { t: { en: 'UAE basics included', ar: 'أساسيات الإمارات مشمولة' }, b: { en: 'Dirhams, 5% VAT on quotes and orders, Arabic with right-to-left layout, visa and Emirates ID reminders, and a salary-file export for your bank. The file layout and the end-of-service estimate need checking with your bank and a lawyer.', ar: 'الدرهم وضريبة 5% على العروض والطلبات والعربية بتخطيط من اليمين إلى اليسار وتذكيرات الإقامة والهوية وتصدير ملف الرواتب لبنكك. يحتاج تنسيق الملف وتقدير نهاية الخدمة إلى مراجعة مع بنكك ومحامٍ.' } },
  { t: { en: 'Every person included', ar: 'كل شخص مشمول' }, b: { en: 'Staff can ask for leave, check in and claim expenses without a paid seat each. There is no payslip view yet.', ar: 'يمكن للموظفين طلب الإجازة وتسجيل الحضور ورفع المصروفات دون مقعد مدفوع لكل منهم. لا يوجد عرض لقسيمة الراتب بعد.' } },
  { t: { en: 'Sales', ar: 'المبيعات' }, b: { en: 'Leads, deals on a board, quotes with VAT, and reports.', ar: 'العملاء المحتملون والصفقات على لوحة وعروض الأسعار بالضريبة والتقارير.' } },
  { t: { en: 'A simple online shop', ar: 'متجر إلكتروني بسيط' }, b: { en: 'Products, stock, delivery by emirate and payment on a secure page. It uses a demo payment page; a real provider needs your account.', ar: 'منتجات ومخزون وتوصيل حسب الإمارة ودفع في صفحة آمنة. يستخدم صفحة دفع تجريبية؛ ويحتاج مزود حقيقي إلى حسابك.' } },
  { t: { en: 'Staff data stays private', ar: 'بيانات الموظفين تبقى خاصة' }, b: { en: 'Salary and ID numbers are stored encrypted, and every look is recorded.', ar: 'تُخزَّن أرقام الراتب والهوية مشفرة ويُسجَّل كل اطلاع.' } },
];
const FAQ: { q: Pair; a: Pair }[] = [
  { q: { en: 'Is it ready to buy?', ar: 'هل هو جاهز للشراء؟' }, a: { en: 'No. It is a preview with invented demo data. Nothing is on sale.', ar: 'لا. إنه نسخة معاينة ببيانات تجريبية وهمية. لا شيء معروض للبيع.' } },
  { q: { en: 'Can I bring my data from another tool?', ar: 'هل يمكنني نقل بياناتي من أداة أخرى؟' }, a: { en: 'Yes for leads, contacts and accounts from a CSV file. There is no importer for products or staff yet.', ar: 'نعم للعملاء المحتملين وجهات الاتصال والحسابات من ملف CSV. لا يوجد استيراد للمنتجات أو الموظفين بعد.' } },
  { q: { en: 'Does it do payroll?', ar: 'هل يحسب الرواتب؟' }, a: { en: 'No. It keeps a monthly sheet and makes the salary file for your bank. Payroll, tax and end-of-service pay need an accountant and a lawyer; the app marks its estimates.', ar: 'لا. يحتفظ بكشف شهري وينشئ ملف الرواتب لبنكك. تحتاج الرواتب والضرائب ومكافأة نهاية الخدمة إلى محاسب ومحامٍ؛ ويُعلّم التطبيق تقديراته.' } },
  { q: { en: 'Who sees my data?', ar: 'من يرى بياناتي؟' }, a: { en: 'Your staff see only what their role allows. The audit log is kept, and people can ask for their data or its deletion.', ar: 'يرى موظفوك ما يسمح به دورهم فقط. يُحفظ سجل التدقيق ويمكن للأشخاص طلب بياناتهم أو حذفها.' } },
  { q: { en: 'Does it take card payments?', ar: 'هل يقبل مدفوعات البطاقات؟' }, a: { en: 'The shop sends shoppers to a payment provider\'s secure page. We never see or store card numbers.', ar: 'يرسل المتجر المتسوقين إلى صفحة مزود الدفع الآمنة. لا نرى أرقام البطاقات ولا نخزنها.' } },
  { q: { en: 'Does it work on a phone?', ar: 'هل يعمل على الهاتف؟' }, a: { en: 'The web app does. A mobile app build exists but has not been tested on a device yet.', ar: 'تطبيق الويب يعمل. توجد نسخة للجوال لكنها لم تُختبر على جهاز بعد.' } },
];
const TIERS: { n: Pair; who: Pair; people: string; price: string }[] = [
  { n: { en: 'Start', ar: 'البداية' }, who: { en: 'A shop, a studio, a very small team', ar: 'متجر أو استوديو أو فريق صغير جدًا' }, people: '5', price: '149' },
  { n: { en: 'Team', ar: 'الفريق' }, who: { en: 'A growing company', ar: 'شركة في نمو' }, people: '25', price: '399' },
  { n: { en: 'Business', ar: 'الأعمال' }, who: { en: 'An established company', ar: 'شركة راسخة' }, people: '100', price: '899' },
];

export default function Welcome() {
  const { L } = useI18n(); const { c } = useTheme(); const wide = useWide(); const router = useRouter();
  useEffect(() => { if (Platform.OS === 'web') document.title = `${BRAND.name.en}: sales, shop and staff for UAE small businesses`; }, []);
  const grid = (items: React.ReactNode[]) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>{items}</View>;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ alignItems: 'center', padding: wide ? 32 : 16, paddingBottom: 64 }}>
      <View style={{ width: '100%', maxWidth: 1000, gap: 32 }} role="main">
        <Row justify="space-between" wrap><Text variant="h3" level={2}>{L(BRAND.name)}</Text><Prefs /></Row>
        <Stack gap={4}>
          <Text variant="display" level={1}>{L({ en: 'Sales, shop and staff in one app. In Arabic and English, with AED and VAT built in.', ar: 'المبيعات والمتجر والموظفون في تطبيق واحد. بالعربية والإنجليزية مع الدرهم والضريبة.' })}</Text>
          <Text variant="h3" tone="text-muted">{L({ en: 'For small businesses in the UAE. One price, everyone included.', ar: 'للشركات الصغيرة في الإمارات. سعر واحد ويشمل الجميع.' })}</Text>
          <Row gap={3} wrap><Button label={L({ en: 'See the demo', ar: 'شاهد العرض التجريبي' })} onPress={() => router.push('/login' as never)} testID="see-demo" /></Row>
          <Banner tone="info" body={L({ en: 'This is a preview with invented data. It is not on sale yet.', ar: 'هذه نسخة معاينة ببيانات وهمية. وليست معروضة للبيع بعد.' })} />
        </Stack>
        <Stack gap={3}><Text variant="h2" level={2}>{L({ en: 'Why small teams struggle with big tools', ar: 'لماذا تتعثر الفرق الصغيرة مع الأدوات الكبيرة' })}</Text>
          {grid([<Card key="a" style={{ flexBasis: 300, flexGrow: 1 }}><Text>{L({ en: 'They cost too much for a small team, and the price grows with every person and add-on.', ar: 'تكلفتها عالية على فريق صغير ويزداد السعر مع كل شخص وإضافة.' })}</Text></Card>, <Card key="b" style={{ flexBasis: 300, flexGrow: 1 }}><Text>{L({ en: 'They are hard to use without training or a consultant, so small firms pay twice.', ar: 'يصعب استخدامها دون تدريب أو مستشار فتدفع الشركات الصغيرة مرتين.' })}</Text></Card>])}</Stack>
        <Stack gap={3}><Text variant="h2" level={2}>{L({ en: 'How it works', ar: 'كيف يعمل' })}</Text>{STEPS.map((s, i) => <Row key={i} gap={3} align="flex-start"><View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c['accent-soft'], alignItems: 'center', justifyContent: 'center' }}><Text weight="600" tone="on-accent-soft">{i + 1}</Text></View><View style={{ flex: 1 }}><Text>{L(s)}</Text></View></Row>)}</Stack>
        <Stack gap={3}><Text variant="h2" level={2}>{L({ en: 'What you get', ar: 'ماذا تحصل' })}</Text>{grid(FEATURES.map((f, i) => <Card key={i} style={{ flexBasis: 300, flexGrow: 1, gap: 6 }}><Text variant="h3" level={3}>{L(f.t)}</Text><Text tone="text-muted">{L(f.b)}</Text></Card>))}</Stack>
        <Stack gap={3}><Text variant="h2" level={2}>{L({ en: 'Planned pricing (not final)', ar: 'التسعير المخطط (غير نهائي)' })}</Text>
          {grid(TIERS.map((t, i) => <Card key={i} style={{ flexBasis: 260, flexGrow: 1, gap: 6 }}><Text variant="h3" level={3}>{L(t.n)}</Text><Text tone="text-muted">{L(t.who)}</Text><Text variant="h2" level={3}><Text style={{ writingDirection: 'ltr' }}>{L({ en: `AED ${t.price}`, ar: `${t.price} د.إ` })}</Text> <Text tone="text-muted">{L({ en: 'a month', ar: 'شهريًا' })}</Text></Text><Text>{L({ en: `Up to ${t.people} people, all included`, ar: `حتى ${t.people} أشخاص، الجميع مشمول` })}</Text></Card>))}
          <Text variant="caption" tone="text-muted">{L({ en: 'Placeholder prices excluding 5% VAT. Annual billing gets two months free. 30-day trial planned. Not final.', ar: 'أسعار مبدئية بدون ضريبة 5%. الفوترة السنوية بشهرين مجانًا. تجربة 30 يومًا مخططة. غير نهائية.' })}</Text></Stack>
        <Stack gap={3}><Text variant="h2" level={2}>{L({ en: 'Questions', ar: 'أسئلة' })}</Text>{FAQ.map((f, i) => <Card key={i} style={{ gap: 4 }}><Text variant="h3" level={3}>{L(f.q)}</Text><Text tone="text-muted">{L(f.a)}</Text></Card>)}</Stack>
        <Stack gap={3}><Text variant="h2" level={2}>{L({ en: 'See it for yourself', ar: 'شاهده بنفسك' })}</Text><Row><Button label={L({ en: 'See the demo', ar: 'شاهد العرض التجريبي' })} onPress={() => router.push('/login' as never)} /></Row><Text variant="caption" tone="text-muted">{L({ en: 'No sign-up. The demo uses invented data.', ar: 'بدون تسجيل. يستخدم العرض بيانات وهمية.' })}</Text></Stack>
      </View>
    </ScrollView>
  );
}
