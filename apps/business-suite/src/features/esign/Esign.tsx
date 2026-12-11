import { useState } from 'react';
import { Platform, View } from 'react-native';
import { esign, type EsignRequest } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Banner, Button, Card, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const ST: Record<'pending' | 'signed' | 'declined' | 'cancelled' | 'expired', { l: Pair; tone: 'neutral' | 'info' | 'success' | 'danger' }> = { pending: { l: { en: 'Waiting', ar: 'بالانتظار' }, tone: 'info' }, signed: { l: { en: 'Signed', ar: 'موقّع' }, tone: 'success' }, declined: { l: { en: 'Declined', ar: 'مرفوض' }, tone: 'danger' }, cancelled: { l: { en: 'Cancelled', ar: 'ملغى' }, tone: 'neutral' }, expired: { l: { en: 'Expired', ar: 'منتهٍ' }, tone: 'neutral' } };
const stat = (r: EsignRequest): keyof typeof ST => (r.expired ? 'expired' : r.status);
const linkOf = (r: EsignRequest) => `${Platform.OS === 'web' ? window.location.origin : ''}/sign/${r.token}`;

export function Esign() {
  const { L, dateTime } = useI18n(); const title = L({ en: 'E-signature', ar: 'التوقيع الإلكتروني' }); const me = useLoad(() => esign.me(), []); const list = useLoad(() => esign.requests().catch(() => [] as EsignRequest[]), []);
  const [open, setOpen] = useState<EsignRequest | 'new' | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'Ask for a signature', ar: 'طلب توقيع' })} onPress={() => setOpen('new')} testID="new-sign" /> : undefined}>
      <Banner tone="info" body={L({ en: 'A simple electronic signature: the signer opens a private link, reads the text, types their name and agrees. Whether it is enough for a given contract is a question for your lawyer.', ar: 'توقيع إلكتروني بسيط: يفتح الموقّع رابطا خاصا ويقرأ النص ويكتب اسمه ويوافق. وكفايته لعقد معين سؤال لمحاميك.' })} />
      <DataTable caption={title} rows={list.data ?? []} rowKey={(r) => r.id} loading={list.loading} onRowPress={setOpen} rowLabel={(r) => `${L({ en: 'Open request', ar: 'فتح الطلب' })} ${r.title}`} empty={<EmptyState title={L({ en: 'No requests yet', ar: 'لا توجد طلبات بعد' })} />}
        columns={[{ key: 't', label: L({ en: 'Document', ar: 'المستند' }), primary: true, render: (r) => <Text weight="600">{r.title}</Text> }, { key: 'p', label: L({ en: 'Signer', ar: 'الموقّع' }), render: (r) => <Text>{r.signer_name}</Text> }, { key: 'd', label: L({ en: 'Sent', ar: 'أُرسل' }), render: (r) => <Text>{dateTime(r.created_at)}</Text> },
          { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (r) => <Badge tone={ST[stat(r)].tone} label={L(ST[stat(r)].l)} /> }]} />
      {open ? <Dlg r={open === 'new' ? null : open} canCreate={!!me.data?.canCreate} onClose={() => setOpen(null)} onChanged={() => list.reload()} /> : null}
    </Page>
  );
}

function Dlg({ r, canCreate, onClose, onChanged }: { r: EsignRequest | null; canCreate: boolean; onClose: () => void; onChanged: () => void }) {
  const { L, dateTime } = useI18n(); const errText = useErrorText(); const quotes = useLoad(() => esign.quotes().catch(() => []), []);
  const [kind, setKind] = useState<'document' | 'quote'>('document'); const [quote, setQuote] = useState(''); const [t, setT] = useState(''); const [body, setBody] = useState(''); const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [days, setDays] = useState('14');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [made, setMade] = useState<EsignRequest | null>(null); const [copied, setCopied] = useState(false);
  const go = async (f: () => Promise<unknown>, close = true) => { setBusy(true); setErr(null); try { await f(); onChanged(); if (close) onClose(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const create = () => go(async () => { const id = await esign.create({ kind, quote_id: quote || undefined, title: t, body, signer_name: name, signer_email: email, days: Number(days) }); setMade((await esign.requests()).find((x) => x.id === id) ?? null); }, false);
  const shown = r ?? made; const copy = async (x: EsignRequest) => { try { await navigator.clipboard.writeText(linkOf(x)); setCopied(true); } catch { /* the link is on screen to copy by hand */ } };
  return (
    <Dialog title={shown ? shown.title : L({ en: 'Ask for a signature', ar: 'طلب توقيع' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
      {shown && shown.status === 'pending' && !shown.expired && canCreate ? <Button variant="ghost" label={L({ en: 'Cancel request', ar: 'إلغاء الطلب' })} onPress={() => void go(() => esign.cancel(shown.id))} /> : null}
      {!shown ? <Button label={L({ en: 'Create the link', ar: 'إنشاء الرابط' })} loading={busy} disabled={!name.trim() || !email.trim() || (kind === 'quote' ? !quote : !t.trim() || !body.trim())} onPress={() => void create()} testID="create-sign" /> : null}</>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        {shown ? <>
          <HRow gap={2} wrap><Badge tone={ST[stat(shown)].tone} label={L(ST[stat(shown)].l)} /><Text>{shown.signer_name} · {shown.signer_email}</Text></HRow>
          {shown.status === 'signed' ? <Banner tone="success" body={`${shown.signed_name ?? ''} · ${shown.signed_at ? dateTime(shown.signed_at) : ''}`} /> : null}{shown.decline_reason ? <Banner tone="warning" body={shown.decline_reason} /> : null}
          {shown.status === 'pending' ? <Card style={{ gap: 6 }}><Text weight="600">{L({ en: 'Private link for the signer (send it by email or chat)', ar: 'الرابط الخاص بالموقّع (أرسله بالبريد أو المحادثة)' })}</Text><Text selectable style={{ writingDirection: 'ltr' }} testID="sign-link">{linkOf(shown)}</Text><View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" label={copied ? L({ en: 'Copied', ar: 'تم النسخ' }) : L({ en: 'Copy link', ar: 'نسخ الرابط' })} onPress={() => void copy(shown)} /></View><Text variant="caption" tone="text-muted">{L({ en: 'Valid until', ar: 'صالح حتى' })} {dateTime(shown.expires_at)}</Text></Card> : null}
          <Card style={{ gap: 4 }}><Text>{shown.body}</Text><Text variant="caption" tone="text-muted" style={{ writingDirection: 'ltr' }}>SHA-256 {shown.body_sha256}</Text></Card></> : <>
          <Select label={L({ en: 'What to sign', ar: 'ما المطلوب توقيعه' })} value={kind} onChange={(v) => setKind(v as 'document' | 'quote')} options={[{ value: 'document', label: L({ en: 'A text document', ar: 'مستند نصي' }) }, { value: 'quote', label: L({ en: 'A quote from CRM', ar: 'عرض سعر من العملاء' }) }]} />
          {kind === 'quote' ? <Select label={L({ en: 'Quote', ar: 'عرض السعر' })} value={quote} onChange={setQuote} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={(quotes.data ?? []).map((q) => ({ value: q.id, label: `${q.number} · ${q.account_name}` }))} /> : <><TextField label={L({ en: 'Title', ar: 'العنوان' })} value={t} onChangeText={setT} /><TextField label={L({ en: 'Text to be signed', ar: 'النص المطلوب توقيعه' })} value={body} onChangeText={setBody} multiline /></>}
          <HRow gap={3} wrap><View style={{ flex: 1, minWidth: 180 }}><TextField label={L({ en: 'Signer full name', ar: 'الاسم الكامل للموقّع' })} value={name} onChangeText={setName} /></View><View style={{ flex: 1, minWidth: 200 }}><TextField label={L({ en: 'Signer email', ar: 'بريد الموقّع' })} value={email} onChangeText={setEmail} ltr inputMode="email" /></View><View style={{ width: 110 }}><TextField label={L({ en: 'Valid days', ar: 'أيام الصلاحية' })} value={days} onChangeText={setDays} ltr inputMode="numeric" /></View></HRow></>}
      </Stack>
    </Dialog>
  );
}
