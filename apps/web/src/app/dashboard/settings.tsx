import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { activeCurrency, can, CURRENCIES, minorToInput, parseAmountToMinor, PayError, validateSettings, type CurrencyCode, type SettingsError } from '@app/core';
import { useI18n } from '@app/i18n';
import { dashboard } from '@app/api';
import { Banner, Button, Card, ChoiceGrid, Row, Stack, Text, TextField } from '@app/ui';
import { DashShell, LoadState, useL, useLoad, useSession } from '@/features/dashboard/kit';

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
    MIN_1_1000: { en: `Between ${activeCurrency()} 1 and ${activeCurrency()} 1,000.`, ar: `بين 1 و1,000 ${activeCurrency()}.` },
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
              <Text variant="caption" tone="text-muted">{`TRN ${s.data?.trn ?? ''} · ${L({ en: `Prices include ${(s.data?.vatRateBp ?? 500) / 100}% VAT`, ar: `الأسعار شاملة ضريبة القيمة المضافة ${(s.data?.vatRateBp ?? 500) / 100}%` })} · ${s.data?.currency ?? ''}`}</Text>
            </Stack>
          </Card>
          {s.data ? <CurrencyCard current={s.data.currency} vatRateBp={s.data.vatRateBp} lockedReason={s.data.currencyLockedReason} onDone={s.reload} /> : null}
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
              <View style={{ maxWidth: 220 }}><TextField ltr inputMode="decimal" label={`${L({ en: 'Smallest payment a guest can make', ar: 'أقل مبلغ يمكن للضيف دفعه' })} (${activeCurrency()})`} value={min} onChangeText={setMin} error={e('minPaymentMinor')} /></View>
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

/** Currency + VAT rate: owner only, refused while bills are open; prices keep their face value. */
function CurrencyCard({ current, vatRateBp, lockedReason, onDone }: { current: CurrencyCode; vatRateBp: number; lockedReason: 'open_bills' | null; onDone: () => void }) {
  const L = useL();
  const { session } = useSession();
  const { locale } = useI18n();
  const [pick, setPick] = useState<CurrencyCode>(current);
  const [vat, setVat] = useState(String(vatRateBp / 100));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);
  const owner = can(session?.role, 'venue.currency');
  const changing = pick !== current;
  const vatBp = Math.round(Number(vat.replace(',', '.')) * 100);
  const vatOk = Number.isInteger(vatBp) && vatBp >= 0 && vatBp <= 3000;
  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await dashboard.setCurrency(pick, vatBp);
      setMsg({ tone: 'success', text: changing
        ? L({ en: `Now trading in ${pick}. ${r.rescaledItems} menu prices kept their numbers: review them, nothing was converted.`, ar: `أصبحت العملة ${pick}. احتفظت ${r.rescaledItems} من أسعار القائمة بأرقامها: راجعها، لم يتم أي تحويل.` })
        : L({ en: 'VAT rate saved.', ar: 'تم حفظ نسبة الضريبة.' }) });
      setConfirm(false);
      onDone();
    } catch (e) {
      const code = e instanceof PayError ? e.code : 'UNKNOWN';
      setMsg({ tone: 'danger', text: code === 'CURRENCY_LOCKED' ? L({ en: 'Close or settle every open bill first.', ar: 'أغلق أو سدّد كل الفواتير المفتوحة أولًا.' }) : code === 'FORBIDDEN' ? L({ en: 'Only an owner can change this.', ar: 'يمكن للمالك فقط تغيير ذلك.' }) : `${L({ en: 'That did not work', ar: 'لم ينجح ذلك' })} (${code})` });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Stack gap={3}>
        <Text variant="h3">{L({ en: 'Currency and VAT', ar: 'العملة والضريبة' })}</Text>
        <ChoiceGrid label={L({ en: 'Currency', ar: 'العملة' })} columns={3} value={pick}
          onChange={(v) => { setPick(v); setConfirm(false); if (v !== current) setVat(String(CURRENCIES[v].suggestedVatBp / 100)); }}
          options={(Object.keys(CURRENCIES) as CurrencyCode[]).map((code) => ({ value: code, label: code, sublabel: CURRENCIES[code].name[locale === 'ar' ? 'ar' : 'en'] }))} />
        <View style={{ maxWidth: 220 }}>
          <TextField ltr inputMode="decimal" label={L({ en: 'VAT rate (%)', ar: 'نسبة الضريبة (%)' })} value={vat} onChangeText={setVat}
            error={vatOk ? null : L({ en: 'Between 0 and 30%.', ar: 'بين 0 و30%.' })}
            hint={changing ? L({ en: `Suggested for ${pick}: ${CURRENCIES[pick].suggestedVatBp / 100}%. Confirm with your tax adviser.`, ar: `المقترح لـ ${pick}: ${CURRENCIES[pick].suggestedVatBp / 100}%. أكّد مع مستشارك الضريبي.` }) : undefined} />
        </View>
        {lockedReason && changing ? <Banner tone="warning" body={L({ en: 'There are open bills. Settle or close them before changing currency.', ar: 'هناك فواتير مفتوحة. سدّدها أو أغلقها قبل تغيير العملة.' })} /> : null}
        {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
        {!owner ? <Text variant="caption" tone="text-muted">{L({ en: 'Only an owner can change currency or VAT.', ar: 'يمكن للمالك فقط تغيير العملة أو الضريبة.' })}</Text>
          : !confirm ? (
            <View style={{ alignSelf: 'flex-start' }}>
              <Button variant="secondary" label={changing ? L({ en: `Switch to ${pick}`, ar: `التحويل إلى ${pick}` }) : L({ en: 'Save VAT rate', ar: 'حفظ نسبة الضريبة' })}
                disabled={!vatOk || (!changing && vatBp === vatRateBp)} onPress={() => (changing ? setConfirm(true) : void run())} />
            </View>
          ) : (
            <Stack gap={2}>
              <Banner tone="warning" body={L({ en: `Every price, receipt and report will be in ${pick}. Menu prices keep their numbers (${current} 42.00 becomes ${pick} 42${CURRENCIES[pick].decimals === 3 ? '.000' : '.00'}); no exchange rate is applied. Past payments stay in ${current}.`, ar: `ستكون كل الأسعار والإيصالات والتقارير بعملة ${pick}. تحتفظ أسعار القائمة بأرقامها دون تطبيق سعر صرف. تبقى المدفوعات السابقة بعملة ${current}.` })} />
              <Row gap={2}>
                <Button variant="danger" label={L({ en: `Yes, switch to ${pick}`, ar: `نعم، التحويل إلى ${pick}` })} loading={busy} onPress={() => void run()} />
                <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setConfirm(false)} />
              </Row>
            </Stack>
          )}
      </Stack>
    </Card>
  );
}
