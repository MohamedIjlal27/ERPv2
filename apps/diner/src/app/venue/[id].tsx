import { useState } from 'react';
import { Linking, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Ticket } from 'lucide-react-native';
import { PayError } from '@app/core';
import { rewards } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Card, Pill, Row, Stack, Text, useTheme } from '@app/ui';
import { ErrorBox, GUEST_URL, Loading, Screen, useL, useLoad, useMe, useTx } from '@/features/kit';

/** S83 venue: offers, claim vouchers, pay here. */
export default function Venue() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const L = useL();
  const tx = useTx();
  const { c } = useTheme();
  const { isRTL } = useI18n();
  const router = useRouter();
  const { me } = useMe();
  const s = useLoad(() => rewards.venue(String(id)), [id]);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const claim = async (offerId: string) => {
    setMsg(null);
    try {
      await rewards.claimVoucher(offerId);
      setMsg({ tone: 'success', text: L({ en: 'Voucher saved to your wallet.', ar: 'تم حفظ القسيمة في محفظتك.' }) });
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof PayError && e.code === 'FORBIDDEN' ? L({ en: 'This voucher is for members.', ar: 'هذه القسيمة للأعضاء.' }) : L({ en: "Couldn't save the voucher.", ar: 'تعذّر حفظ القسيمة.' }) });
    }
  };
  const v = s.data;

  return (
    <Screen title={v ? tx(v.name) : '…'}
      right={<Pressable role="button" aria-label={L({ en: 'Back', ar: 'رجوع' })} onPress={() => router.back()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><ArrowLeft color={c.text} size={22} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} /></Pressable>}
      footer={v?.demoTableToken ? <Button full size="lg" testID="pay-here" label={L({ en: 'Pay at my table (demo table 12)', ar: 'ادفع على طاولتي (طاولة تجريبية 12)' })} onPress={() => void Linking.openURL(`${GUEST_URL}/t/${v.demoTableToken}/bill`)} /> : undefined}>
      {s.error ? <ErrorBox code={s.error} onRetry={s.reload} /> : !v ? <Loading rows={3} /> : (
        <Stack gap={3}>
          <Text variant="label" tone="text-muted">{`${tx(v.cuisine)} · ${tx(v.area)}`}</Text>
          {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
          {v.offers.map((o) => (
            <Card key={o.id}>
              <Stack gap={2}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="h3" style={{ flex: 1 }}>{tx(o.title)}</Text>
                  {o.memberOnly ? <Pill tone="highlight" label={L({ en: 'Members', ar: 'للأعضاء' })} /> : null}
                </Row>
                <Text variant="label" weight="regular" tone="text-muted">{tx(o.terms)}</Text>
                {o.schedule ? (
                  <Row gap={2}>
                    <Pill tone={o.validNow ? 'success' : 'neutral'} label={o.validNow ? L({ en: 'Valid now', ar: 'متاح الآن' }) : L({ en: 'Not right now', ar: 'غير متاح الآن' })} />
                    <Text variant="caption" tone="text-muted">{`${o.schedule.days.length === 7 ? L({ en: 'Every day', ar: 'كل يوم' }) : o.schedule.days.map((d) => L([{ en: 'Sun', ar: 'أحد' }, { en: 'Mon', ar: 'اثنين' }, { en: 'Tue', ar: 'ثلاثاء' }, { en: 'Wed', ar: 'أربعاء' }, { en: 'Thu', ar: 'خميس' }, { en: 'Fri', ar: 'جمعة' }, { en: 'Sat', ar: 'سبت' }][d]!)).join(', ')} · ${o.schedule.from}–${o.schedule.to}`}</Text>
                  </Row>
                ) : null}
                {o.type === 'pct_off_bill' ? (
                  <Text variant="caption" tone={me?.isMember ? 'success' : 'text-muted'}>{me?.isMember ? L({ en: 'Applied automatically when you pay by QR here.', ar: 'يُطبّق تلقائيًا عند الدفع عبر رمز QR هنا.' }) : L({ en: 'Become a member to get this.', ar: 'كن عضوًا للحصول على هذا العرض.' })}</Text>
                ) : (
                  <Button size="sm" variant="secondary" icon={<Ticket size={16} color={c.text} />} label={L({ en: 'Save voucher', ar: 'احفظ القسيمة' })} onPress={() => void claim(o.id)} />
                )}
              </Stack>
            </Card>
          ))}
        </Stack>
      )}
    </Screen>
  );
}
