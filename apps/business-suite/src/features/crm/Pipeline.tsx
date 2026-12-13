import { createElement, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { daysInStage, isStuck } from '@/core/pipeline';
import type { Opportunity } from '@/core/records';
import { api, ApiError, type Row } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, Dialog, Row as HRow, Select, Skeleton, Tabs, Text, TextField, useTheme, useWide } from '@/ui';
import { Page, useErrorText, useLoad, useLookups } from '../common';
import { useSession } from '../session';

export function Pipeline() {
  const { L, locale, money } = useI18n(); const { c } = useTheme(); const router = useRouter(); const { session } = useSession(); const errText = useErrorText(); const wide = useWide();
  const lk = useLookups(); const opps = useLoad(() => api.list('opportunity'), []);
  const [mine, setMine] = useState(false); const [err, setErr] = useState<string | null>(null); const [said, setSaid] = useState(''); const [lost, setLost] = useState<{ id: string; stage: string; version: number } | null>(null); const [reason, setReason] = useState('');
  const [over, setOver] = useState<Record<string, string>>({}); const [dragOver, setDragOver] = useState<string | null>(null); const [phoneStage, setPhoneStage] = useState('');
  const canMove = !!session?.can.opportunity?.edit;
  const stageName = (id: string) => { const s = lk.stage(id); return s ? (locale === 'ar' ? s.name.ar : s.name.en) : ''; };
  const rows = (opps.data ?? []).filter((r) => !mine || r.owner_id === session?.user.id).map((r) => ({ ...r, stage_id: over[r.id] ?? r.stage_id }));

  const move = async (row: Row, stageId: string, why?: string) => {
    if (stageId === row.stage_id || !canMove) return;
    const s = lk.stage(stageId);
    if (s?.is_closed && !s.is_won && !why) { setLost({ id: row.id, stage: stageId, version: row.version }); return; }
    setErr(null); setOver((o) => ({ ...o, [row.id]: stageId }));
    try { await api.moveStage(row.id, stageId, row.version, why); setSaid(L({ en: `${row.name} moved to ${stageName(stageId)}`, ar: `تم نقل ${String(row.name)} إلى ${stageName(stageId)}` })); setLost(null); setReason(''); }
    catch (e) { setErr(errText(e)); if (!(e instanceof ApiError) || e.code !== 'STALE_VERSION') setSaid(''); }
    finally { setOver((o) => { const n = { ...o }; delete n[row.id]; return n; }); opps.reload(); }
  };

  const card = (r: Row) => {
    const o = r as unknown as Opportunity; const stuck = isStuck(o, new Date());
    const inner = (
      <Card style={{ padding: 12, gap: 6 }}>
        <Pressable role="link" aria-label={`${L({ en: 'Open', ar: 'فتح' })} ${String(r.name)}`} onPress={() => router.push(`/crm/opportunities/${r.id}` as never)} style={{ minHeight: 24 }}><Text weight="600" tone="accent">{String(r.name)}</Text></Pressable>
        <Text variant="caption" tone="text-muted">{lk.account(r.account_id)}</Text>
        <HRow justify="space-between" wrap gap={2}><Amount fils={'amount' in r ? (r.amount as number) : null} variant="label" weight="600" /><Text variant="caption" tone="text-muted" style={{ writingDirection: 'ltr' }}>{String(r.close_date)}</Text></HRow>
        <HRow gap={2} wrap><Text variant="caption" tone="text-muted">{lk.user(r.owner_id)}</Text>{stuck ? <Badge tone="warning" label={L({ en: `${daysInStage(o, new Date())} days here`, ar: `${daysInStage(o, new Date())} يومًا هنا` })} /> : null}</HRow>
        {canMove ? <Select hideLabel label={L({ en: `Move ${String(r.name)} to`, ar: `انقل ${String(r.name)} إلى` })} value={String(r.stage_id)} onChange={(v) => void move(r, v)} options={lk.stages.map((s) => ({ value: s.id, label: stageName(s.id) }))} /> : null}
      </Card>
    );
    if (Platform.OS !== 'web' || !canMove) return <View key={r.id}>{inner}</View>;
    return createElement('div', { key: r.id, draggable: true, 'data-testid': 'deal-card', 'data-id': r.id,
      onDragStart: (e: { dataTransfer: { setData: (k: string, v: string) => void; effectAllowed: string } }) => { e.dataTransfer.setData('text/plain', r.id); e.dataTransfer.effectAllowed = 'move'; }, style: { cursor: 'grab' } }, inner);
  };

  const column = (s: { id: string; is_closed: boolean; is_won: boolean }) => {
    const items = rows.filter((r) => r.stage_id === s.id);
    const total = items.every((r) => 'amount' in r) ? items.reduce((t, r) => t + (r.amount as number), 0) : null;
    const body = (
      <View style={{ width: wide ? 290 : '100%', backgroundColor: dragOver === s.id ? c['accent-soft'] : c['surface-2'], borderRadius: 10, padding: 8, gap: 8, minHeight: 160 }}>
        <View style={{ paddingHorizontal: 4, gap: 2 }}><HRow justify="space-between"><Text variant="h3" level={3}>{stageName(s.id)}</Text><Badge label={String(items.length)} tone="neutral" /></HRow>{total !== null ? <Text variant="caption" tone="text-muted">{money(total)}</Text> : null}</View>
        {items.length === 0 ? <Text variant="caption" tone="text-muted" style={{ padding: 8 }}>{L({ en: 'No deals', ar: 'لا صفقات' })}</Text> : items.map(card)}
      </View>
    );
    if (Platform.OS !== 'web') return <View key={s.id}>{body}</View>;
    return createElement('div', { key: s.id, 'data-testid': `col-${s.id}`, role: 'group', 'aria-label': stageName(s.id),
      onDragOver: (e: { preventDefault: () => void }) => { e.preventDefault(); setDragOver(s.id); }, onDragLeave: () => setDragOver((d) => (d === s.id ? null : d)),
      onDrop: (e: { preventDefault: () => void; dataTransfer: { getData: (k: string) => string } }) => { e.preventDefault(); setDragOver(null); const id = e.dataTransfer.getData('text/plain'); const row = (opps.data ?? []).find((x) => x.id === id); if (row) void move(row, s.id); } }, body);
  };

  const stages = lk.stages;
  const firstWithDeals = stages.find((s) => (opps.data ?? []).some((o) => o.stage_id === s.id))?.id;
  const active = phoneStage || firstWithDeals || stages[0]?.id || '';
  return (
    <Page title={L({ en: 'Pipeline', ar: 'مسار المبيعات' })} actions={<Checkbox label={L({ en: 'Only my deals', ar: 'صفقاتي فقط' })} checked={mine} onChange={setMine} />}>
      <Text tone="text-muted">{canMove ? L({ en: 'Drag a card to another stage, or use "Move to" on the card. Closing a deal as lost asks for a reason.', ar: 'اسحب البطاقة إلى مرحلة أخرى أو استخدم «انقل إلى» على البطاقة. عند إغلاق صفقة كخاسرة يُطلب السبب.' }) : L({ en: 'You can view the pipeline but not move deals.', ar: 'يمكنك عرض المسار لكن لا يمكنك نقل الصفقات.' })}</Text>
      {err ? <Banner tone="danger" body={err} /> : null}
      <View role="status" aria-live="polite" style={{ minHeight: 20 }}>{said ? <Text variant="caption" tone="success">{said}</Text> : null}</View>
      {opps.loading && !opps.data ? <Skeleton height={240} /> : wide ? (
        <View role="region" aria-label={L({ en: 'Pipeline stages', ar: 'مراحل المسار' })} focusable style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', flexWrap: 'nowrap', overflow: 'scroll' as never }}>{stages.map(column)}</View>
      ) : (
        <View style={{ gap: 12 }}><Tabs label={L({ en: 'Stages', ar: 'المراحل' })} value={active} onChange={setPhoneStage} options={stages.map((s) => ({ value: s.id, label: `${stageName(s.id)} (${rows.filter((r) => r.stage_id === s.id).length})` }))} />{stages.filter((s) => s.id === active).map(column)}</View>
      )}
      {lost ? <Dialog title={L({ en: 'Why was this deal lost?', ar: 'لماذا خسرت هذه الصفقة؟' })} onClose={() => setLost(null)} size="sm" footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setLost(null)} /><Button label={L({ en: 'Mark as lost', ar: 'تحديد كخاسرة' })} disabled={!reason.trim()} onPress={() => { const row = (opps.data ?? []).find((x) => x.id === lost.id); if (row) void move(row, lost.stage, reason); }} testID="lost-confirm" /></>}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={reason} onChangeText={setReason} required /></Dialog> : null}
    </Page>
  );
}
