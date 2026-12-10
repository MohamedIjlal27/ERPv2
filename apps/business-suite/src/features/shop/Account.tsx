import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import { EMIRATES, EMIRATE_LABEL, type Emirate } from '@/core/commerce';
import { shop, type CustomerAddress, type CustomerOrder, type CustomerProfile } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, DataTable, Dialog, EmptyState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { useErrorText, useLoad } from '../common';
import { OSTATUS } from './Back1';
import { SHOP_SLUG, StorePage } from './Store';

type Tab = 'orders' | 'details' | 'addresses' | 'privacy';

/** the signed-in shopper, kept up to date for the header and checkout */
export function useShopper() {
  const account = shop.account; const [me, setMe] = useState<CustomerProfile | null>(null); const [ready, setReady] = useState(!account);
  useEffect(() => { let alive = true; void account?.restore().then((p) => { if (alive) { setMe(p); setReady(true); } }).catch(() => { if (alive) setReady(true); }); return () => { alive = false; }; }, [account]);
  return { account, me, ready, setMe };
}

export function StoreAccount() {
  const { L } = useI18n(); const { account, me, ready, setMe } = useShopper(); const title = L({ en: 'Your account', ar: 'حسابك' });
  if (!account) return <StorePage title={title} narrow><EmptyState title={L({ en: 'Accounts are not available here', ar: 'الحسابات غير متاحة هنا' })} /></StorePage>;
  if (!ready) return <StorePage title={title} narrow><Text tone="text-muted">…</Text></StorePage>;
  return me ? <Signed me={me} onChange={setMe} /> : <SignIn onDone={setMe} />;
}

function SignIn({ onDone }: { onDone: (p: CustomerProfile) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const account = shop.account!; const [email, setEmail] = useState(''); const [code, setCode] = useState(''); const [sent, setSent] = useState(false); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const send = async () => { setErr(null); setBusy(true); try { await account.requestCode(SHOP_SLUG, email); setSent(true); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const verify = async () => { setErr(null); setBusy(true); try { onDone(await account.verifyCode(SHOP_SLUG, email, code)); if (typeof window !== 'undefined') window.dispatchEvent(new Event('bs:shopper')); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  return (
    <StorePage title={L({ en: 'Sign in or create an account', ar: 'تسجيل الدخول أو إنشاء حساب' })} narrow>
      <Card style={{ gap: 10 }}>
        <Text tone="text-muted">{L({ en: 'Enter your email and we send you a one-time code. There is no password. If this is your first time, the code creates your account, and any past orders with this email appear in it.', ar: 'أدخل بريدك فنرسل لك رمزًا لمرة واحدة. لا توجد كلمة مرور. إن كانت أول مرة فالرمز ينشئ حسابك وتظهر فيه أي طلبات سابقة بهذا البريد.' })}</Text>
        {err ? <Banner tone="danger" body={err} /> : null}
        <TextField label={L({ en: 'Email', ar: 'البريد الإلكتروني' })} value={email} onChangeText={setEmail} ltr inputMode="email" readOnly={sent} />
        {sent ? <><Text tone="text-muted">{L({ en: 'We sent a code to your email. It works for 10 minutes.', ar: 'أرسلنا رمزًا إلى بريدك. يعمل 10 دقائق.' })}</Text>
          <TextField label={L({ en: 'Code from the email', ar: 'الرمز من البريد' })} value={code} onChangeText={setCode} ltr inputMode="numeric" />
          <Button label={L({ en: 'Sign in', ar: 'دخول' })} full loading={busy} disabled={code.trim().length < 6} onPress={verify} testID="customer-verify" />
          <Button variant="ghost" label={L({ en: 'Use a different email', ar: 'استخدم بريدًا آخر' })} onPress={() => { setSent(false); setCode(''); }} /></>
          : <Button label={L({ en: 'Send me a code', ar: 'أرسل لي رمزًا' })} full loading={busy} disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())} onPress={send} testID="customer-send" />}
      </Card>
    </StorePage>
  );
}

function Signed({ me, onChange }: { me: CustomerProfile; onChange: (p: CustomerProfile | null) => void }) {
  const { L } = useI18n(); const account = shop.account!; const [tab, setTab] = useState<Tab>('orders'); const title = L({ en: 'Your account', ar: 'حسابك' });
  return (
    <StorePage title={title}>
      <HRow justify="space-between" wrap gap={2}><Text>{me.name} · <Text tone="text-muted" style={{ writingDirection: 'ltr' }}>{me.email}</Text></Text><Button size="sm" variant="secondary" label={L({ en: 'Sign out', ar: 'خروج' })} onPress={async () => { await account.signOut(); onChange(null); if (typeof window !== 'undefined') window.dispatchEvent(new Event('bs:shopper')); }} testID="customer-signout" /></HRow>
      <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'orders', label: L({ en: 'Orders', ar: 'الطلبات' }) }, { value: 'details', label: L({ en: 'My details', ar: 'بياناتي' }) }, { value: 'addresses', label: L({ en: 'Addresses', ar: 'العناوين' }) }, { value: 'privacy', label: L({ en: 'Privacy', ar: 'الخصوصية' }) }]} />
      {tab === 'orders' ? <Orders /> : tab === 'details' ? <Details me={me} onChange={onChange} /> : tab === 'addresses' ? <Addresses /> : <Privacy onChange={onChange} />}
    </StorePage>
  );
}

function Orders() {
  const { L, dateTime } = useI18n(); const account = shop.account!; const list = useLoad(() => account.orders(), []); const [open, setOpen] = useState<CustomerOrder | null>(null); const lines = useLoad(() => (open ? account.orderLines(open.id) : Promise.resolve([])), [open?.id]);
  return (
    <Stack gap={3}>
      <DataTable caption={L({ en: 'Your orders', ar: 'طلباتك' })} rows={list.data ?? []} rowKey={(o) => o.id} loading={list.loading} onRowPress={setOpen} rowLabel={(o) => o.number} empty={L({ en: 'No orders yet.', ar: 'لا توجد طلبات بعد.' })} columns={[
        { key: 'n', label: L({ en: 'Order', ar: 'الطلب' }), primary: true, render: (o) => <Text weight="600" style={{ writingDirection: 'ltr' }}>{o.number}</Text> }, { key: 'd', label: L({ en: 'Placed', ar: 'التاريخ' }), hideOnPhone: true, render: (o) => <Text>{dateTime(o.placed_at)}</Text> },
        { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (o) => { const st = o.status === 'paid' && o.payment_status === 'cod_pending' ? { l: { en: 'Confirmed (pay on delivery)', ar: 'مؤكد (الدفع عند الاستلام)' }, tone: 'info' as const } : OSTATUS[o.status as keyof typeof OSTATUS]; return st ? <Badge tone={st.tone} label={L(st.l)} /> : <Badge label={o.status} />; } }, { key: 't', label: L({ en: 'Total', ar: 'الإجمالي' }), align: 'end', render: (o) => <Amount fils={o.total_fils} /> }]} />
      {open ? <Dialog title={open.number} size="sm" onClose={() => setOpen(null)} footer={<Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={() => setOpen(null)} />}>
        {(lines.data ?? []).map((l) => <HRow key={l.sku} justify="space-between" gap={2}><Text style={{ flexShrink: 1 }}>{l.qty} × {l.name_en}</Text><Amount fils={l.line_net_fils} /></HRow>)}
        {open.tracking ? <Text>{L({ en: 'Tracking', ar: 'التتبع' })}: <Text style={{ writingDirection: 'ltr' }}>{open.carrier ?? ''} {open.tracking}</Text></Text> : null}
        <HRow justify="space-between"><Text variant="h3" level={3}>{L({ en: 'Total (with VAT)', ar: 'الإجمالي (شامل الضريبة)' })}</Text><Amount fils={open.total_fils} variant="h3" /></HRow>
        {open.refunded_fils ? <Text tone="text-muted">{L({ en: 'Refunded so far', ar: 'المسترد حتى الآن' })}: <Amount fils={open.refunded_fils} /></Text> : null}
      </Dialog> : null}
    </Stack>
  );
}

function Details({ me, onChange }: { me: CustomerProfile; onChange: (p: CustomerProfile | null) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const account = shop.account!; const [v, setV] = useState({ name: me.name, phone: me.phone, consent: me.marketing_consent }); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState(false);
  const save = async () => { setErr(null); setOk(false); try { await account.saveProfile({ name: v.name, phone: v.phone, marketing_consent: v.consent }); onChange(await account.profile()); setOk(true); } catch (e) { setErr(errText(e)); } };
  return (
    <Card style={{ gap: 10 }}>
      {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={L({ en: 'Saved.', ar: 'تم الحفظ.' })} /> : null}
      <TextField label={L({ en: 'Full name', ar: 'الاسم الكامل' })} value={v.name} onChangeText={(x) => setV({ ...v, name: x })} required /><TextField label={L({ en: 'Email (to change it, create a new account)', ar: 'البريد (لتغييره أنشئ حسابًا جديدًا)' })} value={me.email} onChangeText={() => undefined} ltr readOnly />
      <TextField label={L({ en: 'Phone', ar: 'الهاتف' })} value={v.phone} onChangeText={(x) => setV({ ...v, phone: x })} ltr inputMode="tel" /><Checkbox label={L({ en: 'Send me offers by email', ar: 'أرسلوا لي العروض بالبريد' })} checked={v.consent} onChange={(x) => setV({ ...v, consent: x })} />
      <Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={save} disabled={!v.name.trim()} testID="customer-save" />
    </Card>
  );
}

function Addresses() {
  const { L } = useI18n(); const errText = useErrorText(); const account = shop.account!; const list = useLoad(() => account.addresses(), []); const [edit, setEdit] = useState<CustomerAddress | 'new' | null>(null); const [err, setErr] = useState<string | null>(null);
  const [v, setV] = useState({ label: '', emirate: 'dubai', area: '', line1: '', phone: '', is_default: false });
  const open = (a: CustomerAddress | 'new') => { setEdit(a); setErr(null); setV(a === 'new' ? { label: '', emirate: 'dubai', area: '', line1: '', phone: '', is_default: false } : { label: a.label, emirate: a.emirate, area: a.area, line1: a.line1, phone: a.phone, is_default: a.is_default }); };
  const save = async () => { setErr(null); try { await account.saveAddress(edit === 'new' || !edit ? null : edit.id, v); setEdit(null); list.reload(); } catch (e) { setErr(errText(e)); } };
  const del = async () => { if (!edit || edit === 'new') return; try { await account.deleteAddress(edit.id); setEdit(null); list.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Stack gap={3}>
      <HRow justify="flex-end"><Button label={L({ en: 'Add an address', ar: 'إضافة عنوان' })} onPress={() => open('new')} testID="add-address" /></HRow>
      {(list.data ?? []).length ? (list.data ?? []).map((a) => <Card key={a.id} style={{ gap: 4 }}><HRow justify="space-between" wrap gap={2}><Text weight="600">{a.label || L({ en: 'Address', ar: 'عنوان' })} {a.is_default ? <Badge tone="success" label={L({ en: 'Default', ar: 'افتراضي' })} /> : null}</Text><Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit address', ar: 'تعديل العنوان' })} ${a.label || a.line1}`} onPress={() => open(a)} /></HRow><Text>{a.line1}{a.area ? `, ${a.area}` : ''}, {L(EMIRATE_LABEL[a.emirate as Emirate] ?? { en: a.emirate, ar: a.emirate })}</Text></Card>)
        : <Text tone="text-muted">{L({ en: 'No saved addresses. They fill in checkout for you.', ar: 'لا توجد عناوين محفوظة. تُملأ تلقائيًا عند الشراء.' })}</Text>}
      {edit ? <Dialog title={edit === 'new' ? L({ en: 'New address', ar: 'عنوان جديد' }) : L({ en: 'Edit address', ar: 'تعديل العنوان' })} size="sm" onClose={() => setEdit(null)} footer={<>{edit !== 'new' ? <Button variant="danger" label={L({ en: 'Delete', ar: 'حذف' })} onPress={del} /> : null}<Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setEdit(null)} /><Button label={L({ en: 'Save address', ar: 'حفظ العنوان' })} onPress={save} disabled={!v.line1.trim()} testID="save-address" /></>}>
        {err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Name for this address (Home, Work)', ar: 'اسم العنوان (المنزل، العمل)' })} value={v.label} onChangeText={(x) => setV({ ...v, label: x })} />
        <Select label={L({ en: 'Emirate', ar: 'الإمارة' })} value={v.emirate} onChange={(x) => setV({ ...v, emirate: x })} options={EMIRATES.map((e) => ({ value: e, label: L(EMIRATE_LABEL[e]) }))} /><TextField label={L({ en: 'Area', ar: 'المنطقة' })} value={v.area} onChangeText={(x) => setV({ ...v, area: x })} />
        <TextField label={L({ en: 'Street, building, flat', ar: 'الشارع والمبنى والشقة' })} value={v.line1} onChangeText={(x) => setV({ ...v, line1: x })} required /><TextField label={L({ en: 'Phone for the courier (optional)', ar: 'هاتف المندوب (اختياري)' })} value={v.phone} onChangeText={(x) => setV({ ...v, phone: x })} ltr />
        <Checkbox label={L({ en: 'Use as my default address', ar: 'اجعله عنواني الافتراضي' })} checked={v.is_default} onChange={(x) => setV({ ...v, is_default: x })} /></Dialog> : null}
    </Stack>
  );
}

function Privacy({ onChange }: { onChange: (p: CustomerProfile | null) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const account = shop.account!; const [confirm, setConfirm] = useState(false); const [err, setErr] = useState<string | null>(null);
  const erase = async () => { setErr(null); try { await account.erase(); onChange(null); } catch (e) { setErr(errText(e)); setConfirm(false); } };
  return (
    <Card style={{ gap: 10 }}>
      <Text variant="h3" level={2}>{L({ en: 'Delete my account', ar: 'حذف حسابي' })}</Text>
      <Text tone="text-muted">{L({ en: 'This removes your name, email, phone, saved addresses and delivery details from our records. We keep the amounts of past orders for our accounts, without your details. You cannot do this while an order is on its way.', ar: 'يزيل هذا اسمك وبريدك وهاتفك وعناوينك وتفاصيل التوصيل من سجلاتنا. نحتفظ بمبالغ الطلبات السابقة لحساباتنا دون بياناتك. لا يمكن ذلك أثناء وجود طلب قيد التنفيذ.' })}</Text>
      {err ? <Banner tone="danger" body={err} /> : null}<View><Button variant="danger" label={L({ en: 'Delete my account…', ar: 'حذف حسابي…' })} onPress={() => setConfirm(true)} testID="customer-erase" /></View>
      {confirm ? <Dialog title={L({ en: 'Delete your account?', ar: 'حذف حسابك؟' })} size="sm" onClose={() => setConfirm(false)} footer={<><Button variant="ghost" label={L({ en: 'Keep my account', ar: 'إبقاء حسابي' })} onPress={() => setConfirm(false)} /><Button variant="danger" label={L({ en: 'Delete it', ar: 'احذفه' })} onPress={erase} testID="customer-erase-confirm" /></>}><Text>{L({ en: 'This cannot be undone.', ar: 'لا يمكن التراجع.' })}</Text></Dialog> : null}
    </Card>
  );
}
void Link;
