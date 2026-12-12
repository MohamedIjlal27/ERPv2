import { Attachments } from '../Attachments';
import { ContactOrders } from '../shop/ContactOrders';
import { Fragment, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { addDays, dubaiDate } from '@kit/dates';
import type { ConvertOptions } from '@/core/leads';
import type { Reason, Suggestion } from '@/core/scoring';
import { api, ApiError, type AttachParent, type ObjectName, type Row } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, DeniedState, Dialog, Path, Row as HRow, Select, Skeleton, Stack, Tabs, Text, TextField, useTheme } from '@/ui';
import { download, display, Page, RecordForm, useErrorText, useLayoutFields, useLoad, useLookups } from '../common';
import { useSession } from '../session';
import { OBJ, SOURCES, STATUSES, label as optLabel } from './config';
import { bandTone, statusTone } from './RecordList';
import { Timeline } from './Timeline';
import { RecordTags } from './Tags';

const key = () => `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function RecordDetail({ object, id }: { object: ObjectName; id: string }) {
  const { L, money, locale } = useI18n(); const { c } = useTheme(); const router = useRouter(); const { session } = useSession(); const errText = useErrorText(); const lk = useLookups();
  const cfg = OBJ[object]; const layoutFields = useLayoutFields(object);
  const rec = useLoad(() => api.get(object, id), [object, id]);
  const defs = useLoad(() => api.customFields(object), [object]);
  const [tab, setTab] = useState<'details' | 'activity' | 'related' | 'privacy'>('details');
  const [editing, setEditing] = useState(false); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [convert, setConvert] = useState(false); const [del, setDel] = useState(false); const [lost, setLost] = useState<string | null>(null); const [lostReason, setLostReason] = useState('');
  const row = rec.data;
  // a record that was merged into another sends the person to the one that kept the data
  useEffect(() => { if (rec.error === 'NOT_FOUND' && (object === 'contact' || object === 'account')) void api.mergeRedirect(object, id).then((to) => { if (to) router.replace(`${OBJ[object].route}/${to}` as never); }).catch(() => undefined); }, [rec.error, object, id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (rec.error === 'NOT_FOUND') return <Page title={L(cfg.label)}><Banner tone="warning" title={L({ en: 'Record not found', ar: 'السجل غير موجود' })} body={L({ en: 'It may have been deleted, or you may not be allowed to see it.', ar: 'ربما حُذف، أو ربما لا يُسمح لك برؤيته.' })} action={<Button size="sm" variant="secondary" label={L({ en: 'Back to the list', ar: 'العودة إلى القائمة' })} onPress={() => router.replace(cfg.route as never)} />} /></Page>;
  if (rec.error === 'FORBIDDEN') return <Page title={L(cfg.label)}><DeniedState /></Page>;
  if (!row) return <Page title={L(cfg.label)}><Stack><Skeleton height={32} width="40%" /><Skeleton height={120} /></Stack></Page>;

  const can = session?.can[object] ?? {};
  const converted = object === 'lead' && row.status === 'converted';
  const stage = object === 'opportunity' ? lk.stage(row.stage_id) : undefined;
  const save = async (changes: Record<string, unknown>, custom: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    try { await api.update(object, id, { ...changes, ...(Object.keys(custom).length ? { custom } : {}) }, row.version); setEditing(false); rec.reload(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const move = async (stageId: string, reason?: string) => {
    setErr(null);
    try { await api.moveStage(id, stageId, row.version, reason); setLost(null); setLostReason(''); rec.reload(); } catch (e) { setErr(errText(e)); if (e instanceof ApiError && e.code === 'STALE_VERSION') rec.reload(); }
  };
  const onStage = (sid: string) => { const s = lk.stage(sid); if (s?.is_closed && !s.is_won) { setLost(sid); return; } void move(sid); };
  const remove = async () => { try { await api.remove(object, id); router.replace(cfg.route as never); } catch (e) { setDel(false); setErr(errText(e)); } };

  const title = cfg.title(row) || '–';
  const facts: { l: Pair; v: React.ReactNode }[] = ({
    lead: [{ l: { en: 'Company', ar: 'الشركة' }, v: <Text>{String(row.company_name ?? '–')}</Text> }, { l: { en: 'Email', ar: 'البريد' }, v: <Text style={{ writingDirection: 'ltr' }}>{String(row.email || '–')}</Text> }, { l: { en: 'Owner', ar: 'المالك' }, v: <Text>{lk.user(row.owner_id)}</Text> }, { l: { en: 'Score', ar: 'الدرجة' }, v: typeof row.score === 'number' ? <Badge label={String(row.score)} tone={bandTone(row.score)} /> : <Text tone="text-muted">–</Text> }],
    account: [{ l: { en: 'Parent account', ar: 'الحساب الأعلى' }, v: row.parent_id ? <Link href={`/crm/accounts/${row.parent_id}` as never}><Text tone="accent">{lk.account(row.parent_id as string)}</Text></Link> : <Text>–</Text> }, { l: { en: 'Industry', ar: 'القطاع' }, v: <Text>{String(row.industry || '–')}</Text> }, { l: { en: 'City', ar: 'المدينة' }, v: <Text>{String(row.billing_city || '–')}</Text> }, { l: { en: 'Owner', ar: 'المالك' }, v: <Text>{lk.user(row.owner_id)}</Text> }],
    contact: [{ l: { en: 'Account', ar: 'الحساب' }, v: row.account_id ? <Link href={`/crm/accounts/${row.account_id}` as never}><Text tone="accent">{lk.account(row.account_id)}</Text></Link> : <Text>–</Text> }, { l: { en: 'Title', ar: 'المسمى' }, v: <Text>{String(row.title || '–')}</Text> }, { l: { en: 'Owner', ar: 'المالك' }, v: <Text>{lk.user(row.owner_id)}</Text> }],
    opportunity: [{ l: { en: 'Account', ar: 'الحساب' }, v: <Link href={`/crm/accounts/${row.account_id}` as never}><Text tone="accent">{lk.account(row.account_id)}</Text></Link> }, { l: { en: 'Amount', ar: 'المبلغ' }, v: <Amount fils={'amount' in row ? (row.amount as number) : null} weight="600" /> }, { l: { en: 'Close date', ar: 'تاريخ الإغلاق' }, v: <Text style={{ writingDirection: 'ltr' }}>{String(row.close_date)}</Text> }, { l: { en: 'Probability', ar: 'الاحتمال' }, v: <Text>{String(row.probability)}%</Text> }, { l: { en: 'Owner', ar: 'المالك' }, v: <Text>{lk.user(row.owner_id)}</Text> }],
    product: [{ l: { en: 'Price', ar: 'السعر' }, v: <Amount fils={row.unit_price as number} weight="600" /> }, { l: { en: 'Family', ar: 'الفئة' }, v: <Text>{String(row.family || '–')}</Text> }],
    activity: [{ l: { en: 'Due', ar: 'الاستحقاق' }, v: <Text>{String(row.due_date ?? '–')}</Text> }], quote: [],
  } as Record<ObjectName, { l: Pair; v: React.ReactNode }[]>)[object];

  const tabs = [{ value: 'details' as const, label: L({ en: 'Details', ar: 'التفاصيل' }) }, { value: 'activity' as const, label: L({ en: 'Activity', ar: 'النشاط' }) }, ...(object === 'account' || object === 'contact' || object === 'opportunity' || object === 'lead' ? [{ value: 'related' as const, label: L({ en: 'Related', ar: 'المرتبطة' }) }] : []), ...(object === 'lead' || object === 'contact' ? [{ value: 'privacy' as const, label: L({ en: 'Privacy', ar: 'الخصوصية' }) }] : [])];
  return (
    <Page title={title} actions={<>
      {object === 'lead' && !converted && can.edit ? <Button label={L({ en: 'Convert lead', ar: 'تحويل العميل المحتمل' })} onPress={() => setConvert(true)} testID="convert" /> : null}
      {object === 'opportunity' && session?.can.quote?.create ? <Button variant="secondary" label={L({ en: 'New quote', ar: 'عرض سعر جديد' })} onPress={() => router.push(`/crm/quotes/new?opportunity=${id}` as never)} /> : null}
      {can.edit && !converted ? <Button variant="secondary" label={editing ? L({ en: 'Stop editing', ar: 'إيقاف التعديل' }) : L({ en: 'Edit', ar: 'تعديل' })} onPress={() => setEditing((x) => !x)} testID="edit" /> : null}
      {can.delete ? <Button variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} onPress={() => setDel(true)} /> : null}
    </>}>
      <HRow gap={2} wrap>
        <Link href={cfg.route as never}><Text variant="caption" tone="accent">{L(cfg.plural)}</Text></Link>
        {object === 'lead' ? <Badge label={optLabel(STATUSES, row.status, L)} tone={statusTone(String(row.status))} /> : null}
        {stage ? <Badge label={locale === 'ar' ? stage.name.ar : stage.name.en} tone={stage.is_won ? 'success' : stage.is_closed ? 'danger' : 'accent'} /> : null}
        {object === 'contact' && row.anonymised_at ? <Badge label={L({ en: 'Erased on request', ar: 'تم المحو بناءً على الطلب' })} tone="neutral" /> : null}
      </HRow>
      {['lead', 'account', 'contact', 'opportunity'].includes(object) ? <RecordTags object={object} id={id} canEdit={!!can.edit && !converted} /> : null}
      {err ? <Banner tone="danger" body={err} action={err.includes('Reload') || err.includes('أعد تحميله') ? <Button size="sm" variant="secondary" label={L({ en: 'Reload', ar: 'إعادة التحميل' })} onPress={() => { setErr(null); rec.reload(); }} /> : undefined} /> : null}
      {object === 'lead' ? <Path label={L({ en: 'Lead status', ar: 'حالة العميل المحتمل' })} current={String(row.status)} steps={STATUSES.filter((s) => s.value !== 'unqualified').map((s) => ({ id: s.value, label: L(s.label) }))} /> : null}
      {object === 'opportunity' && can.edit ? <Path label={L({ en: 'Stage', ar: 'المرحلة' })} current={String(row.stage_id)} onSelect={onStage} steps={lk.stages.map((s) => ({ id: s.id, label: locale === 'ar' ? s.name.ar : s.name.en, tone: s.is_closed ? (s.is_won ? 'success' : 'danger') : undefined }))} /> : null}
      {facts.length ? <Card><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>{facts.map((f) => <View key={f.l.en} style={{ minWidth: 140, gap: 2 }}><Text variant="caption" tone="text-muted">{L(f.l)}</Text>{f.v}</View>)}</View></Card> : null}
      {converted ? <Banner tone="success" title={L({ en: 'This lead was converted', ar: 'تم تحويل هذا العميل المحتمل' })} body={L({ en: 'Its history now lives on the contact.', ar: 'أصبح سجله الآن على جهة الاتصال.' })} action={<HRow gap={2} wrap>{row.converted_account_id ? <Link href={`/crm/accounts/${row.converted_account_id}` as never}><Text tone="accent">{L({ en: 'Open account', ar: 'فتح الحساب' })}</Text></Link> : null}{row.converted_contact_id ? <Link href={`/crm/contacts/${row.converted_contact_id}` as never}><Text tone="accent">{L({ en: 'Open contact', ar: 'فتح جهة الاتصال' })}</Text></Link> : null}{row.converted_opportunity_id ? <Link href={`/crm/opportunities/${row.converted_opportunity_id}` as never}><Text tone="accent">{L({ en: 'Open opportunity', ar: 'فتح الفرصة' })}</Text></Link> : null}</HRow>} /> : null}
      {(object === 'lead' || object === 'opportunity') && !converted ? <AiPanel type={object} id={id} row={row} onChanged={rec.reload} /> : null}
      <Tabs label={L({ en: 'Record sections', ar: 'أقسام السجل' })} options={tabs} value={tab} onChange={setTab} />
      {tab === 'details' ? (
        editing ? <Card><RecordForm fields={layoutFields} customDefs={defs.data ?? []} initial={row} lookups={lk} onSubmit={save} onCancel={() => setEditing(false)} submitLabel={L({ en: 'Save changes', ar: 'حفظ التغييرات' })} serverError={null} busy={busy} /></Card>
        : <Card><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
          {layoutFields.map((f) => <Fragment key={f.key}>{f.heading ? <View style={{ flexBasis: '100%' }}><Text variant="h3" level={3}>{L(f.heading)}</Text></View> : null}<View style={{ flexBasis: 260, flexGrow: 1, gap: 2 }}><Text variant="caption" tone="text-muted">{L(f.label)}</Text><Text style={f.type === 'email' || f.type === 'phone' ? { writingDirection: 'ltr' } : undefined} tone={f.key in row ? 'text' : 'text-muted'}>{display(f, row, L, money, lk)}</Text></View></Fragment>)}
          {(defs.data ?? []).map((d) => <View key={d.id} style={{ flexBasis: 260, flexGrow: 1, gap: 2 }}><Text variant="caption" tone="text-muted">{locale === 'ar' ? d.label.ar : d.label.en}</Text><Text>{row.custom[d.key] === undefined || row.custom[d.key] === null || row.custom[d.key] === '' ? '–' : d.type === 'currency' ? money(row.custom[d.key] as number) : String(row.custom[d.key])}</Text></View>)}
        </View></Card>
      ) : null}
      {tab === 'details' && !editing && ['lead', 'account', 'contact', 'opportunity', 'quote'].includes(object) ? <Attachments parent={object as AttachParent} id={id} canAdd={can.edit} /> : null}
      {tab === 'activity' && object !== 'product' && object !== 'activity' ? <Timeline type={object} id={id} /> : null}
      {tab === 'related' ? <Related object={object} row={row} /> : null}
      {tab === 'related' && object === 'contact' ? <ContactOrders contactId={row.id} /> : null}
      {tab === 'privacy' && (object === 'lead' || object === 'contact') ? <Privacy type={object} id={id} onErased={() => router.replace(cfg.route as never)} /> : null}
      {convert ? <ConvertDialog lead={row} onClose={() => setConvert(false)} onDone={(r) => { setConvert(false); router.replace(`/crm/${r.opportunity_id ? 'opportunities' : 'contacts'}/${r.opportunity_id ?? r.contact_id}` as never); }} /> : null}
      {del ? <Dialog title={L({ en: 'Delete this record?', ar: 'حذف هذا السجل؟' })} onClose={() => setDel(false)} size="sm" footer={<><Button variant="ghost" label={L({ en: 'Keep it', ar: 'إبقاؤه' })} onPress={() => setDel(false)} /><Button variant="danger" label={L({ en: 'Delete', ar: 'حذف' })} onPress={remove} testID="confirm-delete" /></>}><Text>{L({ en: 'This cannot be undone. Related notes and activities are deleted with it.', ar: 'لا يمكن التراجع عن هذا. تُحذف الملاحظات والأنشطة المرتبطة معه.' })}</Text></Dialog> : null}
      {lost ? <Dialog title={L({ en: 'Why was this deal lost?', ar: 'لماذا خسرت هذه الصفقة؟' })} onClose={() => setLost(null)} size="sm" footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setLost(null)} /><Button label={L({ en: 'Mark as lost', ar: 'تحديد كخاسرة' })} onPress={() => void move(lost, lostReason)} disabled={!lostReason.trim()} /></>}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={lostReason} onChangeText={setLostReason} required /></Dialog> : null}
    </Page>
  );
}

function ConvertDialog({ lead, onClose, onDone }: { lead: Row; onClose: () => void; onDone: (r: { account_id: string; contact_id: string; opportunity_id: string | null }) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const { session } = useSession();
  const [makeOpp, setMakeOpp] = useState(true); const [name, setName] = useState(`${String(lead.company_name || lead.last_name)}: ${L({ en: 'first order', ar: 'الطلب الأول' })}`);
  const [account, setAccount] = useState(''); const [contact, setContact] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const dup = useLoad(async () => ({ acc: await api.duplicates('account', { name: lead.company_name }), con: await api.duplicates('contact', lead) }), []);
  const lk = useLookups();
  const go = async () => {
    setBusy(true); setErr(null);
    const opts: ConvertOptions = { createOpportunity: makeOpp, opportunityName: name, ownerId: session?.user.id ?? null, accountId: account || null, contactId: contact || null };
    try { onDone(await api.convertLead(lead.id, opts)); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const accOpts = [{ value: '', label: L({ en: 'Create a new account', ar: 'إنشاء حساب جديد' }) }, ...(dup.data?.acc ?? []).map((d) => ({ value: d.id, label: `${L({ en: 'Use', ar: 'استخدم' })} ${lk.account(d.id)} (${d.score}%)` }))];
  const conOpts = [{ value: '', label: L({ en: 'Create a new contact', ar: 'إنشاء جهة اتصال جديدة' }) }, ...(dup.data?.con ?? []).filter((d) => lk.contacts.some((x) => x.id === d.id)).map((d) => ({ value: d.id, label: `${L({ en: 'Use', ar: 'استخدم' })} ${lk.contact(d.id)} (${d.score}%)` }))];
  return (
    <Dialog title={L({ en: 'Convert lead', ar: 'تحويل العميل المحتمل' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Convert', ar: 'تحويل' })} onPress={go} loading={busy} testID="convert-go" /></>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <Text tone="text-muted">{L({ en: 'This creates the account and contact (or links existing ones) and moves the lead\'s history to the contact. It can only be done once.', ar: 'ينشئ هذا الحساب وجهة الاتصال (أو يربط الموجودين) وينقل سجل العميل المحتمل إلى جهة الاتصال. يمكن تنفيذه مرة واحدة فقط.' })}</Text>
      <Select label={L({ en: 'Account', ar: 'الحساب' })} value={account} onChange={setAccount} options={accOpts} />
      <Select label={L({ en: 'Contact', ar: 'جهة الاتصال' })} value={contact} onChange={setContact} options={conOpts} />
      <Checkbox label={L({ en: 'Create an opportunity', ar: 'إنشاء فرصة' })} checked={makeOpp} onChange={setMakeOpp} />
      {makeOpp ? <TextField label={L({ en: 'Opportunity name', ar: 'اسم الفرصة' })} value={name} onChangeText={setName} required /> : null}
    </Dialog>
  );
}

function AiPanel({ type, id, row, onChanged }: { type: 'lead' | 'opportunity'; id: string; row: Row; onChanged: () => void }) {
  const { L } = useI18n(); const { c } = useTheme(); const { session } = useSession(); const errText = useErrorText(); const router = useRouter();
  const [score, setScore] = useState<{ score: number; reasons: Reason[]; confidence: number } | null>(null); const [sug, setSug] = useState<Suggestion[] | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState<string[]>([]);
  const run = async () => {
    setBusy(true); setErr(null);
    try { if (type === 'lead') { setScore(await api.scoreLead(id)); onChanged(); } setSug(await api.suggestions(type, id)); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const accept = async (s: Suggestion) => { try { await api.logActivity({ kind: s.kind === 'call' ? 'call' : 'task', subject: s.title.en, related_type: type, related_id: id, due_date: addDays(dubaiDate(), s.due_in_days), idempotency_key: key() }); setDone((d) => [...d, s.id]); } catch (e) { setErr(errText(e)); } };
  return (
    <Card tone="muted"><Stack gap={2}>
      <HRow justify="space-between" wrap><HRow gap={2}><Sparkles size={18} color={c.accent} /><Text variant="h3" level={2}>{L({ en: 'Suggestions', ar: 'الاقتراحات' })}</Text><Badge label={L({ en: 'Demo AI provider', ar: 'مزوّد ذكاء اصطناعي تجريبي' })} tone="neutral" /></HRow>
        <Button size="sm" variant="secondary" label={type === 'lead' ? L({ en: 'Score and suggest', ar: 'احسب الدرجة واقترح' }) : L({ en: 'Suggest next steps', ar: 'اقترح الخطوات التالية' })} onPress={run} loading={busy} testID="ai-run" /></HRow>
      {err ? <Banner tone={err.includes('off') || err.includes('متوقفة') ? 'info' : 'danger'} body={err} action={session?.isAdmin && (err.includes('off') || err.includes('متوقفة')) ? <Button size="sm" variant="secondary" label={L({ en: 'Open settings', ar: 'فتح الإعدادات' })} onPress={() => router.push('/admin/settings')} /> : undefined} /> : null}
      {score ? (
        <Stack gap={1}>
          <HRow gap={2} wrap><Text weight="600">{L({ en: 'Score', ar: 'الدرجة' })}</Text><Badge label={`${score.score} / 100`} tone={bandTone(score.score)} /><Text variant="caption" tone="text-muted">{L({ en: `Confidence ${Math.round(score.confidence * 100)}%`, ar: `الثقة ${Math.round(score.confidence * 100)}%` })}</Text></HRow>
          {score.reasons.map((r) => <Text key={r.code} variant="caption">{r.points > 0 ? '+' : ''}{r.points} · {L(r.text)}</Text>)}
        </Stack>
      ) : type === 'lead' && typeof row.score === 'number' ? <Text variant="caption" tone="text-muted">{L({ en: `Last score: ${row.score}. Run again to refresh.`, ar: `آخر درجة: ${row.score}. شغّل مجددًا للتحديث.` })}</Text> : null}
      {sug ? (sug.length ? sug.map((s) => (
        <HRow key={s.id} justify="space-between" wrap gap={2}><View style={{ flex: 1, minWidth: 200 }}><Text weight="600">{L(s.title)}</Text><Text variant="caption" tone="text-muted">{L(s.why)}</Text></View>
          {done.includes(s.id) ? <Badge label={L({ en: 'Added as a task', ar: 'أُضيفت كمهمة' })} tone="success" /> : <Button size="sm" variant="secondary" label={L({ en: 'Add as task', ar: 'أضف كمهمة' })} accessibilityLabel={`${L({ en: 'Add as task', ar: 'أضف كمهمة' })}: ${L(s.title)}`} onPress={() => accept(s)} />}</HRow>
      )) : <Text tone="text-muted">{L({ en: 'Nothing to suggest right now.', ar: 'لا توجد اقتراحات حاليًا.' })}</Text>) : null}
      <Text variant="caption" tone="text-muted">{L({ en: 'Suggestions explain themselves and you decide. Only anonymous signals (no names, emails or phones) go to the AI provider.', ar: 'الاقتراحات توضح أسبابها وأنت من يقرر. لا تُرسل إلى مزوّد الذكاء الاصطناعي سوى إشارات مجهولة (دون أسماء أو بريد أو هواتف).' })}</Text>
    </Stack></Card>
  );
}

function Related({ object, row }: { object: ObjectName; row: Row }) {
  const { L, money, locale } = useI18n(); const lk = useLookups();
  const accounts = useLoad(() => api.list('account').catch(() => []), []); const opps = useLoad(() => api.list('opportunity').catch(() => []), []); const contacts = useLoad(() => api.list('contact').catch(() => []), []); const quotes = useLoad(() => api.list('quote').catch(() => []), []);
  const group = (title: string, route: string, items: Row[], name: (r: Row) => string, sub?: (r: Row) => string) => (
    <Card key={title}><Stack gap={2}><Text variant="h3" level={2}>{title} ({items.length})</Text>
      {items.length ? items.map((r) => <Link key={r.id} href={`${route}/${r.id}` as never}><View style={{ minHeight: 44, justifyContent: 'center' }}><Text tone="accent" weight="600">{name(r)}</Text>{sub ? <Text variant="caption" tone="text-muted">{sub(r)}</Text> : null}</View></Link>) : <Text tone="text-muted">{L({ en: 'None yet', ar: 'لا يوجد بعد' })}</Text>}</Stack></Card>
  );
  const oppSub = (r: Row) => { const s = lk.stage(r.stage_id); return `${s ? (locale === 'ar' ? s.name.ar : s.name.en) : ''}${'amount' in r ? ` · ${money(r.amount as number)}` : ''}`; };
  if (object === 'account') return <Stack gap={3}>{group(L({ en: 'Sub-accounts', ar: 'الحسابات التابعة' }), '/crm/accounts', (accounts.data ?? []).filter((x) => x.parent_id === row.id), (r) => String(r.name), (r) => String(r.industry ?? ''))}{group(L({ en: 'Contacts', ar: 'جهات الاتصال' }), '/crm/contacts', (contacts.data ?? []).filter((x) => x.account_id === row.id), (r) => OBJ.contact.title(r), (r) => String(r.title ?? ''))}{group(L({ en: 'Opportunities', ar: 'الفرص' }), '/crm/opportunities', (opps.data ?? []).filter((x) => x.account_id === row.id), (r) => String(r.name), oppSub)}{group(L({ en: 'Quotes', ar: 'عروض الأسعار' }), '/crm/quotes', (quotes.data ?? []).filter((x) => x.account_id === row.id), (r) => String(r.number), (r) => ('grand_total' in r ? money(r.grand_total as number) : String(r.status)))}</Stack>;
  if (object === 'contact') return <Stack gap={3}>{group(L({ en: 'Opportunities', ar: 'الفرص' }), '/crm/opportunities', (opps.data ?? []).filter((x) => x.primary_contact_id === row.id), (r) => String(r.name), oppSub)}</Stack>;
  if (object === 'opportunity') return <Stack gap={3}>{group(L({ en: 'Quotes', ar: 'عروض الأسعار' }), '/crm/quotes', (quotes.data ?? []).filter((x) => x.opportunity_id === row.id), (r) => String(r.number), (r) => `${String(r.status)}${'grand_total' in r ? ` · ${money(r.grand_total as number)}` : ''}`)}{row.primary_contact_id ? group(L({ en: 'Main contact', ar: 'جهة الاتصال الرئيسية' }), '/crm/contacts', (contacts.data ?? []).filter((x) => x.id === row.primary_contact_id), (r) => OBJ.contact.title(r)) : null}</Stack>;
  return <Card><Text tone="text-muted">{L({ en: 'After conversion, the account, contact and opportunity are linked here.', ar: 'بعد التحويل تُربط هنا الحساب وجهة الاتصال والفرصة.' })}</Text></Card>;
}

function Privacy({ type, id, onErased }: { type: 'lead' | 'contact'; id: string; onErased: () => void }) {
  const { L, dateTime } = useI18n(); const { session } = useSession(); const errText = useErrorText();
  const consents = useLoad(() => api.consents(type, id), [type, id]);
  const [purpose, setPurpose] = useState<'marketing' | 'analytics' | 'service'>('marketing'); const [proof, setProof] = useState(''); const [err, setErr] = useState<string | null>(null); const [erase, setErase] = useState(false);
  const grant = async () => { setErr(null); try { await api.setConsent(type, id, purpose, true, proof); setProof(''); consents.reload(); } catch (e) { setErr(errText(e)); } };
  const withdraw = async (p: 'marketing' | 'analytics' | 'service') => { try { await api.setConsent(type, id, p, false, ''); consents.reload(); } catch (e) { setErr(errText(e)); } };
  const active = (p: string) => (consents.data ?? []).some((c) => c.purpose === p && c.granted && !c.withdrawn_at);
  const PUR = [{ value: 'marketing', label: L({ en: 'Marketing email and messages', ar: 'البريد والرسائل التسويقية' }) }, { value: 'analytics', label: L({ en: 'Analytics', ar: 'التحليلات' }) }, { value: 'service', label: L({ en: 'Service messages', ar: 'رسائل الخدمة' }) }];
  return (
    <Stack gap={3}>
      <Banner tone="info" body={L({ en: 'UAE data protection law (PDPL) lets people withdraw consent and ask for their data or its deletion. Marketing messages need proof of consent for this person.', ar: 'يتيح قانون حماية البيانات الشخصية في الإمارات للأشخاص سحب موافقتهم وطلب بياناتهم أو حذفها. تحتاج الرسائل التسويقية إلى إثبات موافقة هذا الشخص.' })} />
      {err ? <Banner tone="danger" body={err} /> : null}
      <Card><Stack gap={2}><Text variant="h3" level={2}>{L({ en: 'Consent', ar: 'الموافقة' })}</Text>
        {PUR.map((p) => <HRow key={p.value} justify="space-between" wrap><Text>{p.label}</Text>{active(p.value) ? <HRow gap={2}><Badge label={L({ en: 'Granted', ar: 'ممنوحة' })} tone="success" /><Button size="sm" variant="ghost" label={L({ en: 'Withdraw', ar: 'سحب' })} accessibilityLabel={`${L({ en: 'Withdraw', ar: 'سحب' })}: ${p.label}`} onPress={() => void withdraw(p.value as 'marketing')} /></HRow> : <Badge label={L({ en: 'No consent on file', ar: 'لا توجد موافقة' })} tone="neutral" />}</HRow>)}
        <Select label={L({ en: 'Record consent for', ar: 'تسجيل موافقة على' })} value={purpose} onChange={(v) => setPurpose(v as typeof purpose)} options={PUR} />
        <TextField label={L({ en: 'How it was given (proof)', ar: 'كيف تم منحها (الإثبات)' })} value={proof} onChangeText={setProof} hint={L({ en: 'For example: ticked the box on the website form on 2026-12-01.', ar: 'مثال: وضع علامة في نموذج الموقع بتاريخ 2026-12-01.' })} />
        <Button size="sm" label={L({ en: 'Record consent', ar: 'تسجيل الموافقة' })} onPress={grant} disabled={!proof.trim()} /></Stack></Card>
      <Card><Stack gap={1}><Text variant="h3" level={2}>{L({ en: 'History', ar: 'السجل' })}</Text>{(consents.data ?? []).length ? (consents.data ?? []).map((c) => <Text key={c.id} variant="caption">{dateTime(c.at)} · {c.purpose} · {c.granted ? L({ en: 'granted', ar: 'ممنوحة' }) : L({ en: 'withdrawn', ar: 'مسحوبة' })}{c.proof ? ` · ${c.proof}` : ''}</Text>) : <Text tone="text-muted">{L({ en: 'Nothing recorded.', ar: 'لا يوجد شيء مسجل.' })}</Text>}</Stack></Card>
      {session?.isAdmin ? (
        <Card><Stack gap={2}><Text variant="h3" level={2}>{L({ en: 'Data requests (administrators)', ar: 'طلبات البيانات (للمسؤولين)' })}</Text>
          <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Download this person\'s data', ar: 'تنزيل بيانات هذا الشخص' })} onPress={async () => download(`${type}-${id}.json`, JSON.stringify(await api.exportSubject(type, id), null, 2), 'application/json')} /><Button size="sm" variant="danger" label={L({ en: 'Erase this person', ar: 'محو هذا الشخص' })} onPress={() => setErase(true)} testID="erase" /></HRow></Stack></Card>
      ) : null}
      {erase ? <Dialog title={L({ en: 'Erase this person?', ar: 'محو هذا الشخص؟' })} onClose={() => setErase(false)} size="sm" footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setErase(false)} /><Button variant="danger" label={L({ en: 'Erase permanently', ar: 'محو نهائي' })} onPress={async () => { try { await api.requestDeletion(type, id); setErase(false); onErased(); } catch (e) { setErase(false); setErr(errText(e)); } }} testID="erase-confirm" /></>}><Text>{L({ en: 'Name, email, phone and notes are removed everywhere, including old history. The record, its deals and quote numbers stay so your books remain complete. This cannot be undone.', ar: 'تُزال الأسماء والبريد والهاتف والملاحظات من كل مكان بما في ذلك السجل القديم. يبقى السجل وصفقاته وأرقام عروض الأسعار لتبقى دفاترك كاملة. لا يمكن التراجع.' })}</Text></Dialog> : null}
    </Stack>
  );
}
export { SOURCES };
