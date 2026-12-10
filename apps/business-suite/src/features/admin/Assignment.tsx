import { useState } from 'react';
import { api, type AssignmentRule } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';

const FIELDS: { value: AssignmentRule['field']; label: Pair }[] = [{ value: 'source', label: { en: 'Lead source', ar: 'مصدر العميل المحتمل' } }, { value: 'industry', label: { en: 'Industry', ar: 'القطاع' } }, { value: 'country', label: { en: 'Country', ar: 'الدولة' } }, { value: 'city', label: { en: 'City', ar: 'المدينة' } }, { value: '*', label: { en: 'Every lead (catch-all)', ar: 'كل عميل محتمل (القاعدة العامة)' } }];

/** Who new leads go to. The first active rule that matches wins; inside a rule the owners take turns. A lead nobody matches stays with the person who created it. */
export function AssignmentRules() {
  const { L } = useI18n(); const errText = useErrorText(); const { session } = useSession(); const title = L({ en: 'Lead assignment', ar: 'إسناد العملاء المحتملين' });
  const rules = useLoad(() => (session?.isAdmin ? api.assignmentRules() : Promise.resolve([])), [session?.isAdmin]); const people = useLoad(() => api.users(), []); const [edit, setEdit] = useState<AssignmentRule | 'new' | null>(null); const [err, setErr] = useState<string | null>(null);
  if (!session?.isAdmin) return <Page title={title}><DeniedState /></Page>;
  const name = (id: string) => people.data?.find((u) => u.id === id)?.name ?? '–';
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); rules.reload(); } catch (e) { setErr(errText(e)); } };
  const list = rules.data ?? [];
  return (
    <Page title={title} actions={<Button label={L({ en: 'Add a rule', ar: 'إضافة قاعدة' })} onPress={() => setEdit('new')} testID="new-rule" />}>
      <Banner tone="info" body={L({ en: 'Rules are checked from the top. The first active rule that matches decides the owner; if it lists several people they take turns. Put a catch-all rule last. A lead that matches nothing stays with the person who created it.', ar: 'تُفحص القواعد من الأعلى. أول قاعدة مفعّلة تطابق تحدد المالك؛ وإن ضمّت عدة أشخاص فإنهم يتناوبون. ضع القاعدة العامة في الآخر. العميل المحتمل الذي لا يطابق شيئًا يبقى لدى من أنشأه.' })} />
      {err ? <Banner tone="danger" body={err} /> : null}
      <DataTable caption={title} rows={list} rowKey={(r) => r.id} loading={rules.loading} onRowPress={setEdit} rowLabel={(r) => `${L({ en: 'Edit rule', ar: 'تعديل القاعدة' })} ${r.position}`}
        empty={<EmptyState title={L({ en: 'No rules yet', ar: 'لا توجد قواعد بعد' })} body={L({ en: 'New leads stay with the person who creates them.', ar: 'يبقى العميل المحتمل الجديد لدى من ينشئه.' })} />}
        columns={[
          { key: 'p', label: '#', render: (r) => <Text>{r.position}</Text> },
          { key: 'f', label: L({ en: 'When', ar: 'عندما' }), primary: true, render: (r) => <Text weight="600">{r.field === '*' ? L(FIELDS[4]!.label) : `${L(FIELDS.find((f) => f.value === r.field)!.label)} = ${r.equals}`}</Text> },
          { key: 'o', label: L({ en: 'Owners', ar: 'المالكون' }), render: (r) => <Text>{r.owner_ids.map(name).join(', ')}</Text> },
          { key: 'a', label: '', render: (r) => (r.active ? <Badge tone="success" label={L({ en: 'On', ar: 'مفعّلة' })} /> : <Badge label={L({ en: 'Off', ar: 'متوقفة' })} />) },
          { key: 'm', label: '', render: (r) => <HRow gap={1}><Button size="sm" variant="ghost" label="↑" accessibilityLabel={`${L({ en: 'Move up', ar: 'نقل لأعلى' })} ${r.position}`} onPress={() => void act(() => api.moveAssignmentRule(r.id, -1))} /><Button size="sm" variant="ghost" label="↓" accessibilityLabel={`${L({ en: 'Move down', ar: 'نقل لأسفل' })} ${r.position}`} onPress={() => void act(() => api.moveAssignmentRule(r.id, 1))} /></HRow> },
        ]} />
      {edit ? <RuleDialog rule={edit === 'new' ? null : edit} people={people.data ?? []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); rules.reload(); }} /> : null}
    </Page>
  );
}

function RuleDialog({ rule, people, onClose, onSaved }: { rule: AssignmentRule | null; people: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [field, setField] = useState<AssignmentRule['field']>(rule?.field ?? 'source'); const [equals, setEquals] = useState(rule?.equals ?? ''); const [owners, setOwners] = useState<string[]>(rule?.owner_ids ?? []); const [active, setActive] = useState(rule?.active ?? true); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await api.saveAssignmentRule(rule?.id ?? null, { field, equals: field === '*' ? '' : equals, owner_ids: owners, active }); onSaved(); } catch (e) { setErr(errText(e)); } };
  const del = async () => { if (!rule) return; try { await api.deleteAssignmentRule(rule.id); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={rule ? `${L({ en: 'Rule', ar: 'قاعدة' })} ${rule.position}` : L({ en: 'New rule', ar: 'قاعدة جديدة' })} onClose={onClose} footer={<>{rule ? <Button variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} onPress={() => void del()} /> : null}<Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void save()} disabled={!owners.length || (field !== '*' && !equals.trim())} testID="save-rule" /></>}>
      <Stack gap={3}>
        {err ? <Banner tone="danger" body={err} /> : null}
        <Select label={L({ en: 'When this matches', ar: 'عندما يطابق' })} value={field} onChange={(v) => setField(v as AssignmentRule['field'])} options={FIELDS.map((f) => ({ value: f.value, label: L(f.label) }))} />
        {field !== '*' ? <TextField label={L({ en: 'Equals (not case sensitive)', ar: 'يساوي (دون حساسية لحالة الأحرف)' })} value={equals} onChangeText={setEquals} required /> : null}
        <Card style={{ gap: 4 }}><Text weight="600">{L({ en: 'Owners (they take turns)', ar: 'المالكون (يتناوبون)' })}</Text>{people.map((p) => <Checkbox key={p.id} label={p.name} checked={owners.includes(p.id)} onChange={(on) => setOwners(on ? [...owners, p.id] : owners.filter((x) => x !== p.id))} />)}</Card>
        <Checkbox label={L({ en: 'Rule is on', ar: 'القاعدة مفعّلة' })} checked={active} onChange={setActive} />
      </Stack>
    </Dialog>
  );
}
