import { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { Copy, MessageCircle } from 'lucide-react-native';
import { parseAmountToMinor, activeCurrency } from '@app/core';
import { dashboard, type LinkRow } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Segmented, Stack, Text, TextField, useTheme } from '@app/ui';
import { DashShell, DataTable, LoadState, fmtDateTime, useL, useLoad } from '@/features/dashboard/kit';

const url = (code: string) => `${Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : ''}/l/${code}`;

/** S63 payment links: create (fixed or open amount, expiry), share, cancel. */
export default function Links() {
  const L = useL();
  const { c } = useTheme();
  const { locale, money } = useI18n();
  const s = useLoad(() => dashboard.listLinks(), []);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [kind, setKind] = useState<'fixed' | 'open'>('fixed');
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [created, setCreated] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const minor = parseAmountToMinor(amount);
  const valid = title.trim().length > 2 && (minor !== null && minor >= 100);

  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { code } = await dashboard.createLink({
        title, description: desc.trim() || null,
        amountMinor: kind === 'fixed' ? minor : null, minAmountMinor: kind === 'open' ? minor : null, expiresInDays: Number(days),
      });
      setCreated(code);
      setTitle(''); setDesc(''); setAmount('');
    } catch {
      setErr(L({ en: "Couldn't create the link. Check the fields.", ar: 'تعذّر إنشاء الرابط. تحقق من الحقول.' }));
    } finally {
      setBusy(false);
    }
  };

  const share = (code: string, t: string) => {
    // Opens WhatsApp with a prefilled message; staff choose the recipient themselves.
    const text = encodeURIComponent(`${t}: ${url(code)}`);
    void Linking.openURL(`https://wa.me/?text=${text}`);
  };
  const sms = (code: string, t: string) => { void Linking.openURL(`sms:?&body=${encodeURIComponent(`${t}: ${url(code)}`)}`); };
  const mail = (code: string, t: string) => { void Linking.openURL(`mailto:?subject=${encodeURIComponent(t)}&body=${encodeURIComponent(`${t}\n${url(code)}`)}`); };
  const copy = (code: string) => { if (Platform.OS === 'web') void navigator.clipboard?.writeText(url(code)); };

  return (
    <DashShell title={{ en: 'Payment links', ar: 'روابط الدفع' }} requires="links.manage">
      <Stack gap={4}>
        <Card>
          <Stack gap={3}>
            <Text variant="h3">{L({ en: 'New link', ar: 'رابط جديد' })}</Text>
            {created ? (
              <Banner tone="success" title={L({ en: 'Link ready', ar: 'الرابط جاهز' })} body={url(created)}
                action={<Row gap={2}><Button size="sm" variant="secondary" icon={<Copy size={16} color={c.text} />} label={L({ en: 'Copy', ar: 'نسخ' })} onPress={() => copy(created)} /><Button size="sm" variant="secondary" icon={<MessageCircle size={16} color={c.text} />} label="WhatsApp" onPress={() => share(created, 'Payment')} /><Button size="sm" variant="secondary" label="SMS" onPress={() => sms(created, 'Payment')} /><Button size="sm" variant="secondary" label={L({ en: 'Email', ar: 'البريد' })} onPress={() => mail(created, 'Payment')} /></Row>} />
            ) : null}
            {err ? <Banner tone="danger" body={err} /> : null}
            <TextField label={L({ en: 'What is it for?', ar: 'ما الغرض منه؟' })} value={title} onChangeText={setTitle} />
            <TextField label={L({ en: 'Details for the guest (optional)', ar: 'تفاصيل للضيف (اختياري)' })} value={desc} onChangeText={setDesc} multiline />
            <Segmented label={L({ en: 'Amount', ar: 'المبلغ' })} value={kind} onChange={setKind}
              options={[{ value: 'fixed', label: L({ en: 'Fixed amount', ar: 'مبلغ محدد' }) }, { value: 'open', label: L({ en: 'Guest chooses (deposit)', ar: 'يختار الضيف (عربون)' }) }]} />
            <View style={{ maxWidth: 240 }}>
              <TextField ltr inputMode="decimal" label={kind === 'fixed' ? `${L({ en: 'Amount', ar: 'المبلغ' })} (${activeCurrency()})` : L({ en: 'Minimum in AED', ar: 'الحد الأدنى بالدرهم' })} value={amount} onChangeText={setAmount}
                error={amount && (minor === null || minor < 100) ? `${L({ en: 'At least', ar: 'على الأقل' })} ${activeCurrency()} 1` : null} />
            </View>
            <Segmented label={L({ en: 'Expires after', ar: 'ينتهي بعد' })} value={days} onChange={setDays}
              options={[{ value: '1', label: L({ en: '1 day', ar: 'يوم' }) }, { value: '7', label: L({ en: '7 days', ar: '7 أيام' }) }, { value: '30', label: L({ en: '30 days', ar: '30 يومًا' }) }]} />
            <Button label={L({ en: 'Create link', ar: 'إنشاء الرابط' })} disabled={!valid} loading={busy} onPress={() => void create()} />
          </Stack>
        </Card>
        <LoadState state={s}>
          <DataTable<LinkRow>
            caption={L({ en: 'Payment links', ar: 'روابط الدفع' })}
            rows={s.data ?? []}
            rowKey={(r) => r.code}
            empty={L({ en: 'No payment links yet.', ar: 'لا توجد روابط دفع بعد.' })}
            columns={[
              { key: 'title', label: L({ en: 'Link', ar: 'الرابط' }), width: 220, render: (r) => <Stack gap={0}><Text variant="label" weight="semibold">{r.title}</Text><Text variant="caption" tone="text-muted">{`/l/${r.code}`}</Text></Stack> },
              { key: 'amount', label: L({ en: 'Amount', ar: 'المبلغ' }), width: 130, end: true, render: (r) => r.amountMinor === null ? <Text variant="label" tone="text-muted">{L({ en: 'Guest chooses', ar: 'يختار الضيف' })}</Text> : <AmountText minor={r.amountMinor} variant="label" /> },
              { key: 'paid', label: L({ en: 'Paid', ar: 'المدفوع' }), width: 120, end: true, render: (r) => <Text variant="label">{money(r.paidMinor)}</Text> },
              { key: 'exp', label: L({ en: 'Expires', ar: 'ينتهي' }), width: 170, render: (r) => <Text variant="label" weight="regular">{fmtDateTime(r.expiresAt, locale)}</Text> },
              { key: 'status', label: L({ en: 'Status', ar: 'الحالة' }), width: 120, render: (r) => <Pill tone={r.status === 'active' ? 'info' : r.status === 'paid' ? 'success' : 'neutral'} label={L({ active: { en: 'Active', ar: 'نشط' }, paid: { en: '✓ Paid', ar: '✓ مدفوع' }, expired: { en: 'Expired', ar: 'منتهي' }, cancelled: { en: 'Cancelled', ar: 'ملغى' } }[r.status])} /> },
              { key: 'act', label: '', width: 220, render: (r) => r.status === 'active' ? (
                <Row gap={1}>
                  <Button size="sm" variant="ghost" label={L({ en: 'Copy', ar: 'نسخ' })} onPress={() => copy(r.code)} />
                  <Button size="sm" variant="ghost" label="WhatsApp" accessibilityLabel={`WhatsApp ${r.title}`} onPress={() => share(r.code, r.title)} /><Button size="sm" variant="ghost" label="SMS" accessibilityLabel={`SMS ${r.title}`} onPress={() => sms(r.code, r.title)} /><Button size="sm" variant="ghost" label={L({ en: 'Email', ar: 'البريد' })} accessibilityLabel={`${L({ en: 'Email', ar: 'البريد' })} ${r.title}`} onPress={() => mail(r.code, r.title)} />
                  <Button size="sm" variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => void dashboard.cancelLink(r.code)} />
                </Row>
              ) : null },
            ]}
          />
        </LoadState>
      </Stack>
    </DashShell>
  );
}
