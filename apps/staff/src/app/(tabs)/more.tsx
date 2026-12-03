import { Pressable, Switch, View } from 'react-native';
import { can } from '@app/core';
import { api, dashboard, staff } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Row, Stack, Text, radius, space, useTheme } from '@app/ui';
import { ROLE, Screen, VenueSwitcher, useL, useLoad, useSession } from '@/features/kit';

/** S44 manager home (role-gated KPIs) + quick 86 list + language + sign out + demo tools. */
export default function More() {
  const L = useL();
  const { c } = useTheme();
  const { locale, setLocale } = useI18n();
  const { session, setSession } = useSession();
  const isMgr = can(session?.role, 'overview.view');
  const kpi = useLoad(() => (isMgr ? dashboard.overview('today') : Promise.resolve(null)), [isMgr]);
  const menu = useLoad(() => api.getMenu(session?.venueId ?? ''), []);
  const floor = useLoad(() => staff.floor(), []);

  return (
    <Screen title={L({ en: 'More', ar: 'المزيد' })}>
      <Card>
        <Stack gap={1}>
          <Text variant="h3">{session?.name}</Text>
          <Text variant="caption" tone="text-muted">{`${L(ROLE[session?.role ?? 'waiter']!)} · ${session?.venueName ?? ''}`}</Text>
          <VenueSwitcher />
        </Stack>
      </Card>

      {isMgr ? (
        <Card>
          <Stack gap={2}>
            <Text variant="h3">{L({ en: 'Today', ar: 'اليوم' })}</Text>
            {kpi.data ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
                {[
                  [L({ en: 'Sales by phone', ar: 'المبيعات عبر الهاتف' }), kpi.data.grossMinor],
                  [L({ en: 'Tips', ar: 'الإكراميات' }), kpi.data.tipsMinor],
                ].map(([label, v]) => (
                  <View key={String(label)} style={{ flexBasis: '45%', flexGrow: 1 }}>
                    <Text variant="caption" tone="text-muted">{String(label)}</Text>
                    <AmountText minor={Number(v)} variant="h2" />
                  </View>
                ))}
                <View style={{ flexBasis: '45%', flexGrow: 1 }}>
                  <Text variant="caption" tone="text-muted">{L({ en: 'Open tables', ar: 'الطاولات المفتوحة' })}</Text>
                  <Text variant="h2">{String(kpi.data.openTables)}</Text>
                </View>
                <View style={{ flexBasis: '45%', flexGrow: 1 }}>
                  <Text variant="caption" tone="text-muted">{L({ en: 'Rating', ar: 'التقييم' })}</Text>
                  <Text variant="h2">{kpi.data.ratingAvg === null ? '–' : kpi.data.ratingAvg.toFixed(1)}</Text>
                </View>
              </View>
            ) : <Text variant="caption" tone="text-muted">…</Text>}
          </Stack>
        </Card>
      ) : null}

      {can(session?.role, 'menu.toggle_availability') ? (
        <Card>
          <Stack gap={2}>
            <Text variant="h3">{L({ en: 'Sold out today', ar: 'نفد اليوم' })}</Text>
            <Text variant="caption" tone="text-muted">{L({ en: 'Switch an item off and guests see it as sold out straight away.', ar: 'أوقف العنصر وسيراه الضيوف كنفد فورًا.' })}</Text>
            {(menu.data?.categories ?? []).flatMap((cat) => cat.items).map((i) => (
              <Row key={i.id} style={{ justifyContent: 'space-between', minHeight: 44 }}>
                <Text variant="body" style={{ flex: 1 }}>{locale === 'ar' && i.name.ar ? i.name.ar : i.name.en}</Text>
                <Switch value={i.available} onValueChange={(v) => void dashboard.setItemAvailable(i.id, v).then(menu.reload)}
                  trackColor={{ true: c.accent, false: c['border-input'] }} accessibilityLabel={i.name.en} />
              </Row>
            ))}
          </Stack>
        </Card>
      ) : null}

      <Card>
        <Stack gap={2}>
          <Text variant="h3">{L({ en: 'Language', ar: 'اللغة' })}</Text>
          <Row gap={2}>
            {(['en', 'ar'] as const).map((l) => (
              <Pressable key={l} role="radio" aria-checked={locale === l} onPress={() => setLocale(l)}
                style={{ flex: 1, minHeight: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: locale === l ? 2 : 1, borderColor: locale === l ? c.accent : c['border-input'] }}>
                <Text variant="label" weight="semibold" lang={l}>{l === 'en' ? 'English' : 'العربية'}</Text>
              </Pressable>
            ))}
          </Row>
          <Text variant="caption" tone="text-muted">{L({ en: 'On phones the app restarts to switch direction.', ar: 'على الهواتف يُعاد تشغيل التطبيق لتغيير الاتجاه.' })}</Text>
        </Stack>
      </Card>

      <Card>
        <Stack gap={2}>
          <Text variant="h3">{L({ en: 'Demo tools', ar: 'أدوات العرض' })}</Text>
          <Banner tone="info" body={L({ en: 'Pretend a guest at one of your open tables just paid by QR, to see the alert and floor update.', ar: 'محاكاة دفع ضيف عبر رمز QR على إحدى طاولاتك المفتوحة لرؤية التنبيه وتحديث الصالة.' })} />
          {(floor.data ?? []).filter((t) => t.status !== 'free' && t.remainingMinor > 0).slice(0, 3).map((t) => (
            <Button key={t.id} variant="secondary" testID={`sim-${t.label}`} label={L({ en: `Guest pays at table ${t.label}`, ar: `ضيف يدفع على الطاولة ${t.label}` })} onPress={() => void staff.simulateGuestPayment(t.id).then(floor.reload)} />
          ))}
        </Stack>
      </Card>

      <Button variant="ghost" label={L({ en: 'Sign out', ar: 'تسجيل الخروج' })} onPress={() => void dashboard.signOut().then(() => setSession(null))} />
    </Screen>
  );
}
