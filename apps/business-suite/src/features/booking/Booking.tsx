import { useState } from 'react';
import { View } from 'react-native';
import { addDays, dubaiDay } from '@/core/booking';
import { api, type BkService, type BkStaff, type Booking } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { hhmm } from './PublicBooking';

const TONE = { confirmed: 'info', checked_in: 'accent', completed: 'success', cancelled: 'neutral', no_show: 'danger' } as const;
const NAME: Record<Booking['status'], [string, string]> = { confirmed: ['Confirmed', 'مؤكد'], checked_in: ['Checked in', 'تم الحضور'], completed: ['Done', 'مكتمل'], cancelled: ['Cancelled', 'ملغى'], no_show: ['No-show', 'لم يحضر'] };
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const WD: [string, string][] = [['Mon', 'الاثنين'], ['Tue', 'الثلاثاء'], ['Wed', 'الأربعاء'], ['Thu', 'الخميس'], ['Fri', 'الجمعة'], ['Sat', 'السبت'], ['Sun', 'الأحد']];
const toMin = (s: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

export function BookingScreen() {
  const { L } = useI18n(); const me = useLoad(() => api.booking.me(), []); const [tab, setTab] = useState<'cal' | 'wait' | 'setup'>('cal'); const title = L({ en: 'Appointments', ar: 'المواعيد' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>;
  if (!me.data.read && !me.data.admin) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'cal', label: L({ en: 'Schedule', ar: 'الجدول' }) }, { value: 'wait', label: L({ en: 'Waiting list', ar: 'قائمة الانتظار' }) }, ...(me.data.admin ? [{ value: 'setup' as const, label: L({ en: 'Setup', ar: 'الإعداد' }) }] : [])]} />
      {tab === 'cal' ? <Schedule canCreate={me.data.create || me.data.admin} canEdit={me.data.edit || me.data.admin} /> : tab === 'wait' ? <Waiting /> : <Setup />}
    </Page>
  );
}

function Schedule({ canCreate, canEdit }: { canCreate: boolean; canEdit: boolean }) {
  const { L, money } = useI18n(); const errText = useErrorText(); const [day, setDay] = useState(dubaiDay(new Date())); const list = useLoad(() => api.booking.list(), []); const svcs = useLoad(() => api.booking.services(), []); const staff = useLoad(() => api.booking.staff(), []);
  const [adding, setAdding] = useState(false); const [moving, setMoving] = useState<Booking | null>(null); const [err, setErr] = useState<string | null>(null);
  const rows = (list.data ?? []).filter((b) => dubaiDay(b.starts_at) === day); const sName = (id: string) => (svcs.data ?? []).find((s) => s.id === id)?.name_en ?? ''; const tName = (id: string) => (staff.data ?? []).find((s) => s.id === id)?.name ?? '';
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); list.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Stack gap={3}>
      <HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Previous day', ar: 'اليوم السابق' })} onPress={() => setDay(addDays(day, -1))} /><View style={{ width: 150 }}><TextField label={L({ en: 'Day', ar: 'اليوم' })} value={day} onChangeText={(v) => isDay(v) && setDay(v)} ltr /></View><Button size="sm" variant="secondary" label={L({ en: 'Next day', ar: 'اليوم التالي' })} onPress={() => setDay(addDays(day, 1))} /><Button size="sm" variant="ghost" label={L({ en: 'Today', ar: 'اليوم' })} onPress={() => setDay(dubaiDay(new Date()))} />
        {canCreate ? <Button label={L({ en: 'New booking', ar: 'حجز جديد' })} onPress={() => setAdding(true)} testID="new-booking" /> : null}</HRow>
      {err ? <Banner tone="danger" body={err} /> : null}
      {rows.length === 0 ? <EmptyState title={L({ en: 'No bookings this day', ar: 'لا حجوزات في هذا اليوم' })} /> : rows.map((b) => (
        <Card key={b.id} style={{ gap: 6 }}>
          <HRow gap={2} wrap><Text variant="h3" style={{ writingDirection: 'ltr' }}>{hhmm(b.starts_at)}–{hhmm(b.ends_at)}</Text><Badge tone={TONE[b.status]} label={L({ en: NAME[b.status][0], ar: NAME[b.status][1] })} />{b.deposit_status === 'due' ? <Badge tone="warning" label={`${L({ en: 'Deposit due', ar: 'العربون مستحق' })} ${money(b.deposit_fils)}`} /> : b.deposit_status === 'paid' ? <Badge tone="success" label={L({ en: 'Deposit paid', ar: 'تم دفع العربون' })} /> : null}</HRow>
          <Text>{b.customer_name} · {sName(b.service_id)} · {tName(b.staff_id)}</Text><Text variant="caption" tone="text-muted">{b.number}{b.customer_phone ? ` · ${b.customer_phone}` : ''}{b.channel !== 'staff' ? ` · ${b.channel}` : ''}</Text>
          {b.status === 'confirmed' || b.status === 'checked_in' ? <HRow gap={2} wrap>
            {b.status === 'confirmed' && canEdit ? <Button size="sm" label={L({ en: 'Check in', ar: 'تسجيل الحضور' })} accessibilityLabel={`${L({ en: 'Check in', ar: 'تسجيل الحضور' })} ${b.customer_name}`} onPress={() => void act(() => api.booking.checkIn(b.id))} /> : null}
            {canEdit ? <Button size="sm" label={L({ en: 'Complete', ar: 'إكمال' })} accessibilityLabel={`${L({ en: 'Complete', ar: 'إكمال' })} ${b.customer_name}`} variant="secondary" onPress={() => void act(() => api.booking.complete(b.id))} /> : null}
            {b.status === 'confirmed' && canEdit ? <Button size="sm" variant="secondary" label={L({ en: 'No-show', ar: 'لم يحضر' })} accessibilityLabel={`${L({ en: 'No-show', ar: 'لم يحضر' })} ${b.customer_name}`} onPress={() => void act(() => api.booking.noShow(b.id))} /> : null}
            {b.deposit_status === 'due' && canEdit ? <Button size="sm" variant="secondary" label={L({ en: 'Deposit paid', ar: 'دُفع العربون' })} accessibilityLabel={`${L({ en: 'Deposit paid', ar: 'دُفع العربون' })} ${b.customer_name}`} onPress={() => void act(() => api.booking.depositPaid(b.id))} /> : null}
            {b.status === 'confirmed' && canCreate ? <><Button size="sm" variant="ghost" label={L({ en: 'Move', ar: 'نقل' })} accessibilityLabel={`${L({ en: 'Move', ar: 'نقل' })} ${b.customer_name}`} onPress={() => setMoving(b)} /><Button size="sm" variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} accessibilityLabel={`${L({ en: 'Cancel', ar: 'إلغاء' })} ${b.customer_name}`} onPress={() => void act(() => api.booking.cancel(b.id, ''))} /></> : null}
          </HRow> : null}
        </Card>))}
      {adding ? <NewBooking day={day} services={svcs.data ?? []} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); list.reload(); }} /> : null}
      {moving ? <MoveBooking b={moving} onClose={() => setMoving(null)} onSaved={() => { setMoving(null); list.reload(); }} /> : null}
    </Stack>
  );
}

function SlotPicker({ serviceId, day, setDay, pick, setPick, staffId }: { serviceId: string; day: string; setDay: (d: string) => void; pick: string; setPick: (v: string) => void; staffId?: string | null }) {
  const { L } = useI18n(); const slots = useLoad(() => (serviceId ? api.booking.slots(serviceId, day, day, staffId) : Promise.resolve([])), [serviceId, day, staffId]); const times = [...new Set((slots.data ?? []).map((s) => s.at))];
  return (
    <Stack gap={2}><TextField label={L({ en: 'Day', ar: 'اليوم' })} value={day} onChangeText={(v) => { setDay(v); setPick(''); }} ltr placeholder="2027-01-31" />
      {isDay(day) && serviceId ? (times.length === 0 ? <Text tone="text-muted">{L({ en: 'No free times that day.', ar: 'لا أوقات متاحة في هذا اليوم.' })}</Text> : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{times.map((t) => <Button key={t} size="sm" variant={pick === t ? 'primary' : 'secondary'} label={hhmm(t)} accessibilityLabel={`${L({ en: 'Time', ar: 'الوقت' })} ${hhmm(t)}`} onPress={() => setPick(t)} />)}</View>) : null}
    </Stack>
  );
}

function NewBooking({ day, services, onClose, onSaved }: { day: string; services: BkService[]; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const open = services.filter((s) => s.active); const [svc, setSvc] = useState(open[0]?.id ?? ''); const [d, setD] = useState(day); const [pick, setPick] = useState(''); const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [email, setEmail] = useState(''); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await api.booking.create({ service_id: svc, starts_at: pick, customer_name: name, customer_phone: phone, customer_email: email }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={L({ en: 'New booking', ar: 'حجز جديد' })} size="md" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Book', ar: 'احجز' })} disabled={!pick || !name.trim()} onPress={() => void save()} testID="save-booking" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <Select label={L({ en: 'Service', ar: 'الخدمة' })} value={svc} onChange={(v) => { setSvc(v); setPick(''); }} options={open.map((s) => ({ value: s.id, label: `${s.name_en} (${s.duration_min} ${L({ en: 'min', ar: 'د' })})` }))} />
        <SlotPicker serviceId={svc} day={d} setDay={setD} pick={pick} setPick={setPick} />
        <TextField label={L({ en: 'Customer name', ar: 'اسم العميل' })} value={name} onChangeText={setName} /><TextField label={L({ en: 'Mobile number', ar: 'رقم الجوال' })} value={phone} onChangeText={setPhone} ltr /><TextField label={L({ en: 'Email', ar: 'البريد الإلكتروني' })} value={email} onChangeText={setEmail} ltr /></Stack>
    </Dialog>
  );
}

function MoveBooking({ b, onClose, onSaved }: { b: Booking; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [d, setD] = useState(dubaiDay(b.starts_at)); const [pick, setPick] = useState(''); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await api.booking.reschedule(b.id, pick); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={`${L({ en: 'Move', ar: 'نقل' })} ${b.customer_name}`} size="md" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Move booking', ar: 'نقل الحجز' })} disabled={!pick} onPress={() => void save()} testID="do-move" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<SlotPicker serviceId={b.service_id} day={d} setDay={setD} pick={pick} setPick={setPick} /></Stack>
    </Dialog>
  );
}

function Waiting() {
  const { L, dateTime } = useI18n(); const errText = useErrorText(); const w = useLoad(() => api.booking.waitlist(), []); const o = useLoad(() => api.booking.offers(), []); const svcs = useLoad(() => api.booking.services(), []); const [err, setErr] = useState<string | null>(null);
  const sName = (id: string) => (svcs.data ?? []).find((s) => s.id === id)?.name_en ?? '';
  return (
    <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
      <Banner tone="info" body={L({ en: 'When a booking is cancelled or moved, up to three people on this list are offered the time for 15 minutes. The first to accept gets it. Copy an offer link to send it by WhatsApp.', ar: 'عند إلغاء حجز أو نقله يُعرض الوقت على ثلاثة أشخاص من القائمة لمدة ١٥ دقيقة. أول من يقبل يحصل عليه. انسخ رابط العرض لإرساله عبر واتساب.' })} />
      {(w.data ?? []).length === 0 ? <EmptyState title={L({ en: 'Nobody is waiting', ar: 'لا أحد في الانتظار' })} /> : (w.data ?? []).map((x) => (
        <Card key={x.id} style={{ gap: 4 }}><HRow gap={2} wrap><Text variant="h3">{x.customer_name}</Text><Badge tone={x.status === 'waiting' ? 'warning' : 'neutral'} label={x.status} /></HRow><Text tone="text-muted">{sName(x.service_id)} · {x.from_date} → {x.to_date} · {x.customer_phone || x.customer_email}</Text>
          {(o.data ?? []).filter((q) => q.waitlist_id === x.id).map((q) => <Text key={q.id} variant="caption" style={{ writingDirection: 'ltr' }}>{dateTime(q.starts_at)} · {q.status} · /book/offer/{q.token}</Text>)}
          {x.status === 'waiting' ? <HRow><Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'إزالة' })} accessibilityLabel={`${L({ en: 'Remove', ar: 'إزالة' })} ${x.customer_name}`} onPress={() => void api.booking.removeWaiting(x.id).then(() => w.reload()).catch((e) => setErr(errText(e)))} /></HRow> : null}</Card>))}
    </Stack>
  );
}

function Setup() {
  const { L, money } = useI18n(); const errText = useErrorText(); const set = useLoad(() => api.booking.setting(), []); const svcs = useLoad(() => api.booking.services(), []); const staff = useLoad(() => api.booking.staff(), []); const off = useLoad(() => api.booking.timeOff(), []); const clo = useLoad(() => api.booking.closures(), []); const res = useLoad(() => api.booking.resources(), []);
  const [svc, setSvc] = useState<BkService | 'new' | null>(null); const [stf, setStf] = useState<BkStaff | 'new' | null>(null); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  const [slug, setSlug] = useState<string | null>(null); const [on, setOn] = useState<boolean | null>(null); const [cut, setCut] = useState<string | null>(null);
  const [offStaff, setOffStaff] = useState(''); const [offFrom, setOffFrom] = useState(''); const [offTo, setOffTo] = useState(''); const [cDay, setCDay] = useState(''); const [cWhy, setCWhy] = useState(''); const [rName, setRName] = useState('');
  const go = async (f: () => Promise<unknown>, m?: string) => { setErr(null); setOk(null); try { await f(); if (m) setOk(m); svcs.reload(); staff.reload(); off.reload(); clo.reload(); res.reload(); set.reload(); } catch (e) { setErr(errText(e)); } };
  const s = set.data;
  return (
    <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={ok} /> : null}
      {s ? <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Public booking page', ar: 'صفحة الحجز العامة' })}</Text>
        <TextField label={L({ en: 'Page name in the link', ar: 'اسم الصفحة في الرابط' })} value={slug ?? s.slug ?? ''} onChangeText={setSlug} ltr hint={`/book/${slug ?? s.slug ?? ''}`} /><TextField label={L({ en: 'Customers can change a booking until (hours before)', ar: 'يمكن للعميل التغيير حتى (ساعات قبل الموعد)' })} value={cut ?? String(s.cutoff_hours)} onChangeText={setCut} ltr inputMode="numeric" />
        <Checkbox label={L({ en: 'The page is open for bookings', ar: 'الصفحة مفتوحة للحجز' })} checked={on ?? s.enabled} onChange={setOn} />
        <HRow><Button label={L({ en: 'Save page settings', ar: 'حفظ إعدادات الصفحة' })} onPress={() => void go(() => api.booking.saveSetting({ ...s, slug: (slug ?? s.slug ?? '') || null, enabled: on ?? s.enabled, cutoff_hours: Number(cut ?? s.cutoff_hours) }), L({ en: 'Saved.', ar: 'تم الحفظ.' }))} testID="save-page" /></HRow></Card> : null}
      <Card style={{ gap: 8 }}><HRow gap={2} wrap><Text variant="h3" level={2}>{L({ en: 'Services', ar: 'الخدمات' })}</Text><Button size="sm" label={L({ en: 'New service', ar: 'خدمة جديدة' })} onPress={() => setSvc('new')} testID="new-service" /></HRow>
        {(svcs.data ?? []).map((x) => <HRow key={x.id} gap={2} wrap><Text>{x.name_en} · {x.duration_min} {L({ en: 'min', ar: 'د' })} · {money(x.price_fils)}</Text>{!x.active ? <Badge label={L({ en: 'Hidden', ar: 'مخفية' })} /> : null}<Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${x.name_en}`} onPress={() => setSvc(x)} /></HRow>)}</Card>
      <Card style={{ gap: 8 }}><HRow gap={2} wrap><Text variant="h3" level={2}>{L({ en: 'Staff and shifts', ar: 'الموظفون والدوام' })}</Text><Button size="sm" label={L({ en: 'New staff member', ar: 'موظف جديد' })} onPress={() => setStf('new')} testID="new-staff" /></HRow>
        {(staff.data ?? []).map((x) => <HRow key={x.id} gap={2} wrap><Text>{x.name} · {x.shifts.length} {L({ en: 'shifts a week', ar: 'فترات أسبوعيا' })}</Text>{!x.active ? <Badge label={L({ en: 'Inactive', ar: 'غير نشط' })} /> : null}<Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${x.name}`} onPress={() => setStf(x)} /></HRow>)}</Card>
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Time off and closed days', ar: 'الإجازات وأيام الإغلاق' })}</Text>
        {(off.data ?? []).map((o) => <HRow key={o.id} gap={2}><Text>{(staff.data ?? []).find((t) => t.id === o.staff_id)?.name} · {o.from_date} → {o.to_date}</Text><Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'إزالة' })} accessibilityLabel={`${L({ en: 'Remove time off', ar: 'إزالة الإجازة' })} ${o.from_date}`} onPress={() => void go(() => api.booking.deleteTimeOff(o.id))} /></HRow>)}
        <HRow gap={2} wrap><View style={{ width: 180 }}><Select label={L({ en: 'Staff member', ar: 'الموظف' })} value={offStaff} onChange={setOffStaff} placeholder="" options={(staff.data ?? []).map((t) => ({ value: t.id, label: t.name }))} /></View><View style={{ width: 140 }}><TextField label={L({ en: 'From', ar: 'من' })} value={offFrom} onChangeText={setOffFrom} ltr placeholder="2027-01-31" /></View><View style={{ width: 140 }}><TextField label={L({ en: 'To', ar: 'إلى' })} value={offTo} onChangeText={setOffTo} ltr placeholder="2027-02-02" /></View><Button size="sm" label={L({ en: 'Add time off', ar: 'إضافة إجازة' })} disabled={!offStaff || !isDay(offFrom) || !isDay(offTo)} onPress={() => void go(() => api.booking.addTimeOff(offStaff, offFrom, offTo, ''), L({ en: 'Time off added.', ar: 'تمت إضافة الإجازة.' }))} /></HRow>
        {(clo.data ?? []).map((c) => <HRow key={c.id} gap={2}><Text>{c.day} · {c.reason}</Text><Button size="sm" variant="ghost" label={L({ en: 'Reopen', ar: 'إعادة الفتح' })} accessibilityLabel={`${L({ en: 'Reopen', ar: 'إعادة الفتح' })} ${c.day}`} onPress={() => void go(() => api.booking.setClosure(c.day, '', false))} /></HRow>)}
        <HRow gap={2} wrap><View style={{ width: 140 }}><TextField label={L({ en: 'Closed day', ar: 'يوم الإغلاق' })} value={cDay} onChangeText={setCDay} ltr placeholder="2027-01-31" /></View><View style={{ width: 200 }}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={cWhy} onChangeText={setCWhy} /></View><Button size="sm" label={L({ en: 'Close this day', ar: 'إغلاق هذا اليوم' })} disabled={!isDay(cDay)} onPress={() => void go(() => api.booking.setClosure(cDay, cWhy, true), L({ en: 'Day closed.', ar: 'تم إغلاق اليوم.' }))} /></HRow></Card>
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Rooms and equipment', ar: 'الغرف والمعدات' })}</Text>{(res.data ?? []).map((r) => <Text key={r.id}>{r.name} · {r.capacity}</Text>)}
        <HRow gap={2} wrap><View style={{ width: 220 }}><TextField label={L({ en: 'Room or equipment name', ar: 'اسم الغرفة أو المعدة' })} value={rName} onChangeText={setRName} /></View><Button size="sm" label={L({ en: 'Add', ar: 'إضافة' })} disabled={!rName.trim()} onPress={() => void go(async () => { await api.booking.saveResource(null, { name: rName, capacity: 1, active: true }); setRName(''); })} /></HRow></Card>
      {svc ? <ServiceDialog svc={svc === 'new' ? null : svc} rooms={res.data ?? []} onClose={() => setSvc(null)} onChanged={() => { svcs.reload(); staff.reload(); }} /> : null}
      {stf ? <StaffDialog st={stf === 'new' ? null : stf} services={svcs.data ?? []} onClose={() => setStf(null)} onChanged={() => staff.reload()} /> : null}
    </Stack>
  );
}

function ServiceDialog({ svc, rooms, onClose, onChanged }: { svc: BkService | null; rooms: { id: string; name: string }[]; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [name, setName] = useState(svc?.name_en ?? ''); const [ar, setAr] = useState(svc?.name_ar ?? ''); const [dur, setDur] = useState(String(svc?.duration_min ?? 30)); const [after, setAfter] = useState(String(svc?.buffer_after_min ?? 10)); const [price, setPrice] = useState(svc ? String(svc.price_fils / 100) : '');
  const [dk, setDk] = useState<BkService['deposit_kind']>(svc?.deposit_kind ?? 'none'); const [dv, setDv] = useState(svc ? String(svc.deposit_kind === 'fixed' ? svc.deposit_value / 100 : svc.deposit_value) : '0'); const [room, setRoom] = useState(svc?.resource_id ?? ''); const [pubOn, setPubOn] = useState(svc?.is_public ?? true); const [active, setActive] = useState(svc?.active ?? true); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await api.booking.saveService(svc?.id ?? null, { name_en: name, name_ar: ar, description_en: svc?.description_en ?? '', duration_min: Number(dur), buffer_before_min: svc?.buffer_before_min ?? 0, buffer_after_min: Number(after), price_fils: Math.round(Number(price || 0) * 100), deposit_kind: dk, deposit_value: dk === 'fixed' ? Math.round(Number(dv) * 100) : dk === 'percent' ? Number(dv) : 0, min_notice_min: svc?.min_notice_min ?? 60, max_advance_days: svc?.max_advance_days ?? 60, max_per_day: svc?.max_per_day ?? null, resource_id: room || null, is_public: pubOn, active, color: svc?.color ?? '#2f6fb3' }); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  const del = async () => { if (!svc) return; setErr(null); try { await api.booking.deleteService(svc.id); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={svc ? L({ en: 'Edit service', ar: 'تعديل الخدمة' }) : L({ en: 'New service', ar: 'خدمة جديدة' })} size="md" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{svc ? <Button variant="ghost" label={L({ en: 'Delete service', ar: 'حذف الخدمة' })} onPress={() => void del()} /> : null}<Button label={L({ en: 'Save', ar: 'حفظ' })} disabled={!name.trim()} onPress={() => void save()} testID="save-service" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={name} onChangeText={setName} /><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={ar} onChangeText={setAr} />
        <HRow gap={3} wrap><View style={{ flexBasis: 150, flexGrow: 1 }}><TextField label={L({ en: 'Minutes (steps of 5)', ar: 'الدقائق (بخطوات ٥)' })} value={dur} onChangeText={setDur} ltr inputMode="numeric" /></View><View style={{ flexBasis: 150, flexGrow: 1 }}><TextField label={L({ en: 'Clean-up after (min)', ar: 'تجهيز بعد الخدمة (د)' })} value={after} onChangeText={setAfter} ltr inputMode="numeric" /></View><View style={{ flexBasis: 150, flexGrow: 1 }}><TextField label={L({ en: 'Price (AED, before VAT)', ar: 'السعر (درهم، قبل الضريبة)' })} value={price} onChangeText={setPrice} ltr inputMode="decimal" /></View></HRow>
        <HRow gap={3} wrap><View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'Deposit', ar: 'العربون' })} value={dk} onChange={(v) => setDk(v as BkService['deposit_kind'])} options={[{ value: 'none', label: L({ en: 'None', ar: 'بدون' }) }, { value: 'fixed', label: L({ en: 'Fixed amount (AED)', ar: 'مبلغ ثابت (درهم)' }) }, { value: 'percent', label: L({ en: 'Percent of price', ar: 'نسبة من السعر' }) }]} /></View>{dk !== 'none' ? <View style={{ flexBasis: 120 }}><TextField label={dk === 'fixed' ? 'AED' : '%'} value={dv} onChangeText={setDv} ltr inputMode="decimal" /></View> : null}</HRow>
        <Select label={L({ en: 'Needs a room or equipment', ar: 'تحتاج غرفة أو معدة' })} value={room} onChange={setRoom} placeholder={L({ en: 'None', ar: 'لا شيء' })} options={rooms.map((r) => ({ value: r.id, label: r.name }))} />
        <Checkbox label={L({ en: 'Show on the public booking page', ar: 'إظهار في صفحة الحجز العامة' })} checked={pubOn} onChange={setPubOn} /><Checkbox label={L({ en: 'Service is active', ar: 'الخدمة نشطة' })} checked={active} onChange={setActive} /></Stack>
    </Dialog>
  );
}

function StaffDialog({ st, services, onClose, onChanged }: { st: BkStaff | null; services: BkService[]; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [name, setName] = useState(st?.name ?? ''); const [active, setActive] = useState(st?.active ?? true); const [ids, setIds] = useState<string[]>(st?.service_ids ?? []); const [err, setErr] = useState<string | null>(null);
  const init = WD.map((_, i) => { const h = st?.shifts.find((x) => x.weekday === i + 1); return { on: st ? !!h : i < 5, from: fromMin(h?.start_min ?? 540), to: fromMin(h?.end_min ?? 1020) }; }); const [days, setDays] = useState(init);
  const save = async () => { setErr(null); try { const shifts = days.flatMap((d, i) => (d.on ? [{ weekday: i + 1, start_min: toMin(d.from), end_min: toMin(d.to) }] : [])); if (shifts.some((x) => Number.isNaN(x.start_min) || Number.isNaN(x.end_min))) { setErr(L({ en: 'Write times like 09:00.', ar: 'اكتب الأوقات هكذا 09:00.' })); return; } await api.booking.saveStaff(st?.id ?? null, { name, user_id: st?.user_id ?? null, active }, ids, shifts); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={st ? L({ en: 'Edit staff member', ar: 'تعديل الموظف' }) : L({ en: 'New staff member', ar: 'موظف جديد' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} disabled={!name.trim()} onPress={() => void save()} testID="save-staff" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Name', ar: 'الاسم' })} value={name} onChangeText={setName} /><Checkbox label={L({ en: 'Takes bookings', ar: 'يستقبل الحجوزات' })} checked={active} onChange={setActive} />
        <Text variant="h3" level={3}>{L({ en: 'Services they perform', ar: 'الخدمات التي يقدمها' })}</Text>{services.map((s) => <Checkbox key={s.id} label={s.name_en} checked={ids.includes(s.id)} onChange={(v) => setIds(v ? [...ids, s.id] : ids.filter((x) => x !== s.id))} />)}
        <Text variant="h3" level={3}>{L({ en: 'Weekly shifts', ar: 'الدوام الأسبوعي' })}</Text>
        {days.map((d, i) => <HRow key={i} gap={2} wrap><View style={{ width: 130 }}><Checkbox label={L({ en: WD[i]![0], ar: WD[i]![1] })} checked={d.on} onChange={(v) => setDays(days.map((x, j) => (j === i ? { ...x, on: v } : x)))} /></View>
          {d.on ? <><View style={{ width: 100 }}><TextField label={`${L({ en: WD[i]![0], ar: WD[i]![1] })} ${L({ en: 'from', ar: 'من' })}`} value={d.from} onChangeText={(v) => setDays(days.map((x, j) => (j === i ? { ...x, from: v } : x)))} ltr /></View><View style={{ width: 100 }}><TextField label={`${L({ en: WD[i]![0], ar: WD[i]![1] })} ${L({ en: 'to', ar: 'إلى' })}`} value={d.to} onChangeText={(v) => setDays(days.map((x, j) => (j === i ? { ...x, to: v } : x)))} ltr /></View></> : null}</HRow>)}</Stack>
    </Dialog>
  );
}
