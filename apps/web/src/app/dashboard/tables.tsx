import { useEffect, useState } from 'react';
import { Image, Platform, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import QRCode from 'qrcode';
import { Printer } from 'lucide-react-native';
import { can, PayError } from '@app/core';
import { dashboard, type StaffRow, type TableRow } from '@app/api';
import { AmountText, Banner, Button, Card, ChoiceGrid, Pill, Row, Segmented, Stack, Text, TextField, space, useTheme } from '@app/ui';
import { DashShell, LoadState, useL, useLoad, useSession } from '@/features/dashboard/kit';

const origin = () => (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://example.invalid');

function Qr({ token, size = 132, label }: { token: string; size?: number; label: string }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toDataURL(`${origin()}/t/${token}`, { margin: 4, width: size * 2, errorCorrectionLevel: 'M' }).then(setUri).catch(() => setUri(null));
  }, [token, size]);
  return uri ? <Image source={{ uri }} style={{ width: size, height: size }} accessibilityLabel={label} /> : <View style={{ width: size, height: size }} />;
}

/** S53 tables & QR codes (+ ?print=1 printable sheet). */
export default function Tables() {
  const { print } = useLocalSearchParams<{ print?: string }>();
  return print ? <PrintSheet /> : <TablesScreen />;
}

function TablesScreen() {
  const L = useL();
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const manage = can(session?.role, 'tables.manage');
  const s = useLoad(() => dashboard.listTables(), []);
  const staff = useLoad<StaffRow[]>(() => (manage ? dashboard.listStaff() : Promise.resolve([])), [manage]);
  const [label, setLabel] = useState('');
  const [area, setArea] = useState('Indoor');
  const [kind, setKind] = useState<'table' | 'counter'>('table');
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const add = async () => {
    setErr(null);
    try {
      await dashboard.addTable(label, area, kind);
      setLabel('');
    } catch (e) {
      const code = e instanceof PayError ? e.code : 'UNKNOWN';
      setErr(code === 'EXCEEDS_REMAINING' ? L({ en: 'A table with that name already exists.', ar: 'توجد طاولة بهذا الاسم بالفعل.' }) : L({ en: 'Use 1 to 12 characters.', ar: 'استخدم من 1 إلى 12 حرفًا.' }));
    }
  };

  const waiters = (staff.data ?? []).filter((x) => x.active && x.role === 'waiter');

  return (
    <DashShell title={{ en: 'Tables & QR codes', ar: 'الطاولات ورموز QR' }} requires="payments.view"
      action={<Button variant="secondary" icon={<Printer size={18} color={c.text} />} label={L({ en: 'Print QR sheet', ar: 'طباعة رموز QR' })} onPress={() => router.push('/dashboard/tables?print=1')} />}>
      <Stack gap={4}>
        {manage ? (
          <Card>
            <Row gap={3} style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <View style={{ minWidth: 160, flexGrow: 1 }}><TextField label={L({ en: 'New table name or number', ar: 'اسم أو رقم الطاولة الجديدة' })} value={label} onChangeText={setLabel} error={err} /></View>
              <View style={{ minWidth: 160, flexGrow: 1 }}><TextField label={L({ en: 'Area', ar: 'المنطقة' })} value={area} onChangeText={setArea} /></View>
              <Segmented<'table' | 'counter'> label={L({ en: 'Kind', ar: 'النوع' })} value={kind} onChange={setKind} columns={2}
                options={[{ value: 'table', label: L({ en: 'Table', ar: 'طاولة' }) }, { value: 'counter', label: L({ en: 'Pickup counter', ar: 'كاونتر استلام' }) }]} />
              <Button label={kind === 'counter' ? L({ en: 'Add counter', ar: 'إضافة كاونتر' }) : L({ en: 'Add table', ar: 'إضافة طاولة' })} disabled={!label.trim()} onPress={() => void add()} />
            </Row>
          </Card>
        ) : null}
        <LoadState state={s} rows={6}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
            {(s.data ?? []).map((t: TableRow) => (
              <Card key={t.id} style={{ width: 260, flexGrow: 1 }}>
                <Stack gap={2}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text variant="h3">{`${L({ en: 'Table', ar: 'طاولة' })} ${t.label}`}</Text>
                    {t.openBill ? <Pill tone={t.openBill.status === 'part_paid' ? 'warning' : 'info'} label={t.openBill.status === 'part_paid' ? L({ en: 'Part paid', ar: 'مدفوعة جزئيًا' }) : L({ en: 'Open', ar: 'مفتوحة' })} /> : <Pill tone="neutral" label={L({ en: 'Free', ar: 'متاحة' })} />}
                  </Row>
                  <Text variant="caption" tone="text-muted">{`${t.area} · ${L({ en: 'Server', ar: 'النادل' })}: ${t.staffName ?? '–'}`}</Text>
                  {t.openBill ? <Text variant="label" weight="regular"><AmountText minor={t.openBill.paidMinor} variant="label" weight="regular" />{' / '}<AmountText minor={t.openBill.totalMinor} variant="label" /></Text> : null}
                  <Qr token={t.qrToken} label={L({ en: `QR code for table ${t.label}`, ar: `رمز QR للطاولة ${t.label}` })} />
                  <Text variant="caption" tone="text-muted">{`/t/${t.qrToken}`}</Text>
                  {manage ? (
                    editing === t.id ? (
                      <ChoiceGrid label={L({ en: 'Assign server', ar: 'تعيين النادل' })} columns={2} value={t.staffId ?? 'none'}
                        onChange={(v) => { void dashboard.assignServer(t.id, v === 'none' ? null : v); setEditing(null); }}
                        options={[...waiters.map((w) => ({ value: w.id, label: w.name })), { value: 'none', label: L({ en: 'Nobody', ar: 'لا أحد' }) }]} />
                    ) : (
                      <Button size="sm" variant="ghost" label={L({ en: 'Change server', ar: 'تغيير النادل' })} onPress={() => setEditing(t.id)} />
                    )
                  ) : null}
                </Stack>
              </Card>
            ))}
          </View>
        </LoadState>
      </Stack>
    </DashShell>
  );
}

function PrintSheet() {
  const L = useL();
  const s = useLoad(() => dashboard.listTables(), []);
  return (
    <DashShell title={{ en: 'QR sheet', ar: 'ورقة رموز QR' }} requires="payments.view"
      action={<Button label={L({ en: 'Print', ar: 'طباعة' })} onPress={() => Platform.OS === 'web' && window.print()} />}>
      <Banner tone="info" title={L({ en: 'Prefer tap over scan? Use an NFC tag', ar: 'تفضّل اللمس على المسح؟ استخدم بطاقة NFC' })} body={L({ en: 'Write the link under each code onto an NTAG213 or NTAG215 sticker as a URL record (any free NFC writer app). A tap then opens the same page as the QR code. Not tested on physical tags yet.', ar: 'اكتب الرابط أسفل كل رمز على ملصق NTAG213 أو NTAG215 كسجل URL (بأي تطبيق مجاني لكتابة NFC). اللمس يفتح الصفحة نفسها كرمز QR. لم يُختبر على بطاقات فعلية بعد.' })} />
      <Banner tone="info" body={L({ en: 'Print on A4. Each code opens that table\'s bill. Laminate or use table stands; replace damaged codes from this page.', ar: 'اطبع على ورق A4. كل رمز يفتح فاتورة الطاولة. استخدم حوامل أو غلافًا واقيًا، واطبع بديلًا للرموز التالفة من هذه الصفحة.' })} />
      <LoadState state={s}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[6] }}>
          {(s.data ?? []).map((t) => (
            <View key={t.id} style={{ width: 200, alignItems: 'center', gap: space[2], padding: space[3], borderWidth: 1, borderStyle: 'dashed', borderColor: '#999' }}>
              <Qr token={t.qrToken} size={160} label={`Table ${t.label}`} />
              <Text variant="h3">{`${L({ en: 'Table', ar: 'طاولة' })} ${t.label}`}</Text>
              <Text variant="caption" tone="text-muted" align="center">{L({ en: 'Scan or tap to see the bill and pay', ar: 'امسح أو المس لعرض الفاتورة والدفع' })}</Text>
              <Text variant="caption" tone="text-muted" align="center" style={{ direction: 'ltr' } as never}>{`${typeof window !== 'undefined' ? window.location.host : ''}/t/${t.qrToken}`}</Text>
            </View>
          ))}
        </View>
      </LoadState>
    </DashShell>
  );
}
