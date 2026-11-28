import { useState } from 'react';
import { Platform, Pressable, Share, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { rewards, type ConsentPurpose } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Card, Row, Stack, Text, TextField, useTheme } from '@app/ui';
import { ErrorBox, Loading, Screen, fmtDate, useL, useLoad, useMe } from '@/features/kit';

const LABEL: Record<ConsentPurpose, { en: string; ar: string }> = {
  service: { en: 'Run my membership', ar: 'إدارة عضويتي' },
  marketing: { en: 'Offers and news', ar: 'العروض والأخبار' },
  analytics: { en: 'Usage statistics', ar: 'إحصاءات الاستخدام' },
  partner_sharing: { en: 'Share my visits with venues', ar: 'مشاركة زياراتي مع المطاعم' },
};

/** S88 consents (append-only history), data export, account deletion. */
export default function Privacy() {
  const L = useL();
  const { c } = useTheme();
  const { locale, isRTL } = useI18n();
  const router = useRouter();
  const { refresh } = useMe();
  const s = useLoad(() => rewards.consents(), []);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [exported, setExported] = useState(false);
  const word = L({ en: 'DELETE', ar: 'حذف' });

  const doExport = async () => {
    const json = await rewards.exportData();
    if (Platform.OS === 'web') {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my-data.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else {
      await Share.share({ message: json });
    }
    setExported(true);
  };

  return (
    <Screen title={L({ en: 'Privacy and your data', ar: 'الخصوصية وبياناتك' })}
      right={<Pressable role="button" aria-label={L({ en: 'Back', ar: 'رجوع' })} onPress={() => router.back()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><ArrowLeft color={c.text} size={22} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} /></Pressable>}>
      {s.error ? <ErrorBox code={s.error} onRetry={s.reload} /> : !s.data ? <Loading rows={4} /> : (
        <Card>
          <Stack gap={3}>
            {s.data.map((cs) => (
              <Row key={cs.purpose} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="body" weight="semibold">{L(LABEL[cs.purpose])}</Text>
                  <Text variant="caption" tone="text-muted">{cs.purpose === 'service' ? L({ en: 'Needed for the membership to work. To stop it, delete your account.', ar: 'ضروري لعمل العضوية. لإيقافه احذف حسابك.' }) : cs.at ? L({ en: `Last changed ${fmtDate(cs.at, locale)}`, ar: `آخر تغيير ${fmtDate(cs.at, locale)}` }) : L({ en: 'Off', ar: 'غير مفعّل' })}</Text>
                </View>
                <Switch value={cs.granted} disabled={cs.purpose === 'service'} testID={`switch-${cs.purpose}`}
                  onValueChange={(v) => { if (cs.purpose !== 'service') void rewards.setConsent(cs.purpose, v).then(s.reload); }}
                  trackColor={{ true: c.accent, false: c['border-input'] }} accessibilityLabel={L(LABEL[cs.purpose])} />
              </Row>
            ))}
          </Stack>
        </Card>
      )}
      <Card>
        <Stack gap={2}>
          <Text variant="h3">{L({ en: 'Download my data', ar: 'تنزيل بياناتي' })}</Text>
          <Text variant="caption" tone="text-muted">{L({ en: 'Your profile, membership, choices, vouchers, points and payments, as a file.', ar: 'ملفك الشخصي وعضويتك واختياراتك وقسائمك ونقاطك ومدفوعاتك في ملف واحد.' })}</Text>
          {exported ? <Banner tone="success" body={L({ en: 'Your data file is ready.', ar: 'ملف بياناتك جاهز.' })} /> : null}
          <Button variant="secondary" testID="export" label={L({ en: 'Download', ar: 'تنزيل' })} onPress={() => void doExport()} />
        </Stack>
      </Card>
      <Card style={{ borderColor: c.danger }}>
        <Stack gap={2}>
          <Text variant="h3" tone="danger">{L({ en: 'Delete my account', ar: 'حذف حسابي' })}</Text>
          <Text variant="caption" tone="text-muted">{L({ en: "This removes your profile, vouchers and points and cancels your membership. Venues keep payment records they're required to keep, without your name. This can't be undone.", ar: 'يؤدي هذا إلى حذف ملفك وقسائمك ونقاطك وإلغاء عضويتك. تحتفظ المطاعم بسجلات الدفع المطلوبة قانونًا دون اسمك. لا يمكن التراجع عن ذلك.' })}</Text>
          <TextField label={L({ en: `Type ${word} to confirm`, ar: `اكتب ${word} للتأكيد` })} value={confirmText} onChangeText={setConfirmText} />
          <Button variant="danger" testID="delete-account" disabled={confirmText.trim() !== word} loading={deleting} label={L({ en: 'Delete account', ar: 'حذف الحساب' })}
            onPress={() => { setDeleting(true); void rewards.deleteAccount().then(() => { refresh(); router.replace('/welcome'); }).finally(() => setDeleting(false)); }} />
        </Stack>
      </Card>
    </Screen>
  );
}
