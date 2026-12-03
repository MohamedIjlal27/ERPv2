import { useState } from 'react';
import { View } from 'react-native';
import { Pill, Row, Stack, Text, TextField, space } from '@app/ui';
import { CtaBand, MarketingShell, Section, Tile, useM } from '@/components/MarketingShell';

/**
 * S92 integrations. Honest status: only the standalone mode and the demo POS work today;
 * every named POS is "planned" until a partner integration is built and certified.
 */
const ITEMS: { name: string; kind: 'pos' | 'psp' | 'other'; status: 'available' | 'planned' }[] = [
  { name: 'Standalone (no POS)', kind: 'pos', status: 'available' },
  { name: 'Oracle Simphony / Micros', kind: 'pos', status: 'planned' },
  { name: 'Foodics', kind: 'pos', status: 'planned' },
  { name: 'Revel', kind: 'pos', status: 'planned' },
  { name: 'Lightspeed', kind: 'pos', status: 'planned' },
  { name: 'Square', kind: 'pos', status: 'planned' },
  { name: 'Toast', kind: 'pos', status: 'planned' },
  { name: 'iiko / Syrve', kind: 'pos', status: 'planned' },
  { name: 'Stripe (cards, Apple Pay, Google Pay)', kind: 'psp', status: 'planned' },
  { name: 'Network International', kind: 'psp', status: 'planned' },
  { name: 'Checkout.com', kind: 'psp', status: 'planned' },
  { name: 'WhatsApp (payment links)', kind: 'other', status: 'available' },
  { name: 'CSV export (accounting)', kind: 'other', status: 'available' },
];

export default function Integrations() {
  const M = useM();
  const [q, setQ] = useState('');
  const list = ITEMS.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <MarketingShell>
      <Section hero eyebrow={M({ en: 'Integrations', ar: 'التكاملات' })} title={M({ en: 'Works with what you already use', ar: 'يعمل مع ما تستخدمه بالفعل' })}
        body={M({ en: 'Bills come from your POS and payments go back to it, so tables close by themselves. No POS? Run standalone. “Planned” means we build it with you as part of onboarding.', ar: 'تأتي الفواتير من نظام نقاط البيع وتعود المدفوعات إليه، فتُغلق الطاولات تلقائيًا. لا يوجد نظام؟ اعمل بشكل مستقل. «مخطط له» يعني أننا نبنيه معك أثناء التهيئة.' })}>
        <View style={{ maxWidth: 420 }}><TextField label={M({ en: 'Find your system', ar: 'ابحث عن نظامك' })} value={q} onChangeText={setQ} /></View>
      </Section>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
        {list.map((i) => (
          <View key={i.name} style={{ flexBasis: 260, flexGrow: 1 }}>
            <Tile title={i.name} body={i.kind === 'pos' ? M({ en: 'Point of sale', ar: 'نقاط البيع' }) : i.kind === 'psp' ? M({ en: 'Payments', ar: 'المدفوعات' }) : M({ en: 'Tools', ar: 'أدوات' })}
              footer={<Pill tone={i.status === 'available' ? 'success' : 'neutral'} label={i.status === 'available' ? M({ en: 'Available', ar: 'متاح' }) : M({ en: 'Planned', ar: 'مخطط له' })} />} />
          </View>
        ))}
        {list.length === 0 ? (
          <Stack gap={1}><Text variant="body">{M({ en: 'Not listed? Tell us on the demo form and we’ll check.', ar: 'غير موجود؟ أخبرنا في نموذج طلب العرض وسنتحقق.' })}</Text></Stack>
        ) : null}
      </View>
      <Row><Text variant="caption" tone="text-muted">{M({ en: 'Brand names belong to their owners and are listed only to describe compatibility plans.', ar: 'الأسماء التجارية مملوكة لأصحابها وتُذكر فقط لوصف خطط التوافق.' })}</Text></Row>
      <CtaBand />
    </MarketingShell>
  );
}
