import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Zap } from 'lucide-react-native';
import { staff, type FloorTable } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Button, Pill, Row, Text, radius, space, useTheme } from '@app/ui';
import { Chip, ErrorBox, Loading, Screen, VenueSwitcher, useL, useLoad, useSession } from '@/features/kit';

/** S32 live floor: every table, colour + text status, remaining amount, minutes open, mine first. */
export default function Floor() {
  const L = useL();
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const [filter, setFilter] = useState<'mine' | 'all' | 'open'>(session?.role === 'waiter' ? 'mine' : 'all');
  const s = useLoad(() => staff.floor(), []);

  const tone: Record<FloorTable['status'], ['neutral' | 'info' | 'warning' | 'danger', { en: string; ar: string }]> = {
    free: ['neutral', { en: 'Free', ar: 'متاحة' }],
    open: ['info', { en: 'Open', ar: 'مفتوحة' }],
    part_paid: ['warning', { en: 'Part paid', ar: 'مدفوعة جزئيًا' }],
    attention: ['danger', { en: 'Check', ar: 'تحقق' }],
  };
  const rows = (s.data ?? []).filter((t) => (filter === 'mine' ? t.mine : filter === 'open' ? t.status !== 'free' : true))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.status !== 'free') - Number(a.status !== 'free'));

  return (
    <Screen
      title={L({ en: 'Floor', ar: 'الصالة' })}
      right={<VenueSwitcher compact />}
      onRefresh={s.reload}
      refreshing={s.refreshing && !!s.data}
      footer={<Button full size="lg" icon={<Zap size={20} color={c['on-accent']} />} label={L({ en: 'Take a payment', ar: 'استلام دفعة' })} testID="take-payment" onPress={() => router.push('/terminal')} />}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
        <Chip label={L({ en: 'My tables', ar: 'طاولاتي' })} selected={filter === 'mine'} onPress={() => setFilter('mine')} />
        <Chip label={L({ en: 'Open', ar: 'المفتوحة' })} selected={filter === 'open'} onPress={() => setFilter('open')} />
        <Chip label={L({ en: 'All', ar: 'الكل' })} selected={filter === 'all'} onPress={() => setFilter('all')} />
      </ScrollView>
      {s.error ? <ErrorBox code={s.error} onRetry={s.reload} /> : !s.data ? <Loading rows={6} /> : rows.length === 0 ? (
        <Text variant="body" tone="text-muted" align="center">{filter === 'mine' ? L({ en: 'No tables are assigned to you. Ask your manager.', ar: 'لا توجد طاولات مسندة إليك. اسأل مديرك.' }) : L({ en: 'No open tables right now.', ar: 'لا توجد طاولات مفتوحة الآن.' })}</Text>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
          {rows.map((t) => {
            const [pt, label] = tone[t.status];
            return (
              <Pressable key={t.id} role="button" testID={`floor-${t.label}`} aria-label={`${L({ en: 'Table', ar: 'طاولة' })} ${t.label}, ${L(label)}`}
                onPress={() => router.push(`/table/${t.id}`)}
                style={{ flexBasis: '46%', flexGrow: 1, minHeight: 116, borderRadius: radius.lg, padding: space[3], gap: space[1], backgroundColor: c.surface, borderWidth: t.status === 'attention' ? 2 : 1, borderColor: t.status === 'attention' ? c.danger : t.mine ? c.accent : c.border }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="h2">{t.label}</Text>
                  <Pill tone={pt} label={L(label)} />
                </Row>
                {t.status !== 'free' ? (
                  <>
                    <AmountText minor={t.remainingMinor} variant="body" weight="semibold" />
                    <Text variant="caption" tone="text-muted">{`${L({ en: 'left', ar: 'متبقٍ' })} · ${t.minutesOpen ?? 0} ${L({ en: 'min', ar: 'د' })}`}</Text>
                  </>
                ) : null}
                <Text variant="caption" tone="text-muted">{t.serverName ?? '–'}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
