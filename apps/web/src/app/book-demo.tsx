import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { PayError } from '@app/core';
import { api, type LeadInput } from '@app/api';
import { Banner, Button, Card, ChoiceGrid, Row, Stack, Text, TextField, space, useTheme } from '@app/ui';
import { MarketingShell, Section, useM } from '@/components/MarketingShell';

const PRODUCTS = ['Pay at the table', 'Order from the table', 'Live menu', 'Payment links', 'Phone as a terminal', 'Rewards'];

/** S94 demo request. Stores a lead (consent required); nothing is sent anywhere in the demo build. */
export default function BookDemo() {
  const M = useM();
  const { c } = useTheme();
  const [f, setF] = useState<LeadInput>({ name: '', venueName: '', phone: '+971', email: '', city: 'Dubai', tablesBucket: '11-20', products: ['Pay at the table'], posSystem: '', consentContact: false });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof LeadInput>(k: K, v: LeadInput[K]) => setF({ ...f, [k]: v });
  const valid = f.name.trim().length > 1 && f.venueName.trim().length > 1 && f.phone.replace(/\D/g, '').length >= 9 && f.consentContact;

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.createLead(f);
      setDone(true);
    } catch (e) {
      setErr(e instanceof PayError ? M({ en: 'Please check your details.', ar: 'يرجى التحقق من بياناتك.' }) : M({ en: 'That didn’t go through. Try again.', ar: 'لم يتم الإرسال. حاول مرة أخرى.' }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MarketingShell>
      <Section hero eyebrow={M({ en: 'Book a demo', ar: 'احجز عرضًا' })} title={M({ en: 'Talk to us for 20 minutes', ar: 'تحدث معنا لمدة 20 دقيقة' })}
        body={M({ en: 'Tell us about your venue. We’ll call you to set up a sample table with your own dishes.', ar: 'أخبرنا عن منشأتك. سنتصل بك لتجهيز طاولة تجريبية بأطباقك.' })} />
      {done ? (
        <Banner tone="success" title={M({ en: 'Thanks, we have it.', ar: 'شكرًا، وصلنا طلبك.' })} body={M({ en: 'We’ll call within one working day (Sunday to Friday) to book a time.', ar: 'سنتصل خلال يوم عمل واحد (من الأحد إلى الجمعة) لتحديد موعد.' })} />
      ) : (
        <Card style={{ maxWidth: 720 }}>
          <Stack gap={4}>
            {err ? <Banner tone="danger" body={err} /> : null}
            <Row gap={3} style={{ flexWrap: 'wrap' }}>
              <View style={{ flexGrow: 1, minWidth: 240 }}><TextField label={M({ en: 'Your name', ar: 'اسمك' })} value={f.name} onChangeText={(v) => set('name', v)} autoComplete="name" /></View>
              <View style={{ flexGrow: 1, minWidth: 240 }}><TextField label={M({ en: 'Venue name', ar: 'اسم المنشأة' })} value={f.venueName} onChangeText={(v) => set('venueName', v)} /></View>
            </Row>
            <Row gap={3} style={{ flexWrap: 'wrap' }}>
              <View style={{ flexGrow: 1, minWidth: 240 }}><TextField ltr label={M({ en: 'Mobile number', ar: 'رقم الجوال' })} value={f.phone} onChangeText={(v) => set('phone', v)} inputMode="tel" autoComplete="tel" /></View>
              <View style={{ flexGrow: 1, minWidth: 240 }}><TextField ltr label={M({ en: 'Email (optional)', ar: 'البريد الإلكتروني (اختياري)' })} value={f.email} onChangeText={(v) => set('email', v)} inputMode="email" autoComplete="email" /></View>
            </Row>
            <Stack gap={2}>
              <Text variant="label">{M({ en: 'City', ar: 'المدينة' })}</Text>
              <ChoiceGrid label="city" columns={4} value={f.city} onChange={(v) => set('city', v)} options={['Dubai', 'Abu Dhabi', 'Sharjah', 'Other'].map((x) => ({ value: x, label: x }))} />
            </Stack>
            <Stack gap={2}>
              <Text variant="label">{M({ en: 'How many tables?', ar: 'كم عدد الطاولات؟' })}</Text>
              <ChoiceGrid<LeadInput['tablesBucket']> label="tables" columns={5} value={f.tablesBucket} onChange={(v) => set('tablesBucket', v)}
                options={[{ value: 'none', label: M({ en: 'No tables', ar: 'بدون طاولات' }) }, { value: '0-10', label: '1–10' }, { value: '11-20', label: '11–20' }, { value: '21-40', label: '21–40' }, { value: '40+', label: '40+' }]} />
            </Stack>
            <Stack gap={2}>
              <Text variant="label">{M({ en: 'What are you interested in?', ar: 'ما الذي يهمك؟' })}</Text>
              <Row gap={2} style={{ flexWrap: 'wrap' }}>
                {PRODUCTS.map((p) => {
                  const on = f.products.includes(p);
                  return (
                    <Pressable key={p} role="checkbox" aria-checked={on} onPress={() => set('products', on ? f.products.filter((x) => x !== p) : [...f.products, p])}
                      style={{ minHeight: 44, paddingHorizontal: space[3], flexDirection: 'row', alignItems: 'center', gap: space[2], borderRadius: 999, borderWidth: 1, borderColor: on ? c.accent : c['border-input'], backgroundColor: on ? c['accent-soft'] : c.surface }}>
                      {on ? <Check size={16} color={c['on-accent-soft']} /> : null}
                      <Text variant="label" tone={on ? 'on-accent-soft' : 'text'}>{p}</Text>
                    </Pressable>
                  );
                })}
              </Row>
            </Stack>
            <TextField label={M({ en: 'Which POS do you use? (optional)', ar: 'ما نظام نقاط البيع لديك؟ (اختياري)' })} value={f.posSystem} onChangeText={(v) => set('posSystem', v)} />
            <Pressable role="checkbox" aria-checked={f.consentContact} testID="lead-consent" onPress={() => set('consentContact', !f.consentContact)} style={{ flexDirection: 'row', gap: space[3], alignItems: 'flex-start', minHeight: 44 }}>
              <View style={{ width: 22, height: 22, borderRadius: 4, borderWidth: 2, marginTop: 2, borderColor: f.consentContact ? c.accent : c['border-input'], backgroundColor: f.consentContact ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {f.consentContact ? <Check size={14} color={c['on-accent']} /> : null}
              </View>
              <Text variant="label" weight="regular" style={{ flex: 1 }}>{M({ en: 'You can contact me about this demo by phone, WhatsApp or email. Nothing else, no mailing list.', ar: 'يمكنكم التواصل معي بخصوص هذا العرض عبر الهاتف أو واتساب أو البريد الإلكتروني. لا شيء آخر ولا قوائم بريدية.' })}</Text>
            </Pressable>
            <Button size="lg" testID="lead-submit" label={M({ en: 'Request my demo', ar: 'اطلب العرض' })} disabled={!valid} loading={busy} onPress={() => void submit()} />
          </Stack>
        </Card>
      )}
    </MarketingShell>
  );
}
