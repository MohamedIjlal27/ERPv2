import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { PayError } from '@app/core';
import { pos } from '@app/api';
import { Banner, Card, ChoiceGrid, Stack, Text, space, useTheme } from '@app/ui';
import { LangToggle } from '@/components/GuestShell';
import { PinPad, useL, usePosSession } from '@/features/pos/kit';

const VENUE_OPTIONS = [
  { value: 'venue-demo', label: 'Harbour Lane Kitchen' },
  { value: 'venue-marina', label: 'Harbour Lane Café, Marina' },
];

/** POS lock screen: staff sign in with their PIN. The device belongs to one venue. */
export default function PosLock() {
  const L = useL();
  const { c } = useTheme();
  const router = useRouter();
  const { session, ready, setSession } = usePosSession();
  const [venue, setVenue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { setVenue(pos.deviceVenue()); }, []);
  useEffect(() => { if (ready && session) router.replace('/pos/register'); }, [ready, session, router]);

  const pins = venue ? pos.demoPins() : [];
  return (
    <View style={{ flex: 1, minHeight: '100%' as never, backgroundColor: c['surface-inverse'], alignItems: 'center', justifyContent: 'center', padding: space[4] }}>
      <Card style={{ width: '100%', maxWidth: 420 }}>
        <Stack gap={4}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text variant="h1">Halabill POS</Text>
            <LangToggle />
          </View>
          <Stack gap={2}>
            <Text variant="label" weight="semibold">{L({ en: 'This register belongs to', ar: 'نقطة البيع هذه تابعة لـ' })}</Text>
            <ChoiceGrid label={L({ en: 'Register venue', ar: 'منشأة نقطة البيع' })} columns={1} value={venue} options={VENUE_OPTIONS}
              onChange={(v) => { pos.setDeviceVenue(v); setVenue(v); setErr(null); }} />
          </Stack>
          <PinPad label={L({ en: 'Your PIN', ar: 'رمزك' })} busy={busy} error={err}
            onSubmit={async (pin) => {
              setBusy(true);
              setErr(null);
              try {
                setSession(await pos.pinSignIn(pin));
              } catch (e) {
                setErr(e instanceof PayError && e.code === 'FORBIDDEN' ? L({ en: 'PIN not recognised for this venue.', ar: 'الرمز غير معروف لهذه المنشأة.' }) : L({ en: 'Could not sign in. Try again.', ar: 'تعذّر تسجيل الدخول. حاول مرة أخرى.' }));
              } finally {
                setBusy(false);
              }
            }} />
          <Banner tone="info" title={L({ en: 'Demo PINs', ar: 'رموز تجريبية' })}
            body={pins.map((p) => `${p.name} (${p.role}) ${p.pin}`).join(' · ')} />
        </Stack>
      </Card>
    </View>
  );
}
