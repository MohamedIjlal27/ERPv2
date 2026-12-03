import { useEffect, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { ticketUrgency } from '@app/core';
import { pos, type KdsTicket } from '@app/api';
import { Button, Card, Pill, Row, Segmented, Stack, Text, radius, space, useTheme } from '@app/ui';
import { PosShell, useL, usePosLoad } from '@/features/pos/kit';

/** Kitchen display: tickets per station, oldest first, colour by age, bump / recall, all-day counts. */
export default function Kitchen() {
  const L = useL();
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const [station, setStation] = useState<'kitchen' | 'bar'>('kitchen');
  const s = usePosLoad(() => pos.kds(station), [station]);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 15_000); return () => clearInterval(t); }, []); // timers move
  const wide = width >= 900;

  const age = (k: KdsTicket) => Date.now() - Date.parse(k.createdAt);
  const mins = (ms: number) => Math.max(0, Math.floor(ms / 60_000));
  const colour = { ok: c.success, soon: c.warning, late: c.danger } as const;
  const word = { ok: L({ en: 'On time', ar: 'في الوقت' }), soon: L({ en: 'Getting late', ar: 'يقترب التأخير' }), late: L({ en: 'Late', ar: 'متأخر' }) };

  return (
    <PosShell title={L({ en: 'Kitchen display', ar: 'شاشة المطبخ' })}
      right={<View style={{ minWidth: 260 }}><Segmented label={L({ en: 'Station', ar: 'القسم' })} value={station} onChange={setStation}
        options={[{ value: 'kitchen', label: L({ en: 'Kitchen', ar: 'المطبخ' }) }, { value: 'bar', label: L({ en: 'Bar', ar: 'البار' }) }]} /></View>}>
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: space[4], alignItems: 'flex-start' }}>
        <View style={{ flex: 3, flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
          {s.data && s.data.active.length === 0 ? <Text variant="bodyLg" tone="text-muted">{L({ en: 'No tickets. All caught up.', ar: 'لا توجد تذاكر. كل شيء جاهز.' })}</Text> : null}
          {(s.data?.active ?? []).map((k) => {
            const u = ticketUrgency(age(k));
            return (
              <View key={k.id} role="article" aria-label={`${k.label}, ${mins(age(k))} min, ${word[u]}`}
                style={{ width: 260, borderRadius: radius.lg, borderWidth: 3, borderColor: colour[u], backgroundColor: c.surface, overflow: 'hidden' }}>
                <View style={{ backgroundColor: colour[u], paddingHorizontal: space[3], paddingVertical: space[2] }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text variant="h3" style={{ color: c['on-danger'] }}>{k.label}</Text>
                    <Text variant="label" weight="semibold" style={{ color: c['on-danger'] }}>{`${mins(age(k))} min`}</Text>
                  </Row>
                  <Text variant="caption" style={{ color: c['on-danger'] }}>{`${word[u]} · ${L({ en: 'Course', ar: 'طبق' })} ${k.course} · ${k.server}`}</Text>
                </View>
                <Stack gap={2} style={{ padding: space[3] }}>
                  {k.items.map((it, i) => (
                    <View key={i}>
                      <Text variant="bodyLg" weight="semibold" style={it.note?.startsWith('VOID') ? { textDecorationLine: 'line-through', color: c.danger } : undefined}>{`${it.qty} × ${it.name}`}</Text>
                      {it.modifiers.map((m) => <Text key={m} variant="body" tone="text-muted">{`· ${m}`}</Text>)}
                      {it.seat ? <Text variant="caption" tone="text-muted">{`${L({ en: 'Seat', ar: 'مقعد' })} ${it.seat}`}</Text> : null}
                      {it.note ? <Text variant="body" weight="semibold" tone={it.note.startsWith('VOID') ? 'danger' : 'warning'}>{it.note}</Text> : null}
                    </View>
                  ))}
                  <Button full label={L({ en: 'Bump (done)', ar: 'تم التحضير' })} accessibilityLabel={L({ en: `Bump ${k.label}`, ar: `تم تحضير ${k.label}` })} onPress={() => void pos.bump(k.id).then(s.reload)} />
                </Stack>
              </View>
            );
          })}
        </View>
        <Stack gap={3} style={{ flex: 1, minWidth: 220 }}>
          <Card>
            <Stack gap={2}>
              <Text variant="h3">{L({ en: 'All day', ar: 'الإجمالي المطلوب' })}</Text>
              {(s.data?.allDay ?? []).length ? s.data!.allDay.map((a) => (
                <Row key={a.name} style={{ justifyContent: 'space-between' }}><Text variant="body">{a.name}</Text><Text variant="body" weight="semibold">{a.qty}</Text></Row>
              )) : <Text variant="body" tone="text-muted">–</Text>}
            </Stack>
          </Card>
          <Card>
            <Stack gap={2}>
              <Text variant="h3">{L({ en: 'Recently bumped', ar: 'المنجز مؤخرًا' })}</Text>
              {(s.data?.recent ?? []).slice(0, 5).map((k) => (
                <Pressable key={k.id} role="button" aria-label={L({ en: `Recall ${k.label}`, ar: `استرجاع ${k.label}` })} onPress={() => void pos.recall(k.id).then(s.reload)}
                  style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text variant="body">{k.label}</Text>
                  <Pill tone="neutral" label={L({ en: 'Recall', ar: 'استرجاع' })} />
                </Pressable>
              ))}
            </Stack>
          </Card>
        </Stack>
      </View>
    </PosShell>
  );
}
