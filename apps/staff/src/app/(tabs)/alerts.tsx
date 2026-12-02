import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Banknote, CreditCard, LifeBuoy, Link2, Megaphone, Star, Undo2, UtensilsCrossed } from 'lucide-react-native';
import { staff, type StaffNotification } from '@app/api';
import { useI18n } from '@app/i18n';
import { Button, Card, Row, Stack, Text, space, useTheme } from '@app/ui';
import { Chip, ErrorBox, Loading, Screen, ago, useL, useLoad } from '@/features/kit';

/** S34 notifications (payments on my tables, low ratings, links paid) + S35 announcements. */
export default function Alerts() {
  const L = useL();
  const { c } = useTheme();
  const { locale } = useI18n();
  const [tab, setTab] = useState<'alerts' | 'news'>('alerts');
  const notes = useLoad(() => staff.notifications(), []);
  const news = useLoad(() => staff.announcements(), []);
  const unread = (notes.data ?? []).filter((n) => !n.read).length;

  const icon = (t: StaffNotification['type']) => {
    const map = { payment: [Banknote, c.success], review_low: [Star, c.warning], link_paid: [Link2, c.info], refund: [Undo2, c.info], order: [UtensilsCrossed, c.accent], assist: [CreditCard, c.warning], case: [LifeBuoy, c.danger] } as const;
    const [I, col] = map[t];
    return <I size={20} color={col} />;
  };

  return (
    <Screen title={L({ en: 'Alerts', ar: 'التنبيهات' })} onRefresh={() => { notes.reload(); news.reload(); }}
      right={tab === 'alerts' && unread ? <Button size="sm" variant="ghost" label={L({ en: 'Mark all read', ar: 'تعليم الكل كمقروء' })} onPress={() => void staff.markAllRead()} /> : undefined}>
      <ScrollView horizontal contentContainerStyle={{ gap: space[2] }}>
        <Chip label={`${L({ en: 'Alerts', ar: 'التنبيهات' })}${unread ? ` · ${unread}` : ''}`} selected={tab === 'alerts'} onPress={() => setTab('alerts')} />
        <Chip label={L({ en: 'Announcements', ar: 'الإعلانات' })} selected={tab === 'news'} onPress={() => setTab('news')} />
      </ScrollView>
      {tab === 'alerts' ? (
        notes.error ? <ErrorBox code={notes.error} onRetry={notes.reload} /> : !notes.data ? <Loading /> : notes.data.length === 0 ? (
          <Text variant="body" tone="text-muted" align="center">{L({ en: "No alerts yet. You'll see payments on your tables here as they happen.", ar: 'لا توجد تنبيهات بعد. ستظهر هنا مدفوعات طاولاتك فور حدوثها.' })}</Text>
        ) : (
          <Stack gap={2}>
            {notes.data.map((n) => (
              <Card key={n.id} style={!n.read ? { borderColor: c.accent, borderWidth: 2 } : undefined}>
                <Row style={{ alignItems: 'flex-start' }}>
                  {icon(n.type)}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="body" weight={n.read ? 'regular' : 'semibold'}>{n.title}</Text>
                    <Text variant="label" weight="regular" tone="text-muted">{n.body}</Text>
                  </View>
                  <Text variant="caption" tone="text-muted">{ago(n.at, locale)}</Text>
                </Row>
              </Card>
            ))}
          </Stack>
        )
      ) : news.error ? <ErrorBox code={news.error} onRetry={news.reload} /> : !news.data ? <Loading /> : news.data.length === 0 ? (
        <Text variant="body" tone="text-muted" align="center">{L({ en: 'No announcements.', ar: 'لا توجد إعلانات.' })}</Text>
      ) : (
        <Stack gap={2}>
          {news.data.map((a) => (
            <Card key={a.id}>
              <Stack gap={1}>
                <Row gap={2}><Megaphone size={18} color={c.accent} /><Text variant="body" weight="semibold" style={{ flex: 1 }}>{a.title}</Text></Row>
                <Text variant="body">{a.body}</Text>
                <Text variant="caption" tone="text-muted">{`${a.by} · ${ago(a.at, locale)}`}</Text>
              </Stack>
            </Card>
          ))}
        </Stack>
      )}
    </Screen>
  );
}
