import { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { Link, useLocalSearchParams } from 'expo-router';
import { addDays, dubaiDay } from '@/core/booking';
import { api, type BkPublicBooking, type BkPublicCatalog } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Stack, Text, TextField, useTheme } from '@/ui';
import { useErrorText } from '../common';

export const hhmm = (iso: string) => new Date(Date.parse(iso) + 4 * 3600000).toISOString().slice(11, 16);
export const Shell = ({ children, title }: { children: React.ReactNode; title: string }) => {
  const { c } = useTheme(); useEffect(() => { if (Platform.OS === 'web') document.title = title; }, [title]);
  return <ScrollView style={{ flex: 1, backgroundColor: c['surface-2'] }} contentContainerStyle={{ alignItems: 'center', padding: 20 }}><View style={{ width: '100%', maxWidth: 640, gap: 16 }}>{children}</View></ScrollView>;
};
function BookingCard({ b }: { b: BkPublicBooking }) {
  const { L, dateTime, money } = useI18n();
  return (
    <Card style={{ gap: 6 }}><Text variant="h2" level={2}>{L({ en: b.service, ar: b.service_ar || b.service })}</Text><Text>{dateTime(b.starts_at)}</Text><Text tone="text-muted">{b.company} · {b.number}</Text>
      <Text>{money(b.price_fils)}{b.deposit_fils > 0 ? ` · ${L({ en: 'deposit', ar: 'عربون' })} ${money(b.deposit_fils)}` : ''}</Text><Badge tone={b.status === 'confirmed' ? 'success' : 'neutral'} label={b.status === 'confirmed' ? L({ en: 'Confirmed', ar: 'مؤكد' }) : b.status === 'cancelled' ? L({ en: 'Cancelled', ar: 'ملغى' }) : b.status} /></Card>
  );
}

/** The public booking page: pick a service and a time, give your details, done. No account. */
export function PublicBooking() {
  const { L, dateTime, money } = useI18n(); const errText = useErrorText(); const slug = String(useLocalSearchParams<{ slug: string }>().slug ?? '');
  const [cat, setCat] = useState<BkPublicCatalog | null>(null); const [missing, setMissing] = useState(false); const [svc, setSvc] = useState<string | null>(null); const [from, setFrom] = useState(dubaiDay(new Date())); const [times, setTimes] = useState<string[] | null>(null);
  const [pick, setPick] = useState<string | null>(null); const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [email, setEmail] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState<BkPublicBooking | null>(null); const [waited, setWaited] = useState(false);
  useEffect(() => { api.booking.catalog(slug).then(setCat).catch(() => setMissing(true)); }, [slug]);
  useEffect(() => { if (!svc) return; setTimes(null); setPick(null); api.booking.publicSlots(slug, svc, from, addDays(from, 6)).then(setTimes).catch((e) => setErr(errText(e))); }, [svc, from, slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = useMemo(() => { const m = new Map<string, string[]>(); (times ?? []).forEach((t) => { const d = dubaiDay(t); m.set(d, [...(m.get(d) ?? []), t]); }); return [...m.entries()]; }, [times]);
  const title = cat ? L({ en: cat.title_en || cat.company, ar: cat.title_ar || cat.company }) : L({ en: 'Book', ar: 'احجز' });
  const go = async (f: () => Promise<void>) => { setBusy(true); setErr(null); try { await f(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  if (missing) return <Shell title={title}><Banner tone="warning" title={L({ en: 'This booking page is not available', ar: 'صفحة الحجز هذه غير متاحة' })} body={L({ en: 'Check the link you were sent.', ar: 'تحقق من الرابط الذي وصلك.' })} /></Shell>;
  if (!cat) return <Shell title={title}><Text>…</Text></Shell>;
  if (done) return <Shell title={title}><Banner tone="success" title={L({ en: 'You are booked', ar: 'تم حجزك' })} body={L({ en: 'Save the link below to change or cancel your booking.', ar: 'احفظ الرابط أدناه لتغيير الحجز أو إلغائه.' })} /><BookingCard b={done} /><Link href={`/book/manage/${done.token}` as never}><Text tone="accent" testID="manage-link">{L({ en: 'Change or cancel this booking', ar: 'تغيير الحجز أو إلغاؤه' })}</Text></Link></Shell>;
  const s = cat.services.find((x) => x.id === svc);
  return (
    <Shell title={title}>
      <Text variant="h1" level={1}>{title}</Text><Text tone="text-muted">{cat.company}</Text>{err ? <Banner tone="danger" body={err} /> : null}
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: '1. Choose a service', ar: '١. اختر الخدمة' })}</Text>
        {cat.services.length === 0 ? <Text tone="text-muted">{L({ en: 'No services are open for booking.', ar: 'لا توجد خدمات متاحة للحجز.' })}</Text> : cat.services.map((x) => (
          <Button key={x.id} variant={svc === x.id ? 'primary' : 'secondary'} label={`${L({ en: x.name_en, ar: x.name_ar || x.name_en })} · ${x.duration_min} ${L({ en: 'min', ar: 'د' })} · ${money(x.price_fils)}`} onPress={() => { setSvc(x.id); setErr(null); }} />))}</Card>
      {s ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: '2. Choose a time', ar: '٢. اختر الوقت' })}</Text>
        <TextField label={L({ en: 'Show times from', ar: 'عرض الأوقات من' })} value={from} onChangeText={(v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && setFrom(v)} ltr placeholder="2027-01-31" />
        {times === null ? <Text tone="text-muted">…</Text> : days.length === 0 ? <Stack gap={2}><Text tone="text-muted">{L({ en: 'No free times this week.', ar: 'لا أوقات متاحة هذا الأسبوع.' })}</Text>
          {waited ? <Banner tone="success" body={L({ en: 'You are on the waiting list. We will message you if a time opens.', ar: 'أنت على قائمة الانتظار. سنراسلك إذا توفر وقت.' })} /> : <Button variant="secondary" label={L({ en: 'Join the waiting list', ar: 'انضم إلى قائمة الانتظار' })} disabled={!name.trim() || (!phone.trim() && !email.trim())} onPress={() => void go(async () => { await api.booking.joinWaitlist(slug, { service_id: s.id, customer_name: name, customer_phone: phone, customer_email: email, from_date: from, to_date: addDays(from, 6) }); setWaited(true); })} testID="join-wait" />}
          <Text variant="caption" tone="text-muted">{L({ en: 'Fill in your details below first.', ar: 'املأ بياناتك أدناه أولا.' })}</Text></Stack>
          : days.map(([d, ts]) => <Stack key={d} gap={1}><Text weight="600">{d}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{ts.map((t) => <Button key={t} size="sm" variant={pick === t ? 'primary' : 'secondary'} label={hhmm(t)} accessibilityLabel={`${d} ${hhmm(t)}`} onPress={() => setPick(t)} />)}</View></Stack>)}</Card> : null}
      {s ? <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: '3. Your details', ar: '٣. بياناتك' })}</Text>
        <TextField label={L({ en: 'Full name', ar: 'الاسم الكامل' })} value={name} onChangeText={setName} /><TextField label={L({ en: 'Mobile number', ar: 'رقم الجوال' })} value={phone} onChangeText={setPhone} ltr inputMode="tel" /><TextField label={L({ en: 'Email (for your confirmation)', ar: 'البريد الإلكتروني (للتأكيد)' })} value={email} onChangeText={setEmail} ltr inputMode="email" />
        {pick ? <Text>{L({ en: 'Selected', ar: 'المحدد' })}: {dateTime(pick)}</Text> : null}
        <Button label={L({ en: 'Confirm booking', ar: 'تأكيد الحجز' })} disabled={!pick || !name.trim() || (!phone.trim() && !email.trim())} loading={busy} onPress={() => void go(async () => setDone(await api.booking.publicCreate(slug, { service_id: s.id, starts_at: pick!, customer_name: name, customer_phone: phone, customer_email: email, idempotency_key: `${slug}-${pick}-${phone || email}` })))} testID="confirm-booking" />
        <Text variant="caption" tone="text-muted">{L({ en: 'We use your details only to manage this booking.', ar: 'نستخدم بياناتك لإدارة هذا الحجز فقط.' })}</Text></Card> : null}
    </Shell>
  );
}

/** The customer's private link: see, move or cancel a booking. */
export function ManageBooking() {
  const { L } = useI18n(); const errText = useErrorText(); const token = String(useLocalSearchParams<{ token: string }>().token ?? '');
  const [b, setB] = useState<BkPublicBooking | null>(null); const [missing, setMissing] = useState(false); const [err, setErr] = useState<string | null>(null); const [moving, setMoving] = useState(false); const [from, setFrom] = useState(dubaiDay(new Date())); const [times, setTimes] = useState<string[]>([]); const [ok, setOk] = useState<string | null>(null);
  const load = () => api.booking.publicView(token).then(setB).catch(() => setMissing(true));
  useEffect(() => { void load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async (f: () => Promise<unknown>, msg: string) => { setErr(null); setOk(null); try { await f(); setOk(msg); setMoving(false); await load(); } catch (e) { setErr(errText(e)); } };
  const title = L({ en: 'Your booking', ar: 'حجزك' });
  return (
    <Shell title={title}>
      {missing ? <Banner tone="warning" title={L({ en: 'We could not find this booking', ar: 'لم نجد هذا الحجز' })} body={L({ en: 'Check the link you were sent.', ar: 'تحقق من الرابط الذي وصلك.' })} /> : !b ? <Text>…</Text> : (
        <Stack gap={3}><Text variant="h1" level={1}>{title}</Text>{err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={ok} /> : null}<BookingCard b={b} />
          {b.status === 'confirmed' && !b.can_change ? <Banner tone="info" body={L({ en: 'It is too close to the appointment to change it online. Please call us.', ar: 'الموعد قريب جدا للتغيير عبر الإنترنت. يرجى الاتصال بنا.' })} /> : null}
          {b.can_change ? <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}><Button variant="secondary" label={L({ en: 'Change the time', ar: 'تغيير الوقت' })} onPress={() => setMoving(true)} testID="move-booking" /><Button variant="secondary" label={L({ en: 'Cancel booking', ar: 'إلغاء الحجز' })} onPress={() => void go(() => api.booking.publicCancel(token), L({ en: 'Your booking is cancelled.', ar: 'تم إلغاء حجزك.' }))} testID="cancel-booking" /></View> : null}
          {moving ? <Card style={{ gap: 8 }}><TextField label={L({ en: 'Show times from', ar: 'عرض الأوقات من' })} value={from} onChangeText={setFrom} ltr placeholder="2027-01-31" />
            <Button size="sm" variant="ghost" label={L({ en: 'Find times', ar: 'ابحث عن أوقات' })} onPress={() => void api.booking.manageSlots(token, from, addDays(from, 6)).then(setTimes).catch((e) => setErr(errText(e)))} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{times.map((t) => <Button key={t} size="sm" variant="secondary" label={`${dubaiDay(t)} ${hhmm(t)}`} onPress={() => void go(() => api.booking.publicReschedule(token, t), L({ en: 'Your booking was moved.', ar: 'تم نقل حجزك.' }))} />)}</View></Card> : null}
        </Stack>)}
    </Shell>
  );
}
/** A waitlist offer: first to tap gets the time. */
export function OfferPage() {
  const { L, dateTime } = useI18n(); const errText = useErrorText(); const token = String(useLocalSearchParams<{ token: string }>().token ?? '');
  const [o, setO] = useState<Awaited<ReturnType<typeof api.booking.offerView>> | null>(null); const [missing, setMissing] = useState(false); const [err, setErr] = useState<string | null>(null); const [got, setGot] = useState<BkPublicBooking | null>(null);
  useEffect(() => { api.booking.offerView(token).then(setO).catch(() => setMissing(true)); }, [token]);
  const title = L({ en: 'A time is free', ar: 'توفر وقت' });
  return (
    <Shell title={title}>
      {missing ? <Banner tone="warning" title={L({ en: 'We could not find this offer', ar: 'لم نجد هذا العرض' })} body="" /> : !o ? <Text>…</Text> : got ? <Stack gap={3}><Banner tone="success" title={L({ en: 'It is yours', ar: 'الموعد لك' })} body="" /><BookingCard b={got} /><Link href={`/book/manage/${got.token}` as never}><Text tone="accent">{L({ en: 'Change or cancel this booking', ar: 'تغيير الحجز أو إلغاؤه' })}</Text></Link></Stack> : (
        <Stack gap={3}><Text variant="h1" level={1}>{title}</Text>{err ? <Banner tone="danger" body={err} /> : null}<Card style={{ gap: 6 }}><Text variant="h2" level={2}>{o.service}</Text><Text>{dateTime(o.starts_at)}</Text><Text tone="text-muted">{o.company}</Text></Card>
          {o.status === 'offered' ? <Button label={L({ en: 'Book now', ar: 'احجز الآن' })} onPress={() => void api.booking.offerAccept(token).then(setGot).catch((e) => setErr(errText(e)))} testID="accept-offer" /> : <Banner tone="info" body={L({ en: 'This time is no longer available.', ar: 'هذا الوقت لم يعد متاحا.' })} />}</Stack>)}
    </Shell>
  );
}
