import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { deskStats, slaState, sortQueue } from '@/core/desk';
import { api, desk, TICKET_PRIORITIES, TICKET_STATUSES, type SlaHours, type Ticket, type TicketPriority, type TicketStatus } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';
import { Attachments } from '../Attachments';

const STATUS: Record<TicketStatus, Pair> = { open: { en: 'Open', ar: 'مفتوحة' }, pending: { en: 'Waiting for customer', ar: 'بانتظار العميل' }, resolved: { en: 'Resolved', ar: 'تم الحل' }, closed: { en: 'Closed', ar: 'مغلقة' } };
const PRIORITY: Record<TicketPriority, Pair> = { urgent: { en: 'Urgent', ar: 'عاجلة' }, high: { en: 'High', ar: 'عالية' }, normal: { en: 'Normal', ar: 'عادية' }, low: { en: 'Low', ar: 'منخفضة' } };
const PTONE = { urgent: 'danger', high: 'warning', normal: 'neutral', low: 'neutral' } as const;
const SLA_LABEL = { done: null, ok: null, soon: { en: 'Due soon', ar: 'يستحق قريبًا' }, overdue: { en: 'Overdue', ar: 'متأخرة' } } as const;
const fmt = (iso: string, locale: 'en' | 'ar') => new Date(iso).toLocaleString(locale === 'ar' ? 'ar-AE' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dubai' });

function useDesk() {
  const { session } = useSession(); const me = useLoad(() => desk.me(), [session?.user.id]);
  return me;
}
/** Support tickets: a queue sorted by reply-by time, replies and internal notes, and a link to the customer's account and contact. */
export function Desk() {
  const { L, locale } = useI18n(); const title = L({ en: 'Support tickets', ar: 'تذاكر الدعم' }); const { session } = useSession(); const me = useDesk();
  const list = useLoad(() => desk.tickets(), [session?.user.id]); const people = useLoad(() => api.users().catch(() => []), []);
  const [filter, setFilter] = useState<'active' | 'mine' | 'unassigned' | 'all'>('active'); const [open, setOpen] = useState<string | 'new' | null>(null);
  const name = (id: string | null) => (id ? people.data?.find((u) => u.id === id)?.name ?? '–' : L({ en: 'Unassigned', ar: 'غير مسندة' }));
  const now = new Date(); const all = list.data ?? []; const stats = useMemo(() => deskStats(all, now), [list.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = sortQueue(all.filter((t) => filter === 'all' || (filter === 'active' ? t.status === 'open' || t.status === 'pending' : filter === 'mine' ? t.owner_id === session?.user.id : !t.owner_id && (t.status === 'open' || t.status === 'pending'))), now);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const stat = (label: string, v: string | number) => <Card key={label}><Text variant="label" tone="text-muted">{label}</Text><Text variant="h2">{v}</Text></Card>;
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'New ticket', ar: 'تذكرة جديدة' })} onPress={() => setOpen('new')} /> : undefined}>
      <HRow gap={3} wrap>
        {stat(L({ en: 'Open', ar: 'مفتوحة' }), stats.open)}{stat(L({ en: 'Overdue', ar: 'متأخرة' }), stats.overdue)}{stat(L({ en: 'Unassigned', ar: 'غير مسندة' }), stats.unassigned)}
        {stat(L({ en: 'Resolved, last 30 days', ar: 'تم حلها، آخر 30 يومًا' }), stats.resolved30)}{stat(L({ en: 'Average first reply (hours)', ar: 'متوسط أول رد (ساعات)' }), stats.avgFirstResponseHours ?? '–')}
      </HRow>
      <Card><Select label={L({ en: 'Show', ar: 'عرض' })} value={filter} onChange={(v) => setFilter(v as typeof filter)} options={[{ value: 'active', label: L({ en: 'Open and waiting', ar: 'المفتوحة والمنتظرة' }) }, { value: 'mine', label: L({ en: 'Assigned to me', ar: 'المسندة إليّ' }) }, { value: 'unassigned', label: L({ en: 'Unassigned', ar: 'غير مسندة' }) }, { value: 'all', label: L({ en: 'Everything', ar: 'الكل' }) }]} /></Card>
      <DataTable caption={title} rows={rows} rowKey={(t) => t.id} loading={list.loading} onRowPress={(t) => setOpen(t.id)} rowLabel={(t) => `${L({ en: 'Open ticket', ar: 'فتح التذكرة' })} ${t.number}`}
        empty={<EmptyState title={L({ en: 'No tickets here', ar: 'لا توجد تذاكر هنا' })} body={L({ en: 'New requests will appear in this queue.', ar: 'ستظهر الطلبات الجديدة في هذه القائمة.' })} />}
        columns={[
          { key: 'n', label: '#', render: (t) => <Text>{t.number}</Text>, sort: (t) => t.number },
          { key: 's', label: L({ en: 'Subject', ar: 'الموضوع' }), primary: true, render: (t) => <Text weight="600">{t.subject}</Text> },
          { key: 'p', label: L({ en: 'Priority', ar: 'الأولوية' }), render: (t) => <Badge label={L(PRIORITY[t.priority])} tone={PTONE[t.priority]} /> },
          { key: 'st', label: L({ en: 'Status', ar: 'الحالة' }), render: (t) => <Badge label={L(STATUS[t.status])} tone={t.status === 'open' ? 'info' : t.status === 'pending' ? 'warning' : 'success'} /> },
          { key: 'd', label: L({ en: 'Reply by', ar: 'الرد قبل' }), render: (t) => { const s = slaState(t, now); return <View style={{ gap: 4 }}><Text>{fmt(t.due_at, locale)}</Text>{SLA_LABEL[s] ? <Badge label={L(SLA_LABEL[s]!)} tone={s === 'overdue' ? 'danger' : 'warning'} /> : null}</View>; }, sort: (t) => t.due_at },
          { key: 'o', label: L({ en: 'Owner', ar: 'المسؤول' }), hideOnPhone: true, render: (t) => <Text>{name(t.owner_id)}</Text> },
        ]} />
      {open ? <TicketDialog id={open} onClose={() => setOpen(null)} onChanged={list.reload} canEdit={!!me.data?.canEdit} /> : null}
    </Page>
  );
}

function TicketDialog({ id, onClose, onChanged, canEdit }: { id: string | 'new'; onClose: () => void; onChanged: () => void; canEdit: boolean }) {
  const { L, locale } = useI18n(); const err = useErrorText(); const isNew = id === 'new'; const { session } = useSession();
  const t = useLoad(() => (isNew ? Promise.resolve(null) : desk.tickets().then((l) => l.find((x) => x.id === id) ?? null)), [id]);
  const thread = useLoad(() => (isNew ? Promise.resolve([]) : desk.comments(id)), [id]);
  const lookups = useLoad(async () => ({ users: await api.users().catch(() => []), accounts: await api.list('account').catch(() => []), contacts: await api.list('contact').catch(() => []) }), []);
  const [f, setF] = useState({ subject: '', description: '', priority: 'normal' as TicketPriority, category: '', account_id: '', contact_id: '', owner_id: '' }); const [reply, setReply] = useState(''); const [kind, setKind] = useState<'public' | 'internal'>('public');
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done?: () => void) => { setBusy(true); setMsg(null); try { await fn(); done?.(); onChanged(); } catch (e) { setMsg(err(e)); } finally { setBusy(false); } };
  const users = (lookups.data?.users ?? []).map((u) => ({ value: u.id, label: u.name })); const label = (r: { id: string; first_name?: unknown; last_name?: unknown; name?: unknown }) => String(r.name ?? [r.first_name, r.last_name].filter(Boolean).join(' ') ?? r.id);
  const accounts = (lookups.data?.accounts ?? []).map((a) => ({ value: a.id, label: label(a) })); const contacts = (lookups.data?.contacts ?? []).map((c) => ({ value: c.id, label: label(c) }));
  const tk = t.data;
  const save = (patch: Parameters<typeof desk.saveTicket>[1]) => run(() => desk.saveTicket(tk!.id, patch, tk!.version), () => { t.reload(); });
  if (isNew) {
    return (
      <Dialog title={L({ en: 'New ticket', ar: 'تذكرة جديدة' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Open ticket', ar: 'فتح التذكرة' })} loading={busy} disabled={!f.subject.trim()} onPress={() => void run(() => desk.saveTicket(null, { subject: f.subject, description: f.description, priority: f.priority, category: f.category, account_id: f.account_id || null, contact_id: f.contact_id || null, owner_id: f.owner_id || null }), onClose)} /></>}>
        <Stack gap={3}>
          {msg ? <Banner tone="danger" body={msg} /> : null}
          <TextField label={L({ en: 'Subject', ar: 'الموضوع' })} value={f.subject} onChangeText={(v) => setF({ ...f, subject: v })} required maxLength={200} />
          <TextField label={L({ en: 'Details', ar: 'التفاصيل' })} value={f.description} onChangeText={(v) => setF({ ...f, description: v })} multiline maxLength={5000} />
          <Select label={L({ en: 'Priority', ar: 'الأولوية' })} value={f.priority} onChange={(v) => setF({ ...f, priority: v as TicketPriority })} options={TICKET_PRIORITIES.map((p) => ({ value: p, label: L(PRIORITY[p]) }))} />
          <TextField label={L({ en: 'Category', ar: 'الفئة' })} value={f.category} onChangeText={(v) => setF({ ...f, category: v })} maxLength={60} />
          <Select label={L({ en: 'Account', ar: 'الحساب' })} value={f.account_id} onChange={(v) => setF({ ...f, account_id: v })} placeholder={L({ en: '(none)', ar: '(بدون)' })} options={accounts} />
          <Select label={L({ en: 'Contact', ar: 'جهة الاتصال' })} value={f.contact_id} onChange={(v) => setF({ ...f, contact_id: v })} placeholder={L({ en: '(none)', ar: '(بدون)' })} options={contacts} />
          <Select label={L({ en: 'Assign to', ar: 'إسناد إلى' })} value={f.owner_id} onChange={(v) => setF({ ...f, owner_id: v })} placeholder={L({ en: '(shared queue)', ar: '(قائمة مشتركة)' })} options={users} />
        </Stack>
      </Dialog>
    );
  }
  const closed = tk?.status === 'closed';
  return (
    <Dialog title={tk ? `#${tk.number} · ${tk.subject}` : L({ en: 'Ticket', ar: 'تذكرة' })} size="lg" onClose={onClose} footer={<Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />}>
      {t.error || (!t.loading && !tk) ? <Banner tone="danger" body={L({ en: 'This ticket is not available to you.', ar: 'هذه التذكرة غير متاحة لك.' })} /> : null}
      {tk ? <Stack gap={3}>
        {msg ? <Banner tone="danger" body={msg} /> : null}
        {tk.requester_email ? <Text weight="600">{L({ en: 'Asked by', ar: 'بطلب من' })} {tk.requester_name} · <Text style={{ writingDirection: 'ltr' }}>{tk.requester_email}</Text></Text> : null}
        {tk.description ? <Text>{tk.description}</Text> : null}
        <Text tone="text-muted">{L({ en: 'Opened', ar: 'فُتحت' })} {fmt(tk.created_at, locale)} · {L({ en: 'reply by', ar: 'الرد قبل' })} {fmt(tk.due_at, locale)}{tk.first_response_at ? ` · ${L({ en: 'first reply', ar: 'أول رد' })} ${fmt(tk.first_response_at, locale)}` : ''}</Text>
        <HRow gap={3} wrap>
          <View style={{ minWidth: 180, flex: 1 }}><Select label={L({ en: 'Status', ar: 'الحالة' })} value={tk.status} disabled={!canEdit || busy} onChange={(v) => void save({ status: v as TicketStatus })} options={TICKET_STATUSES.map((s) => ({ value: s, label: L(STATUS[s]) }))} /></View>
          <View style={{ minWidth: 180, flex: 1 }}><Select label={L({ en: 'Priority', ar: 'الأولوية' })} value={tk.priority} disabled={!canEdit || busy} onChange={(v) => void save({ priority: v as TicketPriority })} options={TICKET_PRIORITIES.map((p) => ({ value: p, label: L(PRIORITY[p]) }))} /></View>
          <View style={{ minWidth: 180, flex: 1 }}><Select label={L({ en: 'Owner', ar: 'المسؤول' })} value={tk.owner_id ?? ''} disabled={!canEdit || busy} onChange={(v) => void save({ owner_id: v || null })} placeholder={L({ en: '(shared queue)', ar: '(قائمة مشتركة)' })} options={users} /></View>
        </HRow>
        {tk.account_id || tk.contact_id ? <Text tone="text-muted">{tk.account_id ? `${L({ en: 'Account', ar: 'الحساب' })}: ${accounts.find((a) => a.value === tk.account_id)?.label ?? '–'}` : ''}{tk.account_id && tk.contact_id ? ' · ' : ''}{tk.contact_id ? `${L({ en: 'Contact', ar: 'جهة الاتصال' })}: ${contacts.find((c) => c.value === tk.contact_id)?.label ?? '–'}` : ''}</Text> : null}
        <Text variant="h3">{L({ en: 'Conversation', ar: 'المحادثة' })}</Text>
        {(thread.data ?? []).length ? (thread.data ?? []).map((c) => (
          <Card key={c.id}><HRow gap={2} wrap><Text weight="600">{c.from_customer ? (tk.requester_name || L({ en: 'Customer', ar: 'العميل' })) : lookups.data?.users.find((u) => u.id === c.author_id)?.name ?? '–'}</Text>{c.internal ? <Badge label={L({ en: 'Internal note', ar: 'ملاحظة داخلية' })} tone="warning" /> : null}{c.from_customer ? <Badge label={L({ en: 'From the customer', ar: 'من العميل' })} tone="info" /> : null}<Text tone="text-muted">{fmt(c.created_at, locale)}</Text></HRow><Text>{c.body}</Text></Card>
        )) : <Text tone="text-muted">{L({ en: 'No replies yet.', ar: 'لا توجد ردود بعد.' })}</Text>}
        <Attachments parent="ticket" id={id} canAdd={canEdit} />
        {canEdit && !closed ? <Stack gap={2}>
          <TextField label={L({ en: 'Write a reply', ar: 'اكتب ردًا' })} value={reply} onChangeText={setReply} multiline maxLength={5000} />
          <Select label={L({ en: 'This is', ar: 'هذا' })} value={kind} onChange={(v) => setKind(v as typeof kind)} options={[{ value: 'public', label: L({ en: 'A reply to the customer', ar: 'رد للعميل' }) }, { value: 'internal', label: L({ en: 'An internal note (not for the customer)', ar: 'ملاحظة داخلية (ليست للعميل)' }) }]} />
          <HRow><Button label={L({ en: 'Add to conversation', ar: 'إضافة إلى المحادثة' })} loading={busy} disabled={!reply.trim()} onPress={() => void run(() => desk.addComment(tk.id, reply, kind === 'internal'), () => { setReply(''); thread.reload(); t.reload(); })} /></HRow>
          <Text tone="text-muted" variant="caption">{L({ en: 'Replies are kept here. Nothing is emailed to the customer from this screen.', ar: 'تُحفظ الردود هنا. لا يُرسل أي بريد إلى العميل من هذه الشاشة.' })}</Text>
        </Stack> : closed ? <Banner tone="info" body={L({ en: 'This ticket is closed. Reopen it to reply.', ar: 'هذه التذكرة مغلقة. أعد فتحها للرد.' })} /> : null}
      </Stack> : null}
    </Dialog>
  );
}

/** Administrators set how many hours each priority has before a reply is due (calendar hours). */
export function DeskSettings() {
  const { L } = useI18n(); const err = useErrorText(); const { session } = useSession(); const title = L({ en: 'Reply times', ar: 'مواعيد الرد' });
  const cur = useLoad(() => desk.sla(), []); const [v, setV] = useState<Partial<Record<TicketPriority, string>>>({}); const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  if (!session?.isAdmin) return <Page title={title}><DeniedState /></Page>;
  const val = (p: TicketPriority) => v[p] ?? String(cur.data?.[p] ?? '');
  const save = async () => {
    try { await desk.saveSla(Object.fromEntries(TICKET_PRIORITIES.map((p) => [p, Number(val(p))])) as SlaHours); setMsg({ tone: 'success', text: L({ en: 'Saved. New tickets use these times; changing a ticket\'s priority recalculates its time.', ar: 'تم الحفظ. تستخدم التذاكر الجديدة هذه المواعيد، وتغيير أولوية تذكرة يعيد حساب موعدها.' }) }); cur.reload(); }
    catch (e) { setMsg({ tone: 'danger', text: err(e) }); }
  };
  return (
    <Page title={title} narrow>
      <Banner tone="info" body={L({ en: 'Hours counted from when the ticket is opened, on every day including weekends and holidays.', ar: 'تُحسب الساعات من لحظة فتح التذكرة، في جميع الأيام بما فيها العطل.' })} />
      {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
      <PortalCard />
      <Card><Stack gap={3}>
        {TICKET_PRIORITIES.map((p) => <TextField key={p} label={`${L(PRIORITY[p])} (${L({ en: 'hours', ar: 'ساعات' })})`} value={val(p)} inputMode="numeric" onChangeText={(x) => setV({ ...v, [p]: x })} />)}
        <HRow><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void save()} /></HRow>
      </Stack></Card>
    </Page>
  );
}

function PortalCard() {
  const { L } = useI18n(); const err = useErrorText(); const cur = useLoad(() => desk.portal(), []); const [on, setOn] = useState<boolean | null>(null); const [slug, setSlug] = useState<string | null>(null); const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const enabled = on ?? cur.data?.enabled ?? false; const handle = slug ?? cur.data?.slug ?? ''; const url = typeof window !== 'undefined' && handle ? `${window.location.origin}/help/${handle}` : '';
  const save = async () => { setMsg(null); try { await desk.savePortal(enabled, handle); cur.reload(); setMsg({ tone: 'success', text: L({ en: 'Saved.', ar: 'تم الحفظ.' }) }); } catch (e) { setMsg({ tone: 'danger', text: err(e) }); } };
  return (
    <Card><Stack gap={3}><Text variant="h3">{L({ en: 'Customer help page', ar: 'صفحة مساعدة العملاء' })}</Text>
      <Text tone="text-muted">{L({ en: 'A public page where customers open a request and follow it with a private link, without signing in. Requests land in the shared queue. Limits: 5 requests per email a day.', ar: 'صفحة عامة يفتح فيها العملاء طلبًا ويتابعونه برابط خاص دون تسجيل دخول. تصل الطلبات إلى القائمة المشتركة. الحد: 5 طلبات لكل بريد يوميًا.' })}</Text>
      {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
      <Checkbox label={L({ en: 'The help page is open', ar: 'صفحة المساعدة مفتوحة' })} checked={enabled} onChange={setOn} />
      <TextField label={L({ en: 'Public handle (letters, digits, dashes)', ar: 'المعرّف العام (حروف وأرقام وشرطات)' })} value={handle} onChangeText={(x) => setSlug(x.toLowerCase())} ltr testID="portal-slug" />
      {url ? <Text tone="text-muted" style={{ writingDirection: 'ltr' }}>{url}</Text> : null}
      <HRow><Button label={L({ en: 'Save help page', ar: 'حفظ صفحة المساعدة' })} onPress={() => void save()} testID="portal-save" /></HRow></Stack></Card>
  );
}
