import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { rewards } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Card, Pill, Row, Stack, Text, radius, space, useTheme } from '@app/ui';
import { Chip, ErrorBox, Loading, Screen, fmtDate, useL, useLoad, useMe, useTx } from '@/features/kit';

/** S86 wallet (points, savings, history) + S84 my vouchers. */
export default function WalletScreen() {
  const L = useL();
  const tx = useTx();
  const { c } = useTheme();
  const { locale } = useI18n();
  const { me } = useMe();
  const [tab, setTab] = useState<'history' | 'vouchers'>('history');
  const history = useLoad(() => rewards.wallet(), [me?.points]);
  const vouchers = useLoad(() => rewards.vouchers(), [tab]);

  return (
    <Screen title={L({ en: 'Wallet', ar: 'المحفظة' })} onRefresh={() => { history.reload(); vouchers.reload(); }}>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <Card style={{ flex: 1 }}>
          <Text variant="caption" tone="text-muted">{L({ en: 'Points', ar: 'النقاط' })}</Text>
          <Text variant="h1">{String(me?.points ?? 0)}</Text>
        </Card>
        <Card style={{ flex: 1 }}>
          <Text variant="caption" tone="text-muted">{L({ en: 'Saved so far', ar: 'وفّرت حتى الآن' })}</Text>
          <AmountText minor={me?.savedMinor ?? 0} variant="h2" />
        </Card>
      </View>
      <Text variant="caption" tone="text-muted">{L({ en: 'How points work: 1 point for every AED 1 you pay as a member. 100 points = AED 1 off, at any partner, any day. Tick “Use points” when you pay. Points last 12 months.', ar: 'كيف تعمل النقاط: نقطة لكل درهم تدفعه كعضو. 100 نقطة = خصم درهم واحد لدى أي شريك وفي أي يوم. اختر "استخدم النقاط" عند الدفع. تبقى النقاط صالحة 12 شهرًا.' })}</Text>
      <ScrollView horizontal contentContainerStyle={{ gap: space[2] }}>
        <Chip label={L({ en: 'History', ar: 'السجل' })} selected={tab === 'history'} onPress={() => setTab('history')} />
        <Chip label={L({ en: 'Vouchers', ar: 'القسائم' })} selected={tab === 'vouchers'} onPress={() => setTab('vouchers')} />
      </ScrollView>
      {tab === 'history' ? (
        history.error ? <ErrorBox code={history.error} onRetry={history.reload} /> : !history.data ? <Loading /> : history.data.length === 0 ? (
          <Text variant="body" tone="text-muted" align="center">{L({ en: 'Pay at a partner venue and it shows up here.', ar: 'ادفع لدى مطعم شريك وستظهر العملية هنا.' })}</Text>
        ) : history.data.map((r) => (
          <Card key={r.id}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="body" weight="semibold">{r.kind === 'payment' ? tx(r.venueName) : L({ en: 'Points added', ar: 'نقاط مضافة' })}</Text>
                <Text variant="caption" tone="text-muted">{fmtDate(r.at, locale)}</Text>
                {r.discountMinor ? <Text variant="caption" tone="success">{`${L({ en: 'Member discount', ar: 'خصم العضوية' })} −`}<AmountText minor={r.discountMinor} variant="caption" tone="success" /></Text> : null}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                {r.amountMinor ? <AmountText minor={r.amountMinor} weight="semibold" /> : null}
                {r.points ? <Text variant="caption" tone="accent">{`+${r.points} ${L({ en: 'pts', ar: 'نقطة' })}`}</Text> : null}
              </View>
            </Row>
          </Card>
        ))
      ) : vouchers.error ? <ErrorBox code={vouchers.error} onRetry={vouchers.reload} /> : !vouchers.data ? <Loading rows={2} /> : vouchers.data.length === 0 ? (
        <Text variant="body" tone="text-muted" align="center">{L({ en: 'No vouchers yet. Save them from a venue page.', ar: 'لا توجد قسائم بعد. احفظها من صفحة المطعم.' })}</Text>
      ) : vouchers.data.map((v) => (
        <View key={v.id} style={{ borderRadius: radius.lg, borderWidth: 2, borderStyle: 'dashed', borderColor: v.status === 'active' ? c.accent : c.border, padding: space[4], gap: space[1], backgroundColor: c.surface }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="h3" style={{ flex: 1 }}>{tx(v.offer.title)}</Text>
            <Pill tone={v.status === 'active' ? 'success' : 'neutral'} label={v.status === 'active' ? L({ en: 'Ready', ar: 'جاهزة' }) : v.status === 'redeemed' ? L({ en: 'Used', ar: 'مستخدمة' }) : L({ en: 'Expired', ar: 'منتهية' })} />
          </Row>
          <Text variant="label" weight="regular">{tx(v.venueName)}</Text>
          <Text variant="caption" tone="text-muted">{tx(v.offer.terms)}</Text>
          {v.offer.validTo ? <Text variant="caption" tone="text-muted">{`${L({ en: 'Until', ar: 'حتى' })} ${fmtDate(v.offer.validTo, locale)}`}</Text> : null}
        </View>
      ))}
    </Screen>
  );
}
