import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import type { Role } from '@/core/permissions';
import type { StageDef } from '@/core/pipeline';
import { api, ApiError, hr, shop } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';

const Guard = ({ children, title }: { children: ReactNode; title: string }) => { const { session } = useSession(); return session?.isAdmin ? <>{children}</> : <Page title={title}><DeniedState /></Page>; };

// ---------------------------------------------------------------- guided first run
interface Step { key: string; title: Pair; why: Pair; href: string; done: boolean | null }
export function SetupGuide() {
  const { L } = useI18n(); const { session } = useSession(); const errText = useErrorText(); const [edit, setEdit] = useState(false);
  const probe = async <T,>(f: () => Promise<T>): Promise<T | null> => { try { return await f(); } catch { return null; } };
  const state = useLoad(async () => {
    const [users, leads, accounts, emps, hrs, holidays, products, ss, zones] = await Promise.all([probe(() => api.adminUsers()), probe(() => api.list('lead')), probe(() => api.list('account')), probe(() => hr.employees()), probe(() => hr.hrSettings()), probe(() => hr.holidays()),
      probe(() => shop.products()), probe(() => shop.settings()), probe(() => shop.zones())]);
    return { users, leads, accounts, emps, hrs, holidays, products, ss, zones };
  }, []);
  const s = state.data; const co = session?.company;
  const steps: Step[] = s ? [
    { key: 'company', title: { en: 'Company profile', ar: 'ملف الشركة' }, why: { en: 'Your name and tax registration number appear on quotes and invoices.', ar: 'يظهر اسمك ورقمك الضريبي على عروض الأسعار والفواتير.' }, href: '', done: !!co?.trn },
    { key: 'people', title: { en: 'Add your people', ar: 'أضف فريقك' }, why: { en: 'Each person signs in with their own work email and gets a role.', ar: 'يسجل كل شخص الدخول ببريده الوظيفي ويحصل على دور.' }, href: '/admin/users', done: s.users ? s.users.filter((u) => u.active).length >= 2 : null },
    { key: 'rights', title: { en: 'Give people the right permissions', ar: 'امنح الأشخاص الصلاحيات المناسبة' }, why: { en: 'Choose what each permission set allows, including who sees prices, salaries and costs.', ar: 'اختر ما تسمح به كل مجموعة صلاحيات، بما فيه من يرى الأسعار والرواتب والتكاليف.' }, href: '/admin/permissions', done: s.users ? s.users.some((u) => !u.is_admin && u.set_ids.length > 0) : null },
    { key: 'crm', title: { en: 'Bring in your leads and accounts', ar: 'أدخل عملاءك المحتملين وحساباتك' }, why: { en: 'Add a few, or import a CSV file.', ar: 'أضف بعضها أو استورد ملف CSV.' }, href: '/crm/import', done: s.leads || s.accounts ? (s.leads?.length ?? 0) + (s.accounts?.length ?? 0) > 0 : null },
    { key: 'hr', title: { en: 'Add your staff records', ar: 'أضف سجلات الموظفين' }, why: { en: 'Departments, positions and employees, with managers for approvals.', ar: 'الأقسام والمناصب والموظفون مع المديرين للموافقات.' }, href: '/hr/setup', done: s.emps ? s.emps.length >= 2 : null },
    { key: 'calendar', title: { en: 'Set the public holidays and weekend', ar: 'حدّد العطل الرسمية وعطلة نهاية الأسبوع' }, why: { en: 'Leave is counted in working days; Islamic holidays move each year, so you set them.', ar: 'تُحسب الإجازة بأيام العمل؛ والأعياد الإسلامية تتغير كل سنة فتحددها أنت.' }, href: '/hr/setup', done: s.holidays ? s.holidays.length > 0 : null },
    { key: 'bank', title: { en: 'Enter your bank file details (WPS)', ar: 'أدخل بيانات ملف البنك (WPS)' }, why: { en: 'The establishment ID and your bank routing code go into the salary file.', ar: 'يدخل رقم المنشأة ورمز توجيه بنكك في ملف الرواتب.' }, href: '/hr/setup', done: s.hrs ? !!s.hrs.establishment_id && !!s.hrs.bank_routing : null },
    { key: 'shop', title: { en: 'List a product and open the shop', ar: 'اعرض منتجًا وافتح المتجر' }, why: { en: 'Add a product with stock, check the delivery zones, then open the shop.', ar: 'أضف منتجًا بمخزون وراجع مناطق التوصيل ثم افتح المتجر.' }, href: '/shop/products', done: s.products && s.ss ? s.products.some((p) => p.status === 'active') && s.ss.enabled && (s.zones?.length ?? 0) > 0 : null },
  ] : [];
  const known = steps.filter((x) => x.done !== null); const done = known.filter((x) => x.done).length;
  return (
    <Guard title={L({ en: 'Setup guide', ar: 'دليل الإعداد' })}><Page title={L({ en: 'Setup guide', ar: 'دليل الإعداد' })} narrow>
      <Banner tone="info" body={L({ en: 'The steps to get a company ready, in order. Each one ticks itself off when the data is there. You can do them in any order and come back.', ar: 'خطوات تجهيز الشركة بالترتيب. تتحقق كل خطوة تلقائيًا عند وجود البيانات. يمكنك تنفيذها بأي ترتيب والعودة إليها.' })} />
      {s ? <Text variant="h3" level={2}>{`${done} ${L({ en: 'of', ar: 'من' })} ${known.length} ${L({ en: 'steps done', ar: 'خطوات منجزة' })}`}</Text> : null}
      {steps.map((x) => (
        <Card key={x.key} style={{ gap: 6 }}>
          <HRow justify="space-between" wrap gap={2}><Text variant="h3" level={3}>{L(x.title)}</Text>{x.done === null ? <Badge label={L({ en: 'No access', ar: 'لا صلاحية' })} /> : x.done ? <Badge tone="success" label={L({ en: 'Done', ar: 'تم' })} /> : <Badge tone="warning" label={L({ en: 'To do', ar: 'للتنفيذ' })} />}</HRow>
          <Text tone="text-muted">{L(x.why)}</Text>
          {x.key === 'company' ? <Button size="sm" variant="secondary" label={L({ en: 'Edit company profile', ar: 'تعديل ملف الشركة' })} onPress={() => setEdit(true)} testID="edit-company" /> : <Link href={x.href as never}><View style={{ minHeight: 44, justifyContent: 'center' }}><Text tone="accent" weight="600">{L({ en: 'Open', ar: 'فتح' })} →</Text></View></Link>}
        </Card>
      ))}
      {edit && co ? <CompanyDialog onClose={() => setEdit(false)} onSaved={() => { setEdit(false); state.reload(); }} /> : null}
      <span hidden>{errText(null)}</span>
    </Page></Guard>
  );
}
function CompanyDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const { session } = useSession(); const errText = useErrorText(); const co = session!.company; const [name, setName] = useState(co.name); const [trn, setTrn] = useState(co.trn ?? ''); const [lang, setLang] = useState<string>(co.default_lang); const [err, setErr] = useState<string | null>(null);
  const bad = trn !== '' && !/^\d{15}$/.test(trn);
  const save = async () => { setErr(null); try { await api.saveCompany({ name, trn, default_lang: lang as 'en' | 'ar' }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return <Dialog title={L({ en: 'Company profile', ar: 'ملف الشركة' })} size="sm" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={save} disabled={bad || !name.trim()} testID="save-company" /></>}>
    {err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Company name', ar: 'اسم الشركة' })} value={name} onChangeText={setName} required />
    <TextField label={L({ en: 'Tax registration number (15 digits)', ar: 'الرقم الضريبي (15 رقمًا)' })} value={trn} onChangeText={setTrn} ltr error={bad ? L({ en: 'Enter 15 digits or leave it empty', ar: 'أدخل 15 رقمًا أو اتركه فارغًا' }) : undefined} />
    <Select label={L({ en: 'Default language', ar: 'اللغة الافتراضية' })} value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]} /></Dialog>;
}

// ---------------------------------------------------------------- roles editor (used on the Users page)
export function RoleEditor({ roles, onChanged }: { roles: Role[]; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [edit, setEdit] = useState<Role | 'new' | null>(null); const [name, setName] = useState(''); const [parent, setParent] = useState(''); const [err, setErr] = useState<string | null>(null);
  const open = (r: Role | 'new') => { setEdit(r); setName(r === 'new' ? '' : r.name); setParent(r === 'new' ? '' : r.parentId ?? ''); setErr(null); };
  const save = async () => { setErr(null); try { await api.saveRole(edit === 'new' || !edit ? null : edit.id, name, parent || null); setEdit(null); onChanged(); } catch (e) { setErr(errText(e)); } };
  const del = async () => { if (!edit || edit === 'new') return; setErr(null); try { await api.deleteRole(edit.id); setEdit(null); onChanged(); } catch (e) { setErr(errText(e)); } };
  const depth = (id: string | null): number => { let d = 0; let r = roles.find((x) => x.id === id); while (r?.parentId && d < 20) { d++; r = roles.find((x) => x.id === r!.parentId); } return d; };
  return (
    <Card style={{ gap: 4 }}>
      <HRow justify="space-between" wrap><Text variant="h3" level={2}>{L({ en: 'Role hierarchy', ar: 'التسلسل الهرمي للأدوار' })}</Text><Button size="sm" variant="secondary" label={L({ en: 'Add a role', ar: 'إضافة دور' })} onPress={() => open('new')} testID="add-role" /></HRow>
      {roles.map((r) => <HRow key={r.id} gap={2} style={{ paddingStart: depth(r.id) * 20 }}><Text>{depth(r.id) ? '↳ ' : ''}{r.name}</Text><Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit role', ar: 'تعديل الدور' })} ${r.name}`} onPress={() => open(r)} /></HRow>)}
      <Text variant="caption" tone="text-muted">{L({ en: 'People see their own records and those of everyone below their role.', ar: 'يرى الأشخاص سجلاتهم وسجلات كل من هم تحت دورهم.' })}</Text>
      {edit ? <Dialog title={edit === 'new' ? L({ en: 'New role', ar: 'دور جديد' }) : edit.name} size="sm" onClose={() => setEdit(null)} footer={<>{edit !== 'new' ? <Button variant="danger" label={L({ en: 'Delete', ar: 'حذف' })} onPress={del} /> : null}<Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setEdit(null)} /><Button label={L({ en: 'Save role', ar: 'حفظ الدور' })} onPress={save} disabled={!name.trim()} testID="save-role" /></>}>
        {err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Role name', ar: 'اسم الدور' })} value={name} onChangeText={setName} required />
        <Select label={L({ en: 'Reports to (the role above)', ar: 'يتبع (الدور الأعلى)' })} value={parent} onChange={setParent} placeholder={L({ en: '(top of the company)', ar: '(أعلى الشركة)' })} options={roles.filter((r) => edit === 'new' || r.id !== edit.id).map((r) => ({ value: r.id, label: r.name }))} /></Dialog> : null}
    </Card>
  );
}

// ---------------------------------------------------------------- pipeline stages
const CATS: { value: StageDef['category']; label: Pair }[] = [{ value: 'pipeline', label: { en: 'Pipeline', ar: 'مسار' } }, { value: 'best_case', label: { en: 'Best case', ar: 'أفضل حالة' } }, { value: 'commit', label: { en: 'Commit', ar: 'ملتزم به' } }, { value: 'closed', label: { en: 'Closed (won)', ar: 'مغلقة (ناجحة)' } }, { value: 'omitted', label: { en: 'Left out (lost)', ar: 'مستبعدة (خاسرة)' } }];
export function PipelineStages() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const stages = useLoad(() => api.stages(), []); const [edit, setEdit] = useState<StageDef | 'new' | null>(null); const [err, setErr] = useState<string | null>(null);
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); stages.reload(); } catch (e) { setErr(errText(e)); } };
  const list = stages.data ?? [];
  return (
    <Guard title={L({ en: 'Pipeline stages', ar: 'مراحل المسار' })}><Page title={L({ en: 'Pipeline stages', ar: 'مراحل المسار' })} actions={<Button label={L({ en: 'Add a stage', ar: 'إضافة مرحلة' })} onPress={() => setEdit('new')} testID="add-stage" />}>
      <Banner tone="info" body={L({ en: 'The steps a deal moves through. Each has a win probability and a forecast category. There must always be an open stage, a won stage and a lost stage. A stage that deals are in cannot be deleted.', ar: 'الخطوات التي تمر بها الصفقة. لكل مرحلة احتمال فوز وفئة توقعات. يجب دائمًا وجود مرحلة مفتوحة ومرحلة ناجحة ومرحلة خاسرة. لا يمكن حذف مرحلة فيها صفقات.' })} />
      {err ? <Banner tone="danger" body={err} /> : null}
      <DataTable caption={L({ en: 'Pipeline stages', ar: 'مراحل المسار' })} rows={list} rowKey={(s) => s.id} loading={stages.loading} columns={[
        { key: 'n', label: L({ en: 'Stage', ar: 'المرحلة' }), primary: true, render: (s) => <Text weight="600">{locale === 'ar' ? s.name.ar : s.name.en}</Text> }, { key: 'p', label: L({ en: 'Win chance', ar: 'احتمال الفوز' }), align: 'end', render: (s) => <Text style={{ writingDirection: 'ltr' }}>{s.probability}%</Text> },
        { key: 'c', label: L({ en: 'Forecast', ar: 'التوقعات' }), hideOnPhone: true, render: (s) => <Text>{L(CATS.find((c) => c.value === s.category)!.label)}</Text> }, { key: 't', label: '', render: (s) => (s.is_closed ? <Badge tone={s.is_won ? 'success' : 'danger'} label={s.is_won ? L({ en: 'Won', ar: 'ناجحة' }) : L({ en: 'Lost', ar: 'خاسرة' })} /> : <Badge label={L({ en: 'Open', ar: 'مفتوحة' })} />) },
        { key: 'a', label: '', render: (s) => <HRow gap={1}><Button size="sm" variant="ghost" label="↑" accessibilityLabel={`${L({ en: 'Move up', ar: 'نقل لأعلى' })} ${s.name.en}`} onPress={() => void act(() => api.reorderStage(s.id, -1))} /><Button size="sm" variant="ghost" label="↓" accessibilityLabel={`${L({ en: 'Move down', ar: 'نقل لأسفل' })} ${s.name.en}`} onPress={() => void act(() => api.reorderStage(s.id, 1))} /><Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit stage', ar: 'تعديل المرحلة' })} ${s.name.en}`} onPress={() => setEdit(s)} /></HRow> }]} />
      {edit ? <StageDialog stage={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); stages.reload(); }} /> : null}
    </Page></Guard>
  );
}
function StageDialog({ stage, onClose, onSaved }: { stage: StageDef | null; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [en, setEn] = useState(stage?.name.en ?? ''); const [ar, setAr] = useState(stage?.name.ar ?? ''); const [prob, setProb] = useState(String(stage?.probability ?? 10)); const [cat, setCat] = useState<string>(stage?.category ?? 'pipeline'); const [closed, setClosed] = useState(stage?.is_closed ?? false); const [won, setWon] = useState(stage?.is_won ?? false); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await api.saveStage(stage?.id ?? null, { name: { en, ar }, probability: Number(prob), category: cat as StageDef['category'], is_closed: closed, is_won: closed && won }); onSaved(); } catch (e) { setErr(errText(e)); } };
  const del = async () => { if (!stage) return; setErr(null); try { await api.deleteStage(stage.id); onSaved(); } catch (e) { setErr(errText(e)); } };
  return <Dialog title={stage ? stage.name.en : L({ en: 'New stage', ar: 'مرحلة جديدة' })} size="sm" onClose={onClose} footer={<>{stage ? <Button variant="danger" label={L({ en: 'Delete', ar: 'حذف' })} onPress={del} /> : null}<Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save stage', ar: 'حفظ المرحلة' })} onPress={save} disabled={!en.trim() || !ar.trim()} testID="save-stage" /></>}>
    {err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={en} onChangeText={setEn} required /><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={ar} onChangeText={setAr} required />
    <TextField label={L({ en: 'Win chance (0 to 100)', ar: 'احتمال الفوز (0 إلى 100)' })} value={prob} onChangeText={setProb} ltr inputMode="numeric" /><Select label={L({ en: 'Forecast category', ar: 'فئة التوقعات' })} value={cat} onChange={setCat} options={CATS.map((c) => ({ value: c.value, label: L(c.label) }))} />
    <Checkbox label={L({ en: 'Closed stage (the deal is over)', ar: 'مرحلة مغلقة (انتهت الصفقة)' })} checked={closed} onChange={setClosed} />{closed ? <Checkbox label={L({ en: 'Won (otherwise lost)', ar: 'ناجحة (وإلا فخاسرة)' })} checked={won} onChange={setWon} /> : null}</Dialog>;
}
void ApiError;
