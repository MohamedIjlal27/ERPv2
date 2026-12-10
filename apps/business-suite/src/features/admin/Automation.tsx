import { useState, type ReactNode } from 'react';
import { OPS, SETTABLE, TRIGGER_OBJECT, type AutoAction, type AutoTrigger, type AutomationRule, type Condition } from '@/core/automation';
import { api } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';

const Guard = ({ children, title }: { children: ReactNode; title: string }) => { const { session } = useSession(); return session?.isAdmin ? <>{children}</> : <Page title={title}><DeniedState /></Page>; };
const TRIGGERS: { value: AutoTrigger; label: Pair }[] = [{ value: 'lead_created', label: { en: 'A lead is created', ar: 'إنشاء عميل محتمل' } }, { value: 'opportunity_created', label: { en: 'A deal is created', ar: 'إنشاء فرصة' } }, { value: 'opportunity_stage_changed', label: { en: 'A deal changes stage', ar: 'تغيّر مرحلة الفرصة' } }];
const ACTIONS: { value: AutoAction; label: Pair }[] = [{ value: 'create_task', label: { en: 'Create a task', ar: 'إنشاء مهمة' } }, { value: 'set_field', label: { en: 'Set a field', ar: 'تعيين حقل' } }, { value: 'send_email', label: { en: 'Send an email', ar: 'إرسال بريد' } }];
const FIELDS: Record<'lead' | 'opportunity', { value: string; label: Pair }[]> = {
  lead: [{ value: 'source', label: { en: 'Source', ar: 'المصدر' } }, { value: 'status', label: { en: 'Status', ar: 'الحالة' } }, { value: 'rating', label: { en: 'Rating', ar: 'التقييم' } }, { value: 'industry', label: { en: 'Industry', ar: 'القطاع' } }, { value: 'city', label: { en: 'City', ar: 'المدينة' } }, { value: 'country', label: { en: 'Country', ar: 'الدولة' } }, { value: 'company_name', label: { en: 'Company', ar: 'الشركة' } }, { value: 'email', label: { en: 'Email', ar: 'البريد' } }, { value: 'score', label: { en: 'Score', ar: 'الدرجة' } }],
  opportunity: [{ value: 'stage_name', label: { en: 'Stage', ar: 'المرحلة' } }, { value: 'type', label: { en: 'Type', ar: 'النوع' } }, { value: 'lead_source', label: { en: 'Source', ar: 'المصدر' } }, { value: 'amount', label: { en: 'Amount (fils)', ar: 'المبلغ (فلس)' } }, { value: 'name', label: { en: 'Name', ar: 'الاسم' } }, { value: 'next_step', label: { en: 'Next step', ar: 'الخطوة التالية' } }],
};
const OPLABEL: Record<string, Pair> = { eq: { en: 'is', ar: 'يساوي' }, neq: { en: 'is not', ar: 'لا يساوي' }, contains: { en: 'contains', ar: 'يحتوي' }, gt: { en: 'is more than', ar: 'أكبر من' }, lt: { en: 'is less than', ar: 'أقل من' }, empty: { en: 'is empty', ar: 'فارغ' }, not_empty: { en: 'is not empty', ar: 'غير فارغ' } };

const blank = (): Omit<AutomationRule, 'id' | 'version'> => ({ name: '', active: true, trigger: 'lead_created', conditions: [], action: 'create_task', params: { subject: '', due_in_days: 1, kind: 'task' } });

export function Automation() {
  const { L, locale } = useI18n(); const title = L({ en: 'Automation', ar: 'الأتمتة' }); const rules = useLoad(() => api.automationRules(), []); const runs = useLoad(() => api.automationRuns(), []); const [edit, setEdit] = useState<AutomationRule | 'new' | null>(null);
  const trig = (t: string) => L(TRIGGERS.find((x) => x.value === t)!.label); const act = (t: string) => L(ACTIONS.find((x) => x.value === t)!.label);
  return (
    <Guard title={title}><Page title={title} actions={<Button label={L({ en: 'New rule', ar: 'قاعدة جديدة' })} onPress={() => setEdit('new')} testID="new-rule" />}>
      <Banner tone="info" body={L({ en: 'A rule watches for something to happen to a record. If every condition matches, it does one thing: creates a task, sets a field, or sends an email. A rule never starts another rule, and every run is listed below, including the ones that failed.', ar: 'تراقب القاعدة حدوث شيء لسجل. إن تحققت كل الشروط فإنها تنفذ أمرًا واحدًا: إنشاء مهمة أو تعيين حقل أو إرسال بريد. لا تشغّل القاعدة قاعدة أخرى، وتُسجل كل عملية بما فيها الفاشلة.' })} />
      <DataTable caption={title} rows={rules.data ?? []} rowKey={(r) => r.id} loading={rules.loading} onRowPress={setEdit} rowLabel={(r) => r.name} empty={L({ en: 'No rules yet.', ar: 'لا توجد قواعد بعد.' })} columns={[
        { key: 'n', label: L({ en: 'Rule', ar: 'القاعدة' }), primary: true, render: (r) => <Text weight="600">{r.name}</Text> }, { key: 't', label: L({ en: 'When', ar: 'عندما' }), hideOnPhone: true, render: (r) => <Text>{trig(r.trigger)}</Text> },
        { key: 'a', label: L({ en: 'Then', ar: 'إذن' }), render: (r) => <Text>{act(r.action)}</Text> }, { key: 's', label: '', render: (r) => <Badge tone={r.active ? 'success' : undefined} label={r.active ? L({ en: 'On', ar: 'يعمل' }) : L({ en: 'Off', ar: 'موقوف' })} /> }]} />
      <Card style={{ gap: 4 }}>
        <Text variant="h3" level={2}>{L({ en: 'What the rules did', ar: 'ما نفذته القواعد' })}</Text>
        {(runs.data ?? []).length ? (runs.data ?? []).slice(0, 30).map((r) => <HRow key={r.id} gap={2} wrap><Text tone="text-muted" style={{ minWidth: 150 }}>{new Date(r.at).toLocaleString(locale === 'ar' ? 'ar-AE' : 'en-GB')}</Text><Text weight="600">{r.rule_name}</Text><Badge tone={r.ok ? 'success' : 'danger'} label={r.ok ? L({ en: 'Done', ar: 'تم' }) : L({ en: 'Failed', ar: 'فشل' })} /><Text tone="text-muted">{r.detail}</Text></HRow>) : <Text tone="text-muted">{L({ en: 'Nothing yet.', ar: 'لا شيء بعد.' })}</Text>}
      </Card>
      {edit ? <RuleDialog rule={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); rules.reload(); runs.reload(); }} /> : null}
    </Page></Guard>
  );
}

function RuleDialog({ rule, onClose, onDone }: { rule: AutomationRule | null; onClose: () => void; onDone: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [v, setV] = useState<Omit<AutomationRule, 'id' | 'version'>>(rule ? { name: rule.name, active: rule.active, trigger: rule.trigger, conditions: rule.conditions, action: rule.action, params: rule.params } : blank()); const [err, setErr] = useState<string | null>(null);
  const obj = TRIGGER_OBJECT[v.trigger]; const p = (k: string) => String(v.params[k] ?? ''); const setP = (k: string, x: string | number) => setV({ ...v, params: { ...v.params, [k]: x } });
  const setCond = (i: number, c: Partial<Condition>) => setV({ ...v, conditions: v.conditions.map((x, j) => (j === i ? { ...x, ...c } : x)) });
  const changeAction = (a: AutoAction) => setV({ ...v, action: a, params: a === 'create_task' ? { subject: '', due_in_days: 1, kind: 'task' } : a === 'set_field' ? { field: SETTABLE[obj][0]!, value: '' } : { to: 'owner', subject: '', body: '' } });
  const save = async () => { setErr(null); try { await api.saveAutomationRule(rule?.id ?? null, v); onDone(); } catch (e) { setErr(errText(e)); } };
  const del = async () => { if (!rule) return; try { await api.deleteAutomationRule(rule.id); onDone(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={rule ? rule.name : L({ en: 'New rule', ar: 'قاعدة جديدة' })} size="lg" onClose={onClose} footer={<>{rule ? <Button variant="danger" label={L({ en: 'Delete', ar: 'حذف' })} onPress={del} /> : null}<Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save rule', ar: 'حفظ القاعدة' })} onPress={save} disabled={!v.name.trim()} testID="save-rule" /></>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <TextField label={L({ en: 'Rule name', ar: 'اسم القاعدة' })} value={v.name} onChangeText={(x) => setV({ ...v, name: x })} required /><Checkbox label={L({ en: 'The rule is on', ar: 'القاعدة تعمل' })} checked={v.active} onChange={(x) => setV({ ...v, active: x })} />
      <Select label={L({ en: 'When', ar: 'عندما' })} value={v.trigger} onChange={(x) => { const t = x as AutoTrigger; setV({ ...v, trigger: t, conditions: [], action: 'create_task', params: { subject: '', due_in_days: 1, kind: 'task' } }); }} options={TRIGGERS.map((t) => ({ value: t.value, label: L(t.label) }))} />
      <Stack gap={2}><Text weight="600">{L({ en: 'And all of these are true (optional)', ar: 'وكل ما يلي صحيح (اختياري)' })}</Text>
        {v.conditions.map((c, i) => (
          <HRow key={i} gap={2} wrap align="flex-end"><Select label={L({ en: 'Field', ar: 'الحقل' })} value={c.field} onChange={(x) => setCond(i, { field: x })} options={FIELDS[obj].map((f) => ({ value: f.value, label: L(f.label) }))} /><Select label={L({ en: 'Test', ar: 'الاختبار' })} value={c.op} onChange={(x) => setCond(i, { op: x as Condition['op'] })} options={OPS.map((o) => ({ value: o, label: L(OPLABEL[o]!) }))} />
            {c.op !== 'empty' && c.op !== 'not_empty' ? <TextField label={L({ en: 'Value', ar: 'القيمة' })} value={c.value ?? ''} onChangeText={(x) => setCond(i, { value: x })} /> : null}
            <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'إزالة' })} onPress={() => setV({ ...v, conditions: v.conditions.filter((_, j) => j !== i) })} /></HRow>))}
        {v.conditions.length < 5 ? <Button size="sm" variant="secondary" label={L({ en: 'Add a condition', ar: 'إضافة شرط' })} onPress={() => setV({ ...v, conditions: [...v.conditions, { field: FIELDS[obj][0]!.value, op: 'eq', value: '' }] })} testID="add-condition" /> : null}</Stack>
      <Select label={L({ en: 'Then', ar: 'إذن' })} value={v.action} onChange={(x) => changeAction(x as AutoAction)} options={ACTIONS.map((a) => ({ value: a.value, label: L(a.label) }))} />
      {v.action === 'create_task' ? <><TextField label={L({ en: 'Task subject (use {{last_name}} style fields)', ar: 'موضوع المهمة (يمكن استخدام {{last_name}})' })} value={p('subject')} onChangeText={(x) => setP('subject', x)} required /><TextField label={L({ en: 'Due in (days)', ar: 'الاستحقاق بعد (أيام)' })} value={p('due_in_days')} onChangeText={(x) => setP('due_in_days', Number(x) || 0)} ltr inputMode="numeric" />
        <Select label={L({ en: 'Kind', ar: 'النوع' })} value={p('kind') || 'task'} onChange={(x) => setP('kind', x)} options={[{ value: 'task', label: L({ en: 'Task', ar: 'مهمة' }) }, { value: 'call', label: L({ en: 'Call', ar: 'مكالمة' }) }]} /></> : null}
      {v.action === 'set_field' ? <><Select label={L({ en: 'Field', ar: 'الحقل' })} value={p('field')} onChange={(x) => setP('field', x)} options={SETTABLE[obj].map((f) => ({ value: f, label: f }))} /><TextField label={L({ en: 'New value', ar: 'القيمة الجديدة' })} value={p('value')} onChangeText={(x) => setP('value', x)} /></> : null}
      {v.action === 'send_email' ? <><Select label={L({ en: 'To', ar: 'إلى' })} value={p('to') || 'owner'} onChange={(x) => setP('to', x)} options={[{ value: 'owner', label: L({ en: 'The record owner', ar: 'مالك السجل' }) }, { value: 'address', label: L({ en: 'A fixed address', ar: 'عنوان ثابت' }) }]} />
        {p('to') === 'address' ? <TextField label={L({ en: 'Email address', ar: 'عنوان البريد' })} value={p('address')} onChangeText={(x) => setP('address', x)} ltr /> : null}
        <TextField label={L({ en: 'Subject', ar: 'الموضوع' })} value={p('subject')} onChangeText={(x) => setP('subject', x)} required /><TextField label={L({ en: 'Message', ar: 'الرسالة' })} value={p('body')} onChangeText={(x) => setP('body', x)} multiline /></> : null}
    </Dialog>
  );
}

export function EmailOutbox() {
  const { L, locale } = useI18n(); const title = L({ en: 'Email outbox', ar: 'صندوق البريد الصادر' }); const rows = useLoad(() => api.outbox(), []);
  return (
    <Guard title={title}><Page title={title}>
      <Banner tone="info" body={L({ en: 'Messages the system sends for you: order updates to customers and automation emails. Failed ones are tried again a few times. Message texts are not shown here.', ar: 'الرسائل التي يرسلها النظام نيابة عنك: تحديثات الطلبات للعملاء ورسائل الأتمتة. تُعاد المحاولة للرسائل الفاشلة عدة مرات. لا تظهر نصوص الرسائل هنا.' })} />
      <DataTable caption={title} rows={rows.data ?? []} rowKey={(r) => r.id} loading={rows.loading} empty={L({ en: 'Nothing sent yet.', ar: 'لم يُرسل شيء بعد.' })} columns={[
        { key: 'w', label: L({ en: 'When', ar: 'الوقت' }), primary: true, render: (r) => <Text>{new Date(r.created_at).toLocaleString(locale === 'ar' ? 'ar-AE' : 'en-GB')}</Text> }, { key: 'k', label: L({ en: 'Kind', ar: 'النوع' }), render: (r) => <Text>{r.kind.replace('order_', '').replace('_', ' ')}</Text> },
        { key: 't', label: L({ en: 'To', ar: 'إلى' }), hideOnPhone: true, render: (r) => <Text style={{ writingDirection: 'ltr' }}>{r.to_email}</Text> },
        { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (r) => <Badge tone={r.status === 'sent' ? 'success' : r.status === 'failed' ? 'danger' : 'warning'} label={r.status} /> }]} />
    </Page></Guard>
  );
}
