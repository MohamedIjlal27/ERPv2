import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { minorToInput, parseAmountToMinor, validateSettings, type SettingsError } from '@app/core';
import { dashboard } from '@app/api';
import { Banner, Button, Card, ChoiceGrid, Row, Stack, Text, TextField } from '@app/ui';
import { DashShell, LoadState, useL, useLoad } from '@/features/dashboard/kit';

const pct = (bp: number) => String(bp / 100);
const toBp = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

/** S66 venue settings: tip presets, service charge, minimum payment, review routing. */
export default function Settings() {
  const L = useL();
  const s = useLoad(() => dashboard.getSettings(), []);
  const [tips, setTips] = useState(['', '', '']);
  const [service, setService] = useState('');
  const [min, setMin] = useState('');
  const [threshold, setThreshold] = useState<'3' | '4' | '5'>('4');
  const [reviewUrl, setReviewUrl] = useState('');
  const [errors, setErrors] = useState<SettingsError>({});
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = s.data;
    if (!d) return;
    setTips(d.tipPresetsBp.map(pct));
    setService(pct(d.serviceChargeBp));
    setMin(minorToInput(d.minPaymentMinor));
    setThreshold(String(d.reviewThreshold) as '3' | '4' | '5');
    setReviewUrl(d.reviewUrl ?? '');
  }, [s.data]);

  const input = () => ({
    tipPresetsBp: tips.map(toBp), serviceChargeBp: toBp(service), minPaymentMinor: parseAmountToMinor(min) ?? -1,
    reviewThreshold: Number(threshold), reviewUrl: reviewUrl.trim() || null,
  });

  const msg: Record<string, { en: string; ar: string }> = {
    THREE_PRESETS_0_50: { en: 'Three tips between 0 and 50%.', ar: 'ثلاث نسب بين 0 و50%.' },
    PRESETS_UNIQUE: { en: 'Use three different tip amounts.', ar: 'استخدم ثلاث نسب مختلفة.' },
    SERVICE_0_20: { en: 'Between 0 and 20%.', ar: 'بين 0 و20%.' },
    MIN_1_1000: { en: 'Between AED 1 and AED 1,000.', ar: 'بين 1 و1,000 درهم.' },
    HTTPS_URL: { en: 'Use a full https:// link.', ar: 'استخدم رابطًا كاملًا يبدأ بـ https://.' },
  };
  const e = (k: keyof SettingsError) => (errors[k] ? L(msg[errors[k]!] ?? { en: errors[k]!, ar: errors[k]! }) : null);

  const save = async () => {
    const i = input();
    const v = validateSettings(i);
    setErrors(v);
    setSaved(false);
    if (Object.keys(v).length) return;
    setBusy(true);
    try {
      await dashboard.saveSettings(i);
      setSaved(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashShell title={{ en: 'Settings', ar: 'الإعدادات' }} requires="settings.manage">
      <LoadState state={s}>
        <Stack gap={4}>
          {saved ? <Banner tone="success" body={L({ en: 'Saved. Guests see the new settings on their next page load.', ar: 'تم الحفظ. سيرى الضيوف الإعدادات الجديدة عند تحميل الصفحة التالية.' })} /> : null}
          <Card>
            <Stack gap={2}>
              <Text variant="h3">{s.data?.venueName}</Text>
              <Text variant="caption" tone="text-muted">{`TRN ${s.data?.trn ?? ''} · ${L({ en: 'Prices include 5% VAT', ar: 'الأسعار شاملة ضريبة القيمة المضافة 5%' })}`}</Text>
            </Stack>
          </Card>
          <Card>
            <Stack gap={3}>
              <Text variant="h3">{L({ en: 'Tips', ar: 'الإكراميات' })}</Text>
              <Row gap={3} style={{ flexWrap: 'wrap' }}>
                {tips.map((t, i) => (
                  <View key={i} style={{ width: 120 }}>
                    <TextField ltr inputMode="decimal" label={`${L({ en: 'Option', ar: 'خيار' })} ${i + 1} (%)`} value={t} onChangeText={(v) => setTips(tips.map((x, k) => (k === i ? v : x)))} />
                  </View>
                ))}
              </Row>
              {e('tipPresetsBp') ? <Text variant="caption" tone="danger">{e('tipPresetsBp')}</Text> : null}
              <Text variant="caption" tone="text-muted">{L({ en: '"No tip" is always shown with the same weight as the others, and no tip is ever preselected for the guest. There is no fee for guests paying by phone.', ar: 'يظهر خيار "بدون إكرامية" دائمًا بنفس وزن الخيارات الأخرى، ولا تُحدَّد أي إكرامية مسبقًا للضيف. لا توجد رسوم على الضيوف للدفع عبر الهاتف.' })}</Text>
            </Stack>
          </Card>
          <Card>
            <Stack gap={3}>
              <Text variant="h3">{L({ en: 'Charges and payments', ar: 'الرسوم والمدفوعات' })}</Text>
              <View style={{ maxWidth: 220 }}><TextField ltr inputMode="decimal" label={L({ en: 'Service charge (%)', ar: 'رسوم الخدمة (%)' })} value={service} onChangeText={setService} error={e('serviceChargeBp')} /></View>
              <View style={{ maxWidth: 220 }}><TextField ltr inputMode="decimal" label={L({ en: 'Smallest payment a guest can make (AED)', ar: 'أقل مبلغ يمكن للضيف دفعه (درهم)' })} value={min} onChangeText={setMin} error={e('minPaymentMinor')} /></View>
              <Banner tone="warning" body={L({ en: 'Check with your accountant how service charges and tips are treated for VAT before changing them.', ar: 'تحقق مع محاسبك من المعاملة الضريبية لرسوم الخدمة والإكراميات قبل تغييرها.' })} />
            </Stack>
          </Card>
          <Card>
            <Stack gap={3}>
              <Text variant="h3">{L({ en: 'Reviews', ar: 'التقييمات' })}</Text>
              <Text variant="label" weight="regular">{L({ en: 'Ask for a public review when the rating is at least:', ar: 'اطلب تقييمًا عامًا عندما يكون التقييم على الأقل:' })}</Text>
              <ChoiceGrid label={L({ en: 'Rating threshold', ar: 'حد التقييم' })} value={threshold} onChange={setThreshold} options={[{ value: '3', label: '3 ★' }, { value: '4', label: '4 ★' }, { value: '5', label: '5 ★' }]} />
              <TextField ltr label={L({ en: 'Public review link', ar: 'رابط التقييم العام' })} value={reviewUrl} onChangeText={setReviewUrl} error={e('reviewUrl')} />
              <Text variant="caption" tone="text-muted">{L({ en: 'Lower ratings stay private and alert your team.', ar: 'تبقى التقييمات الأقل خاصة وتنبّه فريقك.' })}</Text>
            </Stack>
          </Card>
          <Button label={L({ en: 'Save settings', ar: 'حفظ الإعدادات' })} loading={busy} onPress={() => void save()} />
        </Stack>
      </LoadState>
    </DashShell>
  );
}
