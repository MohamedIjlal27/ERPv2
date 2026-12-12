import { useState } from 'react';
import { View } from 'react-native';
import { api, type MergeObject, type Row } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Dialog, EmptyState, Row as HRow, Stack, Tabs, Text } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { OBJ } from './config';

const shown = (v: unknown) => (v === null || v === undefined || v === '' ? '–' : String(v));
const REASON: Record<string, [string, string]> = { email: ['same email', 'نفس البريد'], phone: ['same phone', 'نفس الهاتف'], name: ['same name', 'نفس الاسم'], company: ['same company', 'نفس الشركة'], domain: ['same web domain', 'نفس النطاق'] };

/** Likely duplicates (contacts or accounts) to compare side by side and merge, and the merges that can still be undone. */
export function Duplicates() {
  const { L } = useI18n(); const title = L({ en: 'Duplicates', ar: 'المكررات' }); const [object, setObject] = useState<MergeObject>('contact');
  const pairs = useLoad(() => api.duplicatePairs(object), [object]); const merges = useLoad(() => api.merges(), []); const errText = useErrorText(); const [pick, setPick] = useState<{ a: Row; b: Row } | null>(null); const [err, setErr] = useState<string | null>(null);
  const reload = () => { pairs.reload(); merges.reload(); };
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Page title={title}>
      <Tabs label={L({ en: 'What to check', ar: 'ما يجب فحصه' })} options={[{ value: 'contact', label: L({ en: 'Contacts', ar: 'جهات الاتصال' }) }, { value: 'account', label: L({ en: 'Accounts', ar: 'الحسابات' }) }]} value={object} onChange={setObject} />
      {err ? <Banner tone="danger" body={err} /> : null}
      {(pairs.data ?? []).length === 0 ? <EmptyState title={L({ en: 'No likely duplicates', ar: 'لا مكررات محتملة' })} /> : (pairs.data ?? []).map((p) => (
        <Card key={`${p.a.id}-${p.b.id}`} style={{ gap: 6 }}>
          <HRow gap={2} wrap><Text variant="h3">{OBJ[object].title(p.a)}</Text><Text tone="text-muted">↔</Text><Text variant="h3">{OBJ[object].title(p.b)}</Text><Badge tone={p.score >= 90 ? 'danger' : 'warning'} label={`${p.score}%`} />{p.reasons.map((r) => <Badge key={r} tone="info" label={L({ en: REASON[r]![0], ar: REASON[r]![1] })} />)}</HRow>
          <HRow gap={2} wrap><Button size="sm" label={L({ en: 'Compare and merge', ar: 'قارن وادمج' })} accessibilityLabel={`${L({ en: 'Compare and merge', ar: 'قارن وادمج' })} ${OBJ[object].title(p.a)} / ${OBJ[object].title(p.b)}`} onPress={() => setPick({ a: p.a, b: p.b })} testID="compare" /><Button size="sm" variant="ghost" label={L({ en: 'Not a duplicate', ar: 'ليس مكررا' })} accessibilityLabel={`${L({ en: 'Not a duplicate', ar: 'ليس مكررا' })} ${OBJ[object].title(p.a)}`} onPress={() => void act(() => api.dismissDuplicate(object, p.a.id, p.b.id))} /></HRow>
        </Card>))}
      <Text variant="h3" level={2}>{L({ en: 'Recent merges', ar: 'عمليات الدمج الأخيرة' })}</Text>
      {(merges.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No merges yet.', ar: 'لا عمليات دمج بعد.' })}</Text> : (merges.data ?? []).map((g) => (
        <Card key={g.id}><HRow gap={2} wrap align="center"><Text>{g.loser_title ?? g.loser_id}</Text><Text tone="text-muted">→</Text><Text>{new Date(g.merged_at).toLocaleDateString()}</Text>{g.undone_at ? <Badge label={L({ en: 'Undone', ar: 'تم التراجع' })} /> : null}{g.dropped ? <Badge tone="warning" label={L({ en: `${g.dropped} duplicate links dropped`, ar: `${g.dropped} روابط مكررة حذفت` })} /> : null}
          {g.can_undo ? <Button size="sm" variant="secondary" label={L({ en: 'Undo', ar: 'تراجع' })} accessibilityLabel={`${L({ en: 'Undo merge of', ar: 'التراجع عن دمج' })} ${g.loser_title ?? ''}`} onPress={() => void act(() => api.undoMerge(g.id))} /> : null}</HRow></Card>))}
      {pick ? <MergeDialog object={object} a={pick.a} b={pick.b} onClose={() => setPick(null)} onDone={() => { setPick(null); reload(); }} /> : null}
    </Page>
  );
}

function MergeDialog({ object, a, b, onClose, onDone }: { object: MergeObject; a: Row; b: Row; onClose: () => void; onDone: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [master, setMaster] = useState<'a' | 'b'>('a'); const [fromOther, setFromOther] = useState<string[]>([]); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const keep = master === 'a' ? a : b; const other = master === 'a' ? b : a; const fields = OBJ[object].fields.filter((f) => f.type !== 'lookup' && shown(keep[f.key]) !== shown(other[f.key]));
  const go = async () => { setBusy(true); setErr(null); try { await api.mergeRecords(object, keep.id, other.id, fromOther.filter((k) => fields.some((f) => f.key === k))); onDone(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  return (
    <Dialog title={L({ en: 'Merge two records', ar: 'دمج سجلين' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Merge', ar: 'دمج' })} loading={busy} onPress={() => void go()} testID="do-merge" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <Text tone="text-muted">{L({ en: 'The record you keep stays; everything linked to the other one (activities, notes, emails, files, deals, tags) moves to it, then the other is removed. You can undo this for 7 days.', ar: 'يبقى السجل الذي تحتفظ به وتنتقل إليه كل الروابط (الأنشطة والملاحظات والبريد والملفات والصفقات والوسوم) ثم يحذف الآخر. يمكنك التراجع خلال 7 أيام.' })}</Text>
        <HRow gap={2} wrap><Button size="sm" variant={master === 'a' ? 'primary' : 'secondary'} label={`${L({ en: 'Keep', ar: 'احتفظ بـ' })} ${OBJ[object].title(a)}`} onPress={() => { setMaster('a'); setFromOther([]); }} /><Button size="sm" variant={master === 'b' ? 'primary' : 'secondary'} label={`${L({ en: 'Keep', ar: 'احتفظ بـ' })} ${OBJ[object].title(b)}`} onPress={() => { setMaster('b'); setFromOther([]); }} /></HRow>
        {fields.length === 0 ? <Text tone="text-muted">{L({ en: 'The two records hold the same values.', ar: 'السجلان يحملان القيم نفسها.' })}</Text> : fields.map((f) => { const on = fromOther.includes(f.key); return (
          <HRow key={f.key} gap={2} wrap align="center"><View style={{ minWidth: 130 }}><Text weight="600">{L(f.label)}</Text></View>
            <Button size="sm" variant={on ? 'secondary' : 'primary'} label={`${shown(keep[f.key])}`} accessibilityLabel={`${shown(keep[f.key])} (${L(f.label)}: ${L({ en: 'keep', ar: 'احتفظ' })})`} onPress={() => setFromOther(fromOther.filter((k) => k !== f.key))} />
            <Button size="sm" variant={on ? 'primary' : 'secondary'} label={`${shown(other[f.key])}`} accessibilityLabel={`${shown(other[f.key])} (${L(f.label)}: ${L({ en: 'use', ar: 'استخدم' })})`} onPress={() => setFromOther([...fromOther.filter((k) => k !== f.key), f.key])} /></HRow>); })}
      </Stack>
    </Dialog>
  );
}
