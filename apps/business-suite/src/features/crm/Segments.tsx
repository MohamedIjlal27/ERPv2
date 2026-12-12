import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { RULE_OPS, type RuleOp, type SegmentRule } from '@/core/segments';
import { api, type Segment, type SegmentObject, type Tag } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';
import { OBJ } from './config';

const OBJS: SegmentObject[] = ['lead', 'contact', 'account'];
const OP_LABEL: Record<RuleOp, [string, string]> = { eq: ['is', 'يساوي'], neq: ['is not', 'لا يساوي'], contains: ['contains', 'يحتوي'], gt: ['is more than', 'أكبر من'], lt: ['is less than', 'أقل من'], empty: ['is empty', 'فارغ'], notempty: ['is not empty', 'غير فارغ'], has: ['has tag', 'لديه الوسم'], nothas: ['does not have tag', 'ليس لديه الوسم'] };
const NO_VALUE: RuleOp[] = ['empty', 'notempty'];

/** Tags (coloured labels) and segments (hand-picked lists or live rules) for leads, contacts and accounts. */
export function Segments() {
  const { L } = useI18n(); const { session } = useSession(); const errText = useErrorText(); const title = L({ en: 'Segments and tags', ar: 'الشرائح والوسوم' });
  const tags = useLoad(() => api.tags(), []); const segs = useLoad(() => api.segments(), []); const [open, setOpen] = useState<Segment | 'new' | null>(null); const [members, setMembers] = useState<Segment | null>(null); const [tagOpen, setTagOpen] = useState<Tag | 'new' | null>(null); const [err, setErr] = useState<string | null>(null);
  const del = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); tags.reload(); segs.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Page title={title} actions={<><Button variant="secondary" label={L({ en: 'New tag', ar: 'وسم جديد' })} onPress={() => setTagOpen('new')} testID="new-tag" /><Button label={L({ en: 'New segment', ar: 'شريحة جديدة' })} onPress={() => setOpen('new')} testID="new-segment" /></>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <Text variant="h3" level={2}>{L({ en: 'Tags', ar: 'الوسوم' })}</Text>
      <HRow gap={2} wrap>{(tags.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'No tags yet.', ar: 'لا توجد وسوم بعد.' })}</Text> : (tags.data ?? []).map((t) => <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1, borderColor: t.color, paddingHorizontal: 10, paddingVertical: 4 }}><Text style={{ color: t.color }}>{t.name} · {t.uses}</Text><Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit tag', ar: 'تعديل الوسم' })} ${t.name}`} onPress={() => setTagOpen(t)} /></View>)}</HRow>
      <Text variant="h3" level={2}>{L({ en: 'Segments', ar: 'الشرائح' })}</Text>
      {(segs.data ?? []).length === 0 ? <EmptyState title={L({ en: 'No segments yet', ar: 'لا توجد شرائح بعد' })} /> : (segs.data ?? []).map((s) => (
        <Card key={s.id} style={{ gap: 6 }}><HRow gap={2} wrap><Text variant="h3">{s.name}</Text><Badge tone="info" label={L(OBJ[s.object].plural)} /><Badge tone={s.kind === 'dynamic' ? 'accent' : 'neutral'} label={s.kind === 'dynamic' ? L({ en: 'Live rules', ar: 'قواعد مباشرة' }) : L({ en: 'Hand-picked', ar: 'مختارة يدويا' })} /></HRow>
          {s.kind === 'dynamic' ? <Text tone="text-muted">{s.rules.map((r) => `${r.field} ${L({ en: OP_LABEL[r.op][0], ar: OP_LABEL[r.op][1] })} ${r.value ?? ''}`).join(' · ')}</Text> : <Text tone="text-muted">{L({ en: `${s.static_count} picked`, ar: `${s.static_count} مختار` })}</Text>}
          <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Members', ar: 'الأعضاء' })} accessibilityLabel={`${L({ en: 'Members of', ar: 'أعضاء' })} ${s.name}`} onPress={() => setMembers(s)} /><Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit segment', ar: 'تعديل الشريحة' })} ${s.name}`} onPress={() => setOpen(s)} /><Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Delete segment', ar: 'حذف الشريحة' })} ${s.name}`} onPress={() => void del(() => api.deleteSegment(s.id))} /></HRow></Card>))}
      {tagOpen ? <TagDialog tag={tagOpen === 'new' ? null : tagOpen} isAdmin={!!session?.isAdmin} onClose={() => setTagOpen(null)} onChanged={() => { tags.reload(); }} /> : null}
      {open ? <SegmentDialog seg={open === 'new' ? null : open} onClose={() => setOpen(null)} onChanged={() => segs.reload()} /> : null}
      {members ? <MembersDialog seg={members} onClose={() => setMembers(null)} onChanged={() => segs.reload()} /> : null}
    </Page>
  );
}

function TagDialog({ tag, isAdmin, onClose, onChanged }: { tag: Tag | null; isAdmin: boolean; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [name, setName] = useState(tag?.name ?? ''); const [color, setColor] = useState(tag?.color ?? '#2f6fb3'); const [err, setErr] = useState<string | null>(null);
  const go = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={tag ? L({ en: 'Edit tag', ar: 'تعديل الوسم' }) : L({ en: 'New tag', ar: 'وسم جديد' })} size="sm" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{tag && isAdmin ? <Button variant="ghost" label={L({ en: 'Delete tag', ar: 'حذف الوسم' })} onPress={() => void go(() => api.deleteTag(tag.id))} /> : null}<Button label={L({ en: 'Save', ar: 'حفظ' })} disabled={!name.trim()} onPress={() => void go(() => api.saveTag(tag?.id ?? null, name, color))} testID="save-tag" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Tag name', ar: 'اسم الوسم' })} value={name} onChangeText={setName} /><TextField label={L({ en: 'Colour (hex, for example #2f6fb3)', ar: 'اللون (مثل #2f6fb3)' })} value={color} onChangeText={setColor} ltr /></Stack>
    </Dialog>
  );
}

function SegmentDialog({ seg, onClose, onChanged }: { seg: Segment | null; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [name, setName] = useState(seg?.name ?? ''); const [object, setObject] = useState<SegmentObject>(seg?.object ?? 'lead'); const [kind, setKind] = useState<'static' | 'dynamic'>(seg?.kind ?? 'dynamic');
  const [rules, setRules] = useState<SegmentRule[]>(seg?.rules?.length ? seg.rules : [{ field: 'city', op: 'eq', value: '' }]); const [err, setErr] = useState<string | null>(null); const [prev, setPrev] = useState<{ count: number; names: string[] } | null>(null);
  const fields = [{ value: 'tag', label: L({ en: 'Tag', ar: 'وسم' }) }, ...OBJ[object].fields.filter((f) => f.type !== 'checkbox').map((f) => ({ value: f.key, label: L(f.label) }))];
  const set = (i: number, p: Partial<SegmentRule>) => setRules(rules.map((r, k) => (k === i ? { ...r, ...p } : r)));
  useEffect(() => { if (kind !== 'dynamic') return; let live = true; void api.previewSegment(object, rules).then((p) => { if (live) setPrev({ count: p.count, names: p.sample.slice(0, 5).map((r) => OBJ[object].title(r)) }); }).catch(() => { if (live) setPrev(null); }); return () => { live = false; }; }, [object, kind, rules]);
  const save = async () => { setErr(null); try { await api.saveSegment(seg?.id ?? null, { name, object, kind, rules: kind === 'dynamic' ? rules : [] }); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={seg ? L({ en: 'Edit segment', ar: 'تعديل الشريحة' }) : L({ en: 'New segment', ar: 'شريحة جديدة' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} disabled={!name.trim()} onPress={() => void save()} testID="save-segment" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Segment name', ar: 'اسم الشريحة' })} value={name} onChangeText={setName} />
        <HRow gap={3} wrap><View style={{ minWidth: 180 }}><Select label={L({ en: 'Who', ar: 'من' })} value={object} disabled={!!seg} onChange={(v) => setObject(v as SegmentObject)} options={OBJS.map((o) => ({ value: o, label: L(OBJ[o].plural) }))} /></View>
          <View style={{ minWidth: 200 }}><Select label={L({ en: 'Kind', ar: 'النوع' })} value={kind} disabled={!!seg} onChange={(v) => setKind(v as 'static' | 'dynamic')} options={[{ value: 'dynamic', label: L({ en: 'Live rules', ar: 'قواعد مباشرة' }) }, { value: 'static', label: L({ en: 'Hand-picked list', ar: 'قائمة مختارة يدويا' }) }]} /></View></HRow>
        {kind === 'dynamic' ? <>
          {rules.map((r, i) => (
            <HRow key={i} gap={2} wrap align="flex-end"><View style={{ minWidth: 170 }}><Select label={`${L({ en: 'Field', ar: 'الحقل' })} ${i + 1}`} value={r.field} onChange={(v) => set(i, { field: v, op: v === 'tag' ? 'has' : r.op === 'has' || r.op === 'nothas' ? 'eq' : r.op })} options={fields} /></View>
              <View style={{ minWidth: 170 }}><Select label={`${L({ en: 'Condition', ar: 'الشرط' })} ${i + 1}`} value={r.op} onChange={(v) => set(i, { op: v as RuleOp })} options={RULE_OPS.filter((o) => (r.field === 'tag') === (o === 'has' || o === 'nothas') || (r.field !== 'tag' && o !== 'has' && o !== 'nothas')).map((o) => ({ value: o, label: L({ en: OP_LABEL[o][0], ar: OP_LABEL[o][1] }) }))} /></View>
              {NO_VALUE.includes(r.op) ? null : <View style={{ minWidth: 170, flexGrow: 1 }}><TextField label={`${L({ en: 'Value', ar: 'القيمة' })} ${i + 1}`} value={r.value ?? ''} onChangeText={(v) => set(i, { value: v })} /></View>}
              <Button size="sm" variant="ghost" label="×" accessibilityLabel={`${L({ en: 'Remove rule', ar: 'إزالة القاعدة' })} ${i + 1}`} disabled={rules.length === 1} onPress={() => setRules(rules.filter((_, k) => k !== i))} /></HRow>))}
          <HRow><Button size="sm" variant="secondary" label={L({ en: 'Add rule', ar: 'إضافة قاعدة' })} disabled={rules.length >= 50} onPress={() => setRules([...rules, { field: 'city', op: 'eq', value: '' }])} /></HRow>
          <Banner tone="info" body={prev ? `${L({ en: 'Matches now:', ar: 'المطابقون الآن:' })} ${prev.count}${prev.names.length ? ` (${prev.names.join(', ')})` : ''}` : L({ en: 'Checking…', ar: 'جار الفحص…' })} />
        </> : <Text tone="text-muted">{L({ en: 'Save, then use Members to pick who is on the list.', ar: 'احفظ ثم استخدم الأعضاء لاختيار من في القائمة.' })}</Text>}
      </Stack>
    </Dialog>
  );
}

function MembersDialog({ seg, onClose, onChanged }: { seg: Segment; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const members = useLoad(() => api.segmentMembers(seg.id), [seg.id]); const all = useLoad(() => api.list(seg.object), [seg.object]); const tags = useLoad(() => api.tags(), []);
  const [picked, setPicked] = useState<string[] | null>(null); const [tagId, setTagId] = useState(''); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const cur = picked ?? (members.data ?? []).map((m) => m.id); const stat = seg.kind === 'static';
  const run = async (f: () => Promise<unknown>, ok: string) => { setErr(null); setMsg(null); try { await f(); members.reload(); onChanged(); setPicked(null); setMsg(ok); } catch (e) { setErr(errText(e)); } };
  const tagAll = (add: boolean) => run(() => api.applyTag(tagId, seg.object as 'lead' | 'account' | 'contact', (members.data ?? []).map((m) => m.id), add), add ? L({ en: 'Tag added to everyone listed.', ar: 'أضيف الوسم للجميع.' }) : L({ en: 'Tag removed from everyone listed.', ar: 'أزيل الوسم من الجميع.' }));
  return (
    <Dialog title={`${seg.name} · ${(members.data ?? []).length}`} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{stat ? <Button label={L({ en: 'Save members', ar: 'حفظ الأعضاء' })} onPress={() => void run(() => api.setSegmentMembers(seg.id, cur), L({ en: 'Members saved.', ar: 'تم حفظ الأعضاء.' }))} testID="save-members" /> : null}</>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}
        {stat ? (all.data ?? []).map((r) => <Checkbox key={r.id} label={OBJ[seg.object].title(r)} checked={cur.includes(r.id)} onChange={(v) => setPicked(v ? [...cur, r.id] : cur.filter((x) => x !== r.id))} />)
          : (members.data ?? []).length === 0 ? <Text tone="text-muted">{L({ en: 'Nobody matches right now.', ar: 'لا أحد يطابق الآن.' })}</Text> : (members.data ?? []).map((r) => <Text key={r.id}>{OBJ[seg.object].title(r)}</Text>)}
        <HRow gap={2} wrap align="flex-end"><View style={{ minWidth: 180 }}><Select label={L({ en: 'Tag everyone listed', ar: 'وسم كل المدرجين' })} value={tagId} onChange={setTagId} options={(tags.data ?? []).map((t) => ({ value: t.id, label: t.name }))} placeholder="" /></View><Button size="sm" variant="secondary" label={L({ en: 'Add tag', ar: 'إضافة وسم' })} disabled={!tagId || !(members.data ?? []).length} onPress={() => void tagAll(true)} /><Button size="sm" variant="ghost" label={L({ en: 'Remove tag', ar: 'إزالة وسم' })} disabled={!tagId || !(members.data ?? []).length} onPress={() => void tagAll(false)} /></HRow>
      </Stack>
    </Dialog>
  );
}
