import { useCallback, useRef, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import { Camera } from 'lucide-react-native';
import { Banner, Button, Card, Stack, Text, TextField, radius, useTheme } from '@app/ui';
import { GUEST_URL, Screen, useL, useMe } from '@/features/kit';

/** Accepts a full table URL or a bare code; only our /t/{token} links are opened. */
export function tableToken(data: string): string | null {
  const s = data.trim();
  const m = s.match(/\/t\/([A-Za-z0-9_-]{3,64})(?:[/?#]|$)/);
  if (m?.[1]) return m[1];
  return /^[A-Za-z0-9_-]{3,64}$/.test(s) ? s : null;
}

/** S85 scan the table QR (camera, with permission states) or type the code; opens the guest page. */
export default function Scan() {
  const L = useL();
  const { c } = useTheme();
  const { me } = useMe();
  // camera runs only while this tab is visible
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const [perm, requestPerm] = useCameraPermissions();
  const [code, setCode] = useState('');
  const [bad, setBad] = useState(false);
  const handled = useRef(false);

  const open = (raw: string) => {
    const token = tableToken(raw);
    if (!token) { setBad(true); return; }
    setBad(false);
    void Linking.openURL(`${GUEST_URL}/t/${token}`);
  };

  return (
    <Screen title={L({ en: 'Scan & pay', ar: 'امسح وادفع' })}>
      {me?.isMember ? <Banner tone="success" body={L({ en: 'Your member discount is applied on the payment page when this venue has an offer.', ar: 'يُطبّق خصم عضويتك في صفحة الدفع إذا كان لدى المطعم عرض.' })} /> : null}
      <Card padded={false} style={{ overflow: 'hidden' }}>
        {!perm ? (
          <View style={{ height: 280 }} />
        ) : !perm.granted ? (
          <Stack gap={3} style={{ padding: 16, alignItems: 'center' }}>
            <Camera size={32} color={c.accent} />
            <Text variant="body" align="center">{L({ en: 'Allow camera access to scan the table code, or type the code below.', ar: 'اسمح بالوصول إلى الكاميرا لمسح رمز الطاولة، أو أدخل الرمز أدناه.' })}</Text>
            {perm.canAskAgain ? (
              <Button label={L({ en: 'Allow camera', ar: 'السماح بالكاميرا' })} onPress={() => void requestPerm()} />
            ) : (
              <Button variant="secondary" label={L({ en: 'Open settings', ar: 'فتح الإعدادات' })} onPress={() => void Linking.openSettings()} />
            )}
          </Stack>
        ) : focused ? (
          <View style={{ height: 320, borderRadius: radius.lg, overflow: 'hidden' }}>
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                if (handled.current) return;
                handled.current = true;
                open(data);
                setTimeout(() => { handled.current = false; }, 2500);
              }}
            />
          </View>
        ) : <View style={{ height: 320 }} />}
      </Card>
      {Platform.OS === 'web' ? <Text variant="caption" tone="text-muted">{L({ en: 'QR scanning in a browser depends on the browser; typing the code always works.', ar: 'يعتمد مسح رمز QR في المتصفح على نوع المتصفح؛ إدخال الرمز يعمل دائمًا.' })}</Text> : null}
      <TextField ltr testID="table-code" label={L({ en: 'Or type the table code', ar: 'أو أدخل رمز الطاولة' })} value={code} onChangeText={setCode}
        error={bad ? L({ en: "That doesn't look like a table code.", ar: 'لا يبدو هذا رمز طاولة.' }) : null} hint={L({ en: 'Demo: try demo-12', ar: 'تجريبي: جرّب demo-12' })} />
      <Button label={L({ en: 'Open table', ar: 'فتح الطاولة' })} testID="open-table" disabled={!code.trim()} onPress={() => open(code)} />
    </Screen>
  );
}
