import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { rewards } from '@app/api';
import { Button, Card, Pill, Row, Stack, Text, TextField, radius, space, useTheme } from '@app/ui';
import { ErrorBox, Loading, Screen, useL, useLoad, useMe, useTx } from '@/features/kit';

/** S82 discover partner venues and their member offers. */
export default function Discover() {
  const L = useL();
  const tx = useTx();
  const { c } = useTheme();
  const router = useRouter();
  const { me } = useMe();
  const [q, setQ] = useState('');
  const s = useLoad(() => rewards.discover({ q }), [q]);

  return (
    <Screen title={L({ en: 'Discover', ar: 'اكتشف' })} onRefresh={s.reload}>
      {me && !me.isMember ? (
        <Card style={{ backgroundColor: c['accent-soft'], borderWidth: 0 }}>
          <Stack gap={2}>
            <Row gap={2}><Sparkles size={20} color={c['on-accent-soft']} /><Text variant="h3" tone="on-accent-soft">{L({ en: 'Unlock member discounts', ar: 'افتح خصومات الأعضاء' })}</Text></Row>
            <Text variant="label" weight="regular" tone="on-accent-soft">{L({ en: 'Your first month is free.', ar: 'شهرك الأول مجاني.' })}</Text>
            <Button variant="highlight" label={L({ en: 'Start free month', ar: 'ابدأ الشهر المجاني' })} onPress={() => router.push('/trial')} />
          </Stack>
        </Card>
      ) : null}
      <TextField label={L({ en: 'Search restaurants, areas or food', ar: 'ابحث عن مطاعم أو مناطق أو أطباق' })} value={q} onChangeText={setQ} />
      {s.error ? <ErrorBox code={s.error} onRetry={s.reload} /> : !s.data ? <Loading /> : s.data.length === 0 ? (
        <Text variant="body" tone="text-muted" align="center">{L({ en: 'No places match that search.', ar: 'لا توجد أماكن تطابق البحث.' })}</Text>
      ) : s.data.map((v) => (
        <Pressable key={v.id} role="button" testID={`venue-${v.id}`} aria-label={tx(v.name)} onPress={() => router.push(`/venue/${v.id}`)}>
          <Card>
            <Row style={{ alignItems: 'flex-start' }}>
              <View aria-hidden style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: c['surface-2'], alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="h3">{tx(v.name).slice(0, 1)}</Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="h3">{tx(v.name)}</Text>
                <Text variant="caption" tone="text-muted">{`${tx(v.cuisine)} · ${tx(v.area)}`}</Text>
                {v.bestOffer ? <View style={{ marginTop: space[1] }}><Pill tone="highlight" label={tx(v.bestOffer)} /></View> : null}
              </View>
            </Row>
          </Card>
        </Pressable>
      ))}
      <Text variant="caption" tone="text-muted" align="center">{L({ en: 'Demo venues. Only Harbour Lane Kitchen has a working table page.', ar: 'مطاعم تجريبية. فقط مطبخ حارة الميناء لديه صفحة طاولة فعّالة.' })}</Text>
    </Screen>
  );
}
