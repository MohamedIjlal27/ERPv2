import { useState } from 'react';
import { View } from 'react-native';
import { dashboard, type DeviceKind, type DeviceRow } from '@app/api';
import { Banner, Button, Card, Pill, Row, Segmented, Stack, Text, TextField } from '@app/ui';
import { DashShell, LoadState, fmtDateTime, useL, useLoad } from '@/features/dashboard/kit';
import { useI18n } from '@app/i18n';

const KIND: Record<DeviceKind, { en: string; ar: string }> = {
  softpos_phone: { en: 'Phone as card terminal', ar: 'هاتف كجهاز دفع' },
  card_reader: { en: 'Countertop card reader', ar: 'قارئ بطاقات للكاونتر' },
  printer: { en: 'Receipt printer', ar: 'طابعة إيصالات' },
  kitchen_screen: { en: 'Kitchen screen', ar: 'شاشة المطبخ' },
};

/** S69 device registry: every phone, reader, printer and screen that can act for this venue. */
export default function Devices() {
  const L = useL();
  const { locale } = useI18n();
  const s = useLoad(() => dashboard.devices(), []);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<DeviceKind>('softpos_phone');
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<DeviceRow | null>(null);

  const add = async () => {
    setErr(null);
    try { const d = await dashboard.registerDevice(name, kind); setFresh(d); setName(''); s.reload(); }
    catch { setErr(L({ en: 'Give the device a name (2–60 characters).', ar: 'أدخل اسمًا للجهاز (من 2 إلى 60 حرفًا).' })); }
  };

  return (
    <DashShell title={{ en: 'Devices', ar: 'الأجهزة' }} requires="pos.manage">
      <Stack gap={4}>
        <Banner tone="info" body={L({ en: 'Only registered devices act for your venue. Add a device, then type its code on the device within 15 minutes. Disable a lost phone here and it stops working at once. Card acceptance on a phone needs a certified payment partner: until then devices use the demo terminal.', ar: 'الأجهزة المسجّلة فقط تعمل باسم منشأتك. أضف جهازًا ثم اكتب رمزه على الجهاز خلال 15 دقيقة. عطّل الهاتف المفقود من هنا ويتوقف فورًا. قبول البطاقات على الهاتف يحتاج شريك دفع معتمدًا: حتى ذلك الحين تستخدم الأجهزة جهاز العرض التجريبي.' })} />
        <Card>
          <Stack gap={3}>
            <Text variant="h3" level={2}>{L({ en: 'Add a device', ar: 'إضافة جهاز' })}</Text>
            {err ? <Banner tone="danger" body={err} /> : null}
            <TextField label={L({ en: 'Name (for example “Terrace phone”)', ar: 'الاسم (مثل «هاتف التراس»)' })} value={name} onChangeText={setName} />
            <Segmented<DeviceKind> label={L({ en: 'Kind', ar: 'النوع' })} value={kind} onChange={setKind} columns={2}
              options={(Object.keys(KIND) as DeviceKind[]).map((k) => ({ value: k, label: L(KIND[k]) }))} />
            <Row><Button label={L({ en: 'Create pairing code', ar: 'إنشاء رمز الربط' })} onPress={() => void add()} /></Row>
            {fresh?.pairingCode ? (
              <Banner tone="success" title={L({ en: `Pairing code for ${fresh.name}`, ar: `رمز ربط ${fresh.name}` })} body={`${fresh.pairingCode} · ${L({ en: 'valid for 15 minutes, works once', ar: 'صالح 15 دقيقة، لمرة واحدة' })}`} />
            ) : null}
          </Stack>
        </Card>
        <LoadState state={s}>
          <Stack gap={2}>
            {(s.data ?? []).map((d) => <DeviceCard key={d.id} d={d} locale={locale} onChange={s.reload} />)}
            {s.data?.length === 0 ? <Text variant="body" tone="text-muted">{L({ en: 'No devices yet.', ar: 'لا توجد أجهزة بعد.' })}</Text> : null}
          </Stack>
        </LoadState>
      </Stack>
    </DashShell>
  );
}

function DeviceCard({ d, locale, onChange }: { d: DeviceRow; locale: string; onChange: () => void }) {
  const L = useL();
  const [confirm, setConfirm] = useState(false);
  const expired = d.status === 'pairing' && !d.pairingCode;
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 220, gap: 2 }}>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <Text variant="body" weight="semibold">{d.name}</Text>
            <Pill tone={d.status === 'active' ? 'success' : d.status === 'pairing' ? 'warning' : 'neutral'} label={d.status === 'active' ? L({ en: 'Active', ar: 'نشط' }) : d.status === 'pairing' ? (expired ? L({ en: 'Code expired', ar: 'انتهى الرمز' }) : L({ en: 'Waiting to pair', ar: 'بانتظار الربط' })) : L({ en: 'Disabled', ar: 'معطّل' })} />
          </Row>
          <Text variant="caption" tone="text-muted">{`${L(KIND[d.kind])} · ${d.adapter}${d.platform ? ` · ${d.platform}` : ''}${d.lastSeenAt ? ` · ${L({ en: 'last seen', ar: 'آخر ظهور' })} ${fmtDateTime(d.lastSeenAt, locale)}` : ''}`}</Text>
          {d.pairingCode ? <Text variant="label" weight="semibold">{`${L({ en: 'Code', ar: 'الرمز' })}: ${d.pairingCode}`}</Text> : null}
        </View>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {d.status === 'active' ? <Button size="sm" variant="secondary" label={L({ en: 'Disable', ar: 'تعطيل' })} accessibilityLabel={L({ en: `Disable ${d.name}`, ar: `تعطيل ${d.name}` })} onPress={() => void dashboard.setDeviceStatus(d.id, 'disabled').then(onChange)} /> : null}
          {d.status === 'disabled' ? <Button size="sm" variant="secondary" label={L({ en: 'Enable', ar: 'تفعيل' })} accessibilityLabel={L({ en: `Enable ${d.name}`, ar: `تفعيل ${d.name}` })} onPress={() => void dashboard.setDeviceStatus(d.id, 'active').then(onChange)} /> : null}
          {confirm ? (
            <>
              <Button size="sm" variant="danger" label={L({ en: 'Remove for good', ar: 'إزالة نهائية' })} onPress={() => void dashboard.removeDevice(d.id).then(onChange)} />
              <Button size="sm" variant="ghost" label={L({ en: 'Keep', ar: 'إبقاء' })} onPress={() => setConfirm(false)} />
            </>
          ) : <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'إزالة' })} accessibilityLabel={L({ en: `Remove ${d.name}`, ar: `إزالة ${d.name}` })} onPress={() => setConfirm(true)} />}
        </Row>
      </Row>
    </Card>
  );
}
