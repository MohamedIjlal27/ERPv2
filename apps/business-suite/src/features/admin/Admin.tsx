import { RoleEditor } from './Setup';
import { useState } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import { SECURABLE, ACTIONS, type Action, type Grants, type PermissionSet } from '@/core/permissions';
import { CUSTOM_TYPES, type CustomFieldDef, type CustomType } from '@/core/customFields';
import { api, ApiError, OBJECTS, type ObjectName, type UserRow } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, Row as HRow, Select, Skeleton, Stack, Text, TextField, type Column } from '@/ui';
import { Page, useErrorText, useLoad, useLookups } from '../common';
import { OBJ } from '../crm/config';
import { useSession } from '../session';

const Guard = ({ children, title, manager }: { children: React.ReactNode; title: string; manager?: boolean }) => { const { session } = useSession(); return (manager ? session?.canManageAccess : session?.isAdmin) ? <>{children}</> : <Page title={title}><DeniedState /></Page>; };

export function Users() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const [err, setErr] = useState<string | null>(null);
  const users = useLoad(() => api.adminUsers().catch(() => []), []); const roles = useLoad(() => api.roles(), []); const sets = useLoad(() => api.permissionSets().catch(() => []), []);
  const act = async (f: () => Promise<void>) => { setErr(null); try { await f(); users.reload(); } catch (e) { setErr(errText(e)); } };
  const depth = (id: string | null): number => { let d = 0; let r = roles.data?.find((x) => x.id === id); while (r?.parentId) { d++; r = roles.data?.find((x) => x.id === r!.parentId); } return d; };
  const cols: Column<UserRow>[] = [
    { key: 'name', label: L({ en: 'Person', ar: 'الشخص' }), render: (u) => <View><Text weight="600">{u.name}</Text><Text variant="caption" tone="text-muted">{u.email}</Text></View>, sort: (u) => u.name },
    { key: 'role', label: L({ en: 'Role', ar: 'الدور' }), render: (u) => <Select hideLabel label={`${L({ en: 'Role of', ar: 'دور' })} ${u.name}`} value={u.role_id ?? ''} placeholder={L({ en: '(no role)', ar: '(بدون دور)' })} onChange={(v) => void act(() => api.setUserRole(u.id, v || null))} options={(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))} /> },
    { key: 'sets', label: L({ en: 'Permission sets', ar: 'مجموعات الصلاحيات' }), render: (u) => <View style={{ gap: 2 }}>{(sets.data ?? []).map((s) => <Checkbox key={s.id} label={`${s.name}`} checked={u.set_ids.includes(s.id)} onChange={(on) => void act(() => api.assignSets(u.id, on ? [...u.set_ids, s.id] : u.set_ids.filter((x) => x !== s.id)))} />)}</View> },
    { key: 'active', label: L({ en: 'Status', ar: 'الحالة' }), render: (u) => <HRow gap={2}>{u.is_admin ? <Badge tone="accent" label={L({ en: 'Admin', ar: 'مسؤول' })} /> : null}<Button size="sm" variant="secondary" label={u.active ? L({ en: 'Deactivate', ar: 'تعطيل' }) : L({ en: 'Activate', ar: 'تفعيل' })} accessibilityLabel={`${u.active ? L({ en: 'Deactivate', ar: 'تعطيل' }) : L({ en: 'Activate', ar: 'تفعيل' })} ${u.name}`} onPress={() => void act(() => api.setUserActive(u.id, !u.active))} /></HRow> },
  ];
  return (
    <Guard manager title={L({ en: 'Users and roles', ar: 'المستخدمون والأدوار' })}><Page title={L({ en: 'Users and roles', ar: 'المستخدمون والأدوار' })}>
      <Banner tone="info" body={L({ en: 'A role decides whose records a person can see: their own and those of everyone below them. Permission sets decide what they can do. Changes apply immediately.', ar: 'يحدد الدور سجلات من يمكن للشخص رؤيتها: سجلاته وسجلات كل من هم تحته. وتحدد مجموعات الصلاحيات ما يمكنه فعله. تُطبَّق التغييرات فورًا.' })} />
      {err ? <Banner tone="danger" body={err} /> : null}
      <RoleEditor roles={roles.data ?? []} onChanged={() => { roles.reload(); users.reload(); }} />
      <DataTable caption={L({ en: 'Users', ar: 'المستخدمون' })} columns={cols} rows={users.data ?? []} rowKey={(u) => u.id} loading={users.loading} />
      <Text variant="caption" tone="text-muted">{locale === 'ar' ? 'دعوة مستخدمين جدد تتطلب خادم Node وقاعدة بيانات PostgreSQL.' : 'Inviting new people needs your Node server project (email invites).'}</Text>
    </Page></Guard>
  );
}

export function Permissions() {
  const { L } = useI18n(); const errText = useErrorText();
  const sets = useLoad(() => api.permissionSets().catch(() => []), []);
  const [sel, setSel] = useState(''); const [draft, setDraft] = useState<PermissionSet | null>(null); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState(false);
  const cur = draft ?? (sets.data ?? []).find((s) => s.id === (sel || sets.data?.[0]?.id)) ?? null;
  const pick = (id: string) => { setSel(id); setDraft(null); setOk(false); };
  const edit = (f: (s: PermissionSet) => PermissionSet) => { if (cur) { setDraft(f(structuredClone(cur))); setOk(false); } };
  const save = async () => { if (!cur) return; setErr(null); try { await api.saveSetGrants(cur.id, cur.grants, cur.fields); setOk(true); setDraft(null); sets.reload(); } catch (e) { setErr(errText(e)); } };
  const ACT_LABEL: Record<Action, { en: string; ar: string }> = { read: { en: 'Read', ar: 'قراءة' }, issue: { en: 'Issue and void invoices', ar: 'إصدار الفواتير وإلغاؤها' }, receive: { en: 'Receive goods', ar: 'استلام البضاعة' }, pay: { en: 'Pay suppliers', ar: 'دفع الموردين' }, post: { en: 'Post entries', ar: 'ترحيل القيود' }, admin: { en: 'Manage', ar: 'إدارة' }, complete: { en: 'Confirm production', ar: 'تأكيد الإنتاج' }, log: { en: 'Record time', ar: 'تسجيل الوقت' }, send: { en: 'Send', ar: 'إرسال' }, create: { en: 'Create', ar: 'إنشاء' }, edit: { en: 'Edit', ar: 'تعديل' }, delete: { en: 'Delete', ar: 'حذف' }, view_all: { en: 'See all records', ar: 'رؤية كل السجلات' }, refund: { en: 'Refund', ar: 'استرداد' }, modify_all: { en: 'Edit all records', ar: 'تعديل كل السجلات' } };
  return (
    <Guard manager title={L({ en: 'Permission sets', ar: 'مجموعات الصلاحيات' })}><Page title={L({ en: 'Permission sets', ar: 'مجموعات الصلاحيات' })}>
      <Banner tone="info" body={L({ en: 'A person\'s rights are all their permission sets added together. Fields marked "protected" (amounts, ratings, tax numbers, cost) are hidden unless a set grants them: reports, exports and lists all respect this.', ar: 'صلاحيات الشخص هي مجموع كل مجموعات صلاحياته. الحقول «المحمية» (المبالغ، التقييم، الأرقام الضريبية، التكلفة) تبقى مخفية ما لم تمنحها مجموعة: تحترم ذلك التقارير والتصدير والقوائم.' })} />
      {sets.loading ? <Skeleton height={120} /> : null}
      <Card><HRow gap={3} wrap align="flex-end"><View style={{ flexBasis: 260 }}><Select label={L({ en: 'Permission set', ar: 'مجموعة الصلاحيات' })} value={cur?.id ?? ''} onChange={pick} options={(sets.data ?? []).map((s) => ({ value: s.id, label: s.name }))} /></View></HRow></Card>
      {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={L({ en: 'Saved. It applies to everyone with this set right away.', ar: 'تم الحفظ. يُطبَّق فورًا على كل من لديه هذه المجموعة.' })} /> : null}
      {cur ? <>
        <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'What this set can do', ar: 'ما تستطيع هذه المجموعة فعله' })}</Text>
          {OBJECTS.map((o: ObjectName) => (
            <View key={o} role="group" aria-label={L(OBJ[o].plural)} style={{ gap: 2, paddingVertical: 4 }}><Text weight="600">{L(OBJ[o].plural)}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 }}>{ACTIONS.map((a) => <Checkbox key={a} label={`${L(ACT_LABEL[a])}`} checked={cur.grants[o]?.[a] === true} onChange={(on) => edit((s) => { s.grants[o] = { ...(s.grants[o] as Grants | undefined), [a]: on }; return s; })} />)}</View></View>
          ))}</Card>
        <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Protected fields', ar: 'الحقول المحمية' })}</Text>
          {Object.entries(SECURABLE).flatMap(([o, fs]) => fs.map((f) => { const k = `${o}.${f}`; const v = cur.fields[k] ?? { read: false, edit: false }; return (
            <HRow key={k} justify="space-between" wrap gap={3}><Text>{`${o} · ${f.replace(/_/g, ' ')}`}</Text>
              <HRow gap={3}><Checkbox label={`${L({ en: 'Can see', ar: 'يرى' })} ${k}`} checked={v.read || v.edit} onChange={(on) => edit((s) => { s.fields[k] = { read: on, edit: on ? s.fields[k]?.edit === true : false }; return s; })} /><Checkbox label={`${L({ en: 'Can change', ar: 'يغيّر' })} ${k}`} checked={v.edit} onChange={(on) => edit((s) => { s.fields[k] = { read: on || (s.fields[k]?.read ?? false), edit: on }; return s; })} /></HRow></HRow>); }))}</Card>
        <HRow gap={2}><Button label={L({ en: 'Save permission set', ar: 'حفظ مجموعة الصلاحيات' })} onPress={save} disabled={!draft} testID="save-set" /></HRow>
      </> : null}
    </Page></Guard>
  );
}

const TYPE_LABEL: Record<CustomType, { en: string; ar: string }> = { text: { en: 'Text', ar: 'نص' }, number: { en: 'Number', ar: 'رقم' }, date: { en: 'Date', ar: 'تاريخ' }, picklist: { en: 'Pick-list', ar: 'قائمة اختيار' }, checkbox: { en: 'Checkbox', ar: 'مربع اختيار' }, currency: { en: 'Amount (AED)', ar: 'مبلغ (درهم)' }, lookup: { en: 'Link to a record', ar: 'رابط إلى سجل' } };
export function Fields() {
  const { L, locale } = useI18n(); const errText = useErrorText();
  const defs = useLoad(() => api.customFields(), []); const [edit, setEdit] = useState<Partial<CustomFieldDef> | null>(null); const [err, setErr] = useState<string | null>(null); const [opts, setOpts] = useState('');
  const save = async () => {
    if (!edit) return; setErr(null);
    try { await api.saveCustomField({ id: edit.id, object: edit.object ?? 'lead', key: (edit.key ?? '').trim(), label: { en: edit.label?.en ?? '', ar: edit.label?.ar || edit.label?.en || '' }, type: edit.type ?? 'text', required: !!edit.required, sensitive: !!edit.sensitive, options: edit.type === 'picklist' ? opts.split(',').map((x) => x.trim()).filter(Boolean) : undefined }); setEdit(null); defs.reload(); }
    catch (e) { setErr(e instanceof ApiError && e.code === 'INVALID_INPUT' ? L({ en: 'Check the key (lowercase letters, digits and underscores, starting with a letter) and the choices for a pick-list.', ar: 'تحقق من المفتاح (أحرف صغيرة وأرقام وشرطة سفلية، يبدأ بحرف) وخيارات قائمة الاختيار.' }) : errText(e)); }
  };
  const del = async (d: CustomFieldDef) => { try { await api.deleteCustomField(d.id); defs.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Guard title={L({ en: 'Custom fields', ar: 'الحقول المخصصة' })}><Page title={L({ en: 'Custom fields', ar: 'الحقول المخصصة' })} actions={<Button label={L({ en: 'New custom field', ar: 'حقل مخصص جديد' })} onPress={() => { setEdit({ object: 'lead', type: 'text', required: false, sensitive: false }); setOpts(''); setErr(null); }} testID="new-field" />}>
      <Banner tone="info" body={L({ en: 'Custom fields appear in forms, lists, imports and reports without any technical work. A field that holds data cannot be deleted or change type.', ar: 'تظهر الحقول المخصصة في النماذج والقوائم والاستيراد والتقارير دون أي عمل تقني. لا يمكن حذف حقل يحتوي بيانات أو تغيير نوعه.' })} />
      {err && !edit ? <Banner tone="danger" body={err} /> : null}
      <DataTable caption={L({ en: 'Custom fields', ar: 'الحقول المخصصة' })} rows={defs.data ?? []} rowKey={(d) => d.id} loading={defs.loading} columns={[
        { key: 'object', label: L({ en: 'On', ar: 'على' }), render: (d) => <Text>{L(OBJ[d.object as ObjectName].label)}</Text> }, { key: 'label', label: L({ en: 'Label', ar: 'التسمية' }), render: (d) => <Text weight="600">{locale === 'ar' ? d.label.ar : d.label.en}</Text> },
        { key: 'key', label: L({ en: 'Key', ar: 'المفتاح' }), render: (d) => <Text style={{ writingDirection: 'ltr' }}>{d.key}</Text> }, { key: 'type', label: L({ en: 'Type', ar: 'النوع' }), render: (d) => <Text>{L(TYPE_LABEL[d.type])}</Text> },
        { key: 'flags', label: '', render: (d) => <HRow gap={1} wrap>{d.required ? <Badge tone="info" label={L({ en: 'Required', ar: 'مطلوب' })} /> : null}{d.sensitive ? <Badge tone="warning" label={L({ en: 'Protected', ar: 'محمي' })} /> : null}</HRow> },
        { key: 'act', label: '', render: (d) => <HRow gap={1}><Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${d.key}`} onPress={() => { setEdit(d); setOpts((d.options ?? []).join(', ')); setErr(null); }} /><Button size="sm" variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Delete', ar: 'حذف' })} ${d.key}`} onPress={() => void del(d)} /></HRow> },
      ]} />
      {edit ? (
        <Dialog title={edit.id ? L({ en: 'Edit custom field', ar: 'تعديل حقل مخصص' }) : L({ en: 'New custom field', ar: 'حقل مخصص جديد' })} onClose={() => setEdit(null)} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setEdit(null)} /><Button label={L({ en: 'Save field', ar: 'حفظ الحقل' })} onPress={save} testID="save-field" /></>}>
          {err ? <Banner tone="danger" body={err} /> : null}
          <Select label={L({ en: 'On', ar: 'على' })} value={edit.object ?? 'lead'} onChange={(v) => setEdit({ ...edit, object: v })} disabled={!!edit.id} options={(['lead', 'account', 'contact', 'opportunity', 'product'] as ObjectName[]).map((o) => ({ value: o, label: L(OBJ[o].label) }))} />
          <TextField label={L({ en: 'Label (English)', ar: 'التسمية (إنجليزي)' })} value={edit.label?.en ?? ''} onChangeText={(v) => setEdit({ ...edit, label: { en: v, ar: edit.label?.ar ?? '' } })} required />
          <TextField label={L({ en: 'Label (Arabic)', ar: 'التسمية (عربي)' })} value={edit.label?.ar ?? ''} onChangeText={(v) => setEdit({ ...edit, label: { en: edit.label?.en ?? '', ar: v } })} />
          <TextField label={L({ en: 'Key', ar: 'المفتاح' })} value={edit.key ?? ''} onChangeText={(v) => setEdit({ ...edit, key: v })} ltr readOnly={!!edit.id} hint={L({ en: 'Lowercase letters, digits, underscores. Cannot be changed later.', ar: 'أحرف صغيرة وأرقام وشرطة سفلية. لا يمكن تغييره لاحقًا.' })} />
          <Select label={L({ en: 'Type', ar: 'النوع' })} value={edit.type ?? 'text'} onChange={(v) => setEdit({ ...edit, type: v as CustomType })} options={CUSTOM_TYPES.map((t) => ({ value: t, label: L(TYPE_LABEL[t]) }))} />
          {edit.type === 'picklist' ? <TextField label={L({ en: 'Choices (comma separated)', ar: 'الخيارات (مفصولة بفواصل)' })} value={opts} onChangeText={setOpts} /> : null}
          <Checkbox label={L({ en: 'Required', ar: 'مطلوب' })} checked={!!edit.required} onChange={(v) => setEdit({ ...edit, required: v })} />
          <Checkbox label={L({ en: 'Protected (hidden unless a permission set grants it)', ar: 'محمي (مخفي ما لم تمنحه مجموعة صلاحيات)' })} checked={!!edit.sensitive} onChange={(v) => setEdit({ ...edit, sensitive: v })} />
        </Dialog>
      ) : null}
    </Page></Guard>
  );
}

export function Audit() {
  const { L, dateTime } = useI18n(); const lk = useLookups();
  const [object, setObject] = useState(''); const [actor, setActor] = useState('');
  const log = useLoad(() => api.audit({ object: object || undefined, actorId: actor || undefined }), [object, actor]);
  return (
    <Guard title={L({ en: 'Audit log', ar: 'سجل التدقيق' })}><Page title={L({ en: 'Audit log', ar: 'سجل التدقيق' })}>
      <Banner tone="info" body={L({ en: 'Every create, change, delete, stage move, conversion, import, export and permission change is recorded here and cannot be edited. Only administrators can read it.', ar: 'يُسجَّل هنا كل إنشاء وتغيير وحذف ونقل مرحلة وتحويل واستيراد وتصدير وتغيير صلاحيات ولا يمكن تعديله. يقرؤه المسؤولون فقط.' })} />
      <Card><HRow gap={3} wrap><View style={{ flexBasis: 220 }}><Select label={L({ en: 'About', ar: 'عن' })} value={object} onChange={setObject} placeholder={L({ en: 'Everything', ar: 'كل شيء' })} options={['lead', 'account', 'contact', 'opportunity', 'quote', 'product', 'activity', 'permission_set', 'user_profile', 'custom_field_def', 'company', 'employee', 'employee_private', 'leave_request', 'leave_ledger', 'expense_claim', 'pay_sheet', 'hr_document'].map((o) => ({ value: o, label: o }))} /></View>
        <View style={{ flexBasis: 220 }}><Select label={L({ en: 'Person', ar: 'الشخص' })} value={actor} onChange={setActor} placeholder={L({ en: 'Anyone', ar: 'أي شخص' })} options={lk.users.map((u) => ({ value: u.id, label: u.name }))} /></View></HRow></Card>
      <DataTable caption={L({ en: 'Audit log', ar: 'سجل التدقيق' })} rows={log.data ?? []} rowKey={(a) => a.id} loading={log.loading} columns={[
        { key: 'at', label: L({ en: 'When', ar: 'متى' }), render: (a) => <Text>{dateTime(a.at)}</Text> }, { key: 'who', label: L({ en: 'Who', ar: 'من' }), render: (a) => <Text>{a.actorId ? lk.user(a.actorId) || a.actorId : '–'}</Text> },
        { key: 'what', label: L({ en: 'What', ar: 'ماذا' }), render: (a) => <Badge tone={a.action === 'delete' || a.action === 'privacy' ? 'danger' : a.action === 'export' || a.action === 'permission_change' ? 'warning' : 'neutral'} label={a.action} /> }, { key: 'obj', label: L({ en: 'On', ar: 'على' }), render: (a) => <Text>{a.object}</Text> },
        { key: 'det', label: L({ en: 'Details', ar: 'التفاصيل' }), hideOnPhone: true, render: (a) => <Text variant="caption" tone="text-muted" numberOfLines={2}>{a.note ?? Object.keys(a.after ?? {}).slice(0, 4).map((k) => `${k}: ${JSON.stringify((a.before ?? {})[k] ?? null)} → ${JSON.stringify((a.after ?? {})[k])}`).join('; ')}</Text> },
      ]} />
    </Page></Guard>
  );
}

export function PrivacyCentre() {
  const { L, dateTime } = useI18n(); const [q, setQ] = useState('');
  const leads = useLoad(() => api.list('lead').catch(() => []), []); const contacts = useLoad(() => api.list('contact').catch(() => []), []); const reqs = useLoad(() => api.deletionRequests().catch(() => []), []);
  const needle = q.trim().toLowerCase();
  const found = needle.length < 2 ? [] : [...(leads.data ?? []).filter((l) => l.status !== 'converted').map((r) => ({ t: 'leads', r })), ...(contacts.data ?? []).map((r) => ({ t: 'contacts', r }))].filter(({ r }) => `${r.first_name} ${r.last_name} ${r.email}`.toLowerCase().includes(needle)).slice(0, 10);
  return (
    <Guard title={L({ en: 'Privacy centre', ar: 'مركز الخصوصية' })}><Page title={L({ en: 'Privacy centre', ar: 'مركز الخصوصية' })}>
      <Banner tone="info" body={L({ en: 'When someone asks for their data or its deletion (UAE PDPL), find them here, open their Privacy tab, then export their data or erase them. Erasure removes names, emails, phones and notes everywhere and keeps your deal and quote numbers.', ar: 'عندما يطلب شخص بياناته أو حذفها (قانون حماية البيانات الشخصية)، ابحث عنه هنا وافتح تبويب الخصوصية الخاص به، ثم صدّر بياناته أو امحه. يزيل المحو الأسماء والبريد والهواتف والملاحظات من كل مكان ويُبقي أرقام صفقاتك وعروض أسعارك.' })} />
      <Card style={{ gap: 8 }}><TextField label={L({ en: 'Find a person (name or email)', ar: 'ابحث عن شخص (الاسم أو البريد)' })} value={q} onChangeText={setQ} testID="privacy-search" />
        {found.map(({ t, r }) => <Link key={r.id} href={`/crm/${t}/${r.id}` as never}><View style={{ minHeight: 44, justifyContent: 'center' }}><Text tone="accent" weight="600">{String(r.first_name)} {String(r.last_name)} · {String(r.email || '')}</Text><Text variant="caption" tone="text-muted">{t === 'leads' ? L({ en: 'Lead', ar: 'عميل محتمل' }) : L({ en: 'Contact', ar: 'جهة اتصال' })}</Text></View></Link>)}
        {needle.length >= 2 && !found.length ? <Text tone="text-muted">{L({ en: 'No one found.', ar: 'لم يُعثر على أحد.' })}</Text> : null}</Card>
      <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Erasure requests', ar: 'طلبات المحو' })}</Text>{(reqs.data ?? []).length ? (reqs.data ?? []).map((r) => <Text key={r.id}>{dateTime(r.requested_at)} · {r.subject_type} · <Badge tone={r.status === 'done' ? 'success' : 'warning'} label={r.status} /></Text>) : <Text tone="text-muted">{L({ en: 'None yet.', ar: 'لا يوجد بعد.' })}</Text>}</Card>
    </Page></Guard>
  );
}

export function SettingsScreen() {
  const { L } = useI18n(); const errText = useErrorText(); const s = useLoad(() => api.settings(), []); const [err, setErr] = useState<string | null>(null);
  const set = async (patch: Partial<{ ai_enabled: boolean; email_logging: boolean; commerce_crm_link: boolean }>) => { if (!s.data) return; setErr(null); try { await api.saveSettings({ ...s.data, ...patch }); s.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Guard title={L({ en: 'Settings', ar: 'الإعدادات' })}><Page title={L({ en: 'Settings', ar: 'الإعدادات' })} narrow>
      {err ? <Banner tone="danger" body={err} /> : null}
      {s.data ? <Stack gap={3}>
        <Card style={{ gap: 6 }}><Checkbox label={L({ en: 'AI lead scoring and next-step suggestions', ar: 'تقييم العملاء المحتملين والاقتراحات بالذكاء الاصطناعي' })} checked={s.data.ai_enabled} onChange={(v) => void set({ ai_enabled: v })} />
          <Text variant="caption" tone="text-muted">{L({ en: 'Off by default. When on, only anonymous signals (no names, emails or phone numbers) are sent to the AI provider, and each score explains itself. This demo uses a built-in provider that sends nothing anywhere.', ar: 'متوقف افتراضيًا. عند التفعيل تُرسل إشارات مجهولة فقط (دون أسماء أو بريد أو هواتف) إلى مزوّد الذكاء الاصطناعي ويشرح كل تقييم نفسه. يستخدم هذا العرض مزودًا مدمجًا لا يرسل شيئًا إلى أي مكان.' })}</Text></Card>
        <Card style={{ gap: 6 }}><Checkbox label={L({ en: 'Log emails to records', ar: 'تسجيل الرسائل البريدية على السجلات' })} checked={s.data.email_logging} onChange={(v) => void set({ email_logging: v })} />
          <Text variant="caption" tone="text-muted">{L({ en: 'Copy your team\'s BCC address on an email and it is attached to the matching contact. The address and the inbound connection need your own email provider (not connected in this demo).', ar: 'ضع عنوان النسخة المخفية الخاص بفريقك في أي رسالة فتُرفق بجهة الاتصال المطابقة. العنوان والاتصال الوارد يحتاجان مزود بريد خاص بك (غير متصل في هذا العرض).' })}</Text>
          <Text variant="caption" style={{ writingDirection: 'ltr' }}>log+gulf-trading@mail.example.invalid</Text></Card>
        <Card style={{ gap: 6 }}><Checkbox label={L({ en: 'Link shop orders to CRM contacts', ar: 'ربط طلبات المتجر بجهات اتصال CRM' })} checked={s.data.commerce_crm_link} onChange={(v) => void set({ commerce_crm_link: v })} />
          <Text variant="caption" tone="text-muted">{L({ en: 'Off by default. When on, a shop person can link a customer to a CRM contact they can see, and the contact then shows that customer\'s orders. Nothing is linked automatically. Tell customers in your privacy notice.', ar: 'متوقف افتراضيًا. عند التفعيل يمكن لموظف المتجر ربط عميل بجهة اتصال في CRM يستطيع رؤيتها، فتعرض جهة الاتصال طلبات ذلك العميل. لا يُربط شيء تلقائيًا. أخبر عملاءك في إشعار الخصوصية.' })}</Text></Card>
      </Stack> : <Skeleton height={120} />}
    </Page></Guard>
  );
}

