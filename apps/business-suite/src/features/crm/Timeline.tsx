import { useState } from 'react';
import { isOffline } from '@/core/outbox';
import { outbox } from '../offline';
import { View } from 'react-native';
import { CalendarClock, Mail, MessageSquare, Phone, StickyNote, Workflow } from 'lucide-react-native';
import { addDays, dubaiDate } from '@kit/dates';
import { api, extras, type Row } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField, useTheme } from '@/ui';
import { useErrorText, useLoad, useLookups } from '../common';
import { KINDS, label as optLabel } from './config';
import { useSession } from '../session';

type Rel = 'lead' | 'account' | 'contact' | 'opportunity' | 'quote';
const ICON = { call: Phone, meeting: CalendarClock, email: Mail, task: StickyNote } as const;
const key = () => `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function ActivityDialog({ type, id, initialKind = 'call', onClose, onDone }: { type: Rel; id: string; initialKind?: string; onClose: () => void; onDone: () => void }) {
  const { L } = useI18n(); const errText = useErrorText();
  const [kind, setKind] = useState(initialKind); const [subject, setSubject] = useState(''); const [due, setDue] = useState(''); const [done, setDone] = useState(initialKind !== 'task'); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [k] = useState(key);
  const save = async () => {
    if (!subject.trim()) { setErr(L({ en: 'Add a subject.', ar: 'أضف موضوعًا.' })); return; }
    setBusy(true); setErr(null);
    const payload = { kind, subject, related_type: type, related_id: id, due_date: due.trim() || null, done, idempotency_key: k };
    try { await api.logActivity(payload); onDone(); } catch (e) { if (isOffline(e)) { outbox.add({ kind: 'activity', payload }); onDone(); } else setErr(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog title={L({ en: 'Log an activity', ar: 'تسجيل نشاط' })} onClose={onClose} size="sm" footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={save} loading={busy} /></>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <Select label={L({ en: 'Type', ar: 'النوع' })} value={kind} onChange={(v) => { setKind(v); setDone(v !== 'task'); }} options={KINDS.map((x) => ({ value: x.value, label: L(x.label) }))} />
      <TextField label={L({ en: 'Subject', ar: 'الموضوع' })} value={subject} onChangeText={setSubject} required />
      <TextField label={L({ en: 'Due date (optional)', ar: 'تاريخ الاستحقاق (اختياري)' })} value={due} onChangeText={setDue} ltr placeholder={addDays(dubaiDate(), 2)} />
      <Checkbox label={L({ en: 'Already done', ar: 'تم إنجازه' })} checked={done} onChange={setDone} />
    </Dialog>
  );
}

/** Write an email from a record: it is logged on the record and queued for the mail sender (the demo only logs it). */
export function EmailDialog({ type, id, onClose, onDone }: { type: Rel; id: string; onClose: () => void; onDone: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const rec = useLoad(() => api.get(type as never, id).catch(() => null), [type, id]);
  const [to, setTo] = useState(''); const [subject, setSubject] = useState(''); const [body, setBody] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const email = String((rec.data as Row | null)?.email ?? ''); const addr = to || email;
  const send = async () => { setBusy(true); setErr(null); try { await extras.sendEmail(type as never, id, addr.trim(), subject, body); onDone(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  return (
    <Dialog title={L({ en: 'Send an email', ar: 'إرسال بريد إلكتروني' })} onClose={onClose} size="sm" footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Send', ar: 'إرسال' })} onPress={send} loading={busy} disabled={!addr.trim() || !subject.trim() || !body.trim()} testID="email-send" /></>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <TextField label={L({ en: 'To', ar: 'إلى' })} value={addr} onChangeText={setTo} ltr inputMode="email" />
      <TextField label={L({ en: 'Subject', ar: 'الموضوع' })} value={subject} onChangeText={setSubject} required testID="email-subject" />
      <TextField label={L({ en: 'Message', ar: 'الرسالة' })} value={body} onChangeText={setBody} multiline testID="email-body" />
      <Text variant="caption" tone="text-muted">{L({ en: 'People who opted out of email cannot be written to. The message is kept on this record.', ar: 'لا يمكن مراسلة من ألغى الاشتراك بالبريد. تُحفظ الرسالة في هذا السجل.' })}</Text>
    </Dialog>
  );
}

export function Timeline({ type, id }: { type: Rel; id: string }) {
  const { L, dateTime, money, locale } = useI18n(); const { c } = useTheme(); const { session } = useSession(); const errText = useErrorText(); const lk = useLookups();
  const t = useLoad(() => api.timeline(type, id), [type, id]); const [mailing, setMailing] = useState(false);
  const [dialog, setDialog] = useState<null | string>(null); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null);
  const can = !!session?.can.activity?.create;
  const items = [
    ...(t.data?.activities ?? []).map((a) => ({ k: 'activity' as const, at: String(a.created_at), a })),
    ...(t.data?.notes ?? []).map((n) => ({ k: 'note' as const, at: n.created_at, n })),
    ...(t.data?.emails ?? []).map((e) => ({ k: 'email' as const, at: e.at, e })),
    ...(t.data?.history ?? []).map((h) => ({ k: 'stage' as const, at: h.at, h })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const complete = async (a: Row) => { try { await api.update('activity', a.id, { done_at: new Date().toISOString() }, a.version); } catch (e) { setErr(errText(e)); } };
  const addNote = async () => { if (!note.trim()) return; const k = key(); try { await api.addNote(type, id, note, k); setNote(''); } catch (e) { if (isOffline(e)) { outbox.add({ kind: 'note', payload: { type, id, body: note, key: k } }); setNote(''); } else setErr(errText(e)); } };
  return (
    <Stack gap={3}>
      {can ? <HRow gap={2} wrap>
        <Button size="sm" variant="secondary" icon={<Phone size={14} color={c.text} />} label={L({ en: 'Log a call', ar: 'تسجيل مكالمة' })} onPress={() => setDialog('call')} />
        <Button size="sm" variant="secondary" icon={<StickyNote size={14} color={c.text} />} label={L({ en: 'New task', ar: 'مهمة جديدة' })} onPress={() => setDialog('task')} />
        {type !== 'quote' ? <Button size="sm" variant="secondary" icon={<Mail size={14} color={c.text} />} label={L({ en: 'Send an email', ar: 'إرسال بريد' })} onPress={() => setMailing(true)} testID="email-open" /> : null}
        <Button size="sm" variant="secondary" icon={<CalendarClock size={14} color={c.text} />} label={L({ en: 'Log a meeting', ar: 'تسجيل اجتماع' })} onPress={() => setDialog('meeting')} />
      </HRow> : null}
      {can ? <Card><Stack gap={2}><TextField label={L({ en: 'Add a note', ar: 'إضافة ملاحظة' })} value={note} onChangeText={setNote} multiline /><Button size="sm" label={L({ en: 'Save note', ar: 'حفظ الملاحظة' })} onPress={addNote} disabled={!note.trim()} /></Stack></Card> : null}
      {err ? <Banner tone="danger" body={err} /> : null}
      {items.length === 0 && !t.loading ? <EmptyState title={L({ en: 'No activity yet', ar: 'لا يوجد نشاط بعد' })} body={L({ en: 'Calls, tasks, notes and emails you log will appear here.', ar: 'ستظهر هنا المكالمات والمهام والملاحظات والرسائل التي تسجّلها.' })} /> : null}
      <View role="list" style={{ gap: 8 }}>
        {items.map((i) => {
          if (i.k === 'activity') {
            const a = i.a; const Icon = ICON[a.kind as keyof typeof ICON] ?? StickyNote; const open = !a.done_at;
            return (
              <Card key={`a-${a.id}`}><HRow gap={3} align="flex-start"><Icon size={18} color={c['text-muted']} />
                <View style={{ flex: 1, gap: 2 }}><HRow gap={2} wrap><Text weight="600">{String(a.subject)}</Text><Badge label={optLabel(KINDS, a.kind, L)} tone="neutral" />{open ? <Badge label={a.due_date ? `${L({ en: 'Due', ar: 'الاستحقاق' })} ${a.due_date}` : L({ en: 'Open', ar: 'مفتوح' })} tone={a.due_date && String(a.due_date) < dubaiDate() ? 'danger' : 'warning'} /> : <Badge label={L({ en: 'Done', ar: 'منجز' })} tone="success" />}</HRow>
                  <Text variant="caption" tone="text-muted">{lk.user(a.owner_id)} · {dateTime(String(a.created_at))}</Text></View>
                {open ? <Button size="sm" variant="ghost" label={L({ en: 'Mark done', ar: 'تم' })} accessibilityLabel={`${L({ en: 'Mark done', ar: 'تم' })}: ${String(a.subject)}`} onPress={() => complete(a)} /> : null}</HRow></Card>
            );
          }
          if (i.k === 'note') return <Card key={`n-${i.n.id}`}><HRow gap={3} align="flex-start"><MessageSquare size={18} color={c['text-muted']} /><View style={{ flex: 1, gap: 2 }}><Text>{i.n.body}</Text><Text variant="caption" tone="text-muted">{lk.user(i.n.author_id)} · {dateTime(i.n.created_at)}</Text></View></HRow></Card>;
          if (i.k === 'email') return <Card key={`e-${i.e.id}`}><HRow gap={3} align="flex-start"><Mail size={18} color={c['text-muted']} /><View style={{ flex: 1, gap: 2 }}><Text weight="600">{i.e.subject}</Text><Text variant="caption" tone="text-muted" style={{ writingDirection: 'ltr' }}>{i.e.direction === 'in' ? `${L({ en: 'From', ar: 'من' })} ${i.e.from_addr}` : `${L({ en: 'To', ar: 'إلى' })} ${i.e.to_addr}`} · {dateTime(i.e.at)}</Text><Text>{i.e.body}</Text></View></HRow></Card>;
          const st = lk.stage(i.h.to_stage_id); const from = lk.stage(i.h.from_stage_id);
          return <Card key={`h-${i.h.id}`}><HRow gap={3}><Workflow size={18} color={c['text-muted']} /><View style={{ flex: 1 }}><Text>{from ? `${locale === 'ar' ? from.name.ar : from.name.en} → ` : L({ en: 'Created in ', ar: 'أُنشئت في ' })}<Text weight="600">{st ? (locale === 'ar' ? st.name.ar : st.name.en) : ''}</Text></Text><Text variant="caption" tone="text-muted">{dateTime(i.h.at)}{typeof i.h.amount === 'number' ? ` · ${money(i.h.amount)}` : ''}</Text></View></HRow></Card>;
        })}
      </View>
      {mailing ? <EmailDialog type={type} id={id} onClose={() => setMailing(false)} onDone={() => { setMailing(false); t.reload(); }} /> : null}
      {dialog ? <ActivityDialog type={type} id={id} initialKind={dialog} onClose={() => setDialog(null)} onDone={() => setDialog(null)} /> : null}
    </Stack>
  );
}
