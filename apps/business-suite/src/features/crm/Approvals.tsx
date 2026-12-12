import { useState } from 'react';
import { View } from 'react-native';
import { api, type ApprovalRule } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';

const TONE = { pending: 'warning', approved: 'success', rejected: 'danger', recalled: 'neutral' } as const;
const STATUS = { pending: ['Waiting', 'بالانتظار'], approved: ['Approved', 'تمت الموافقة'], rejected: ['Rejected', 'مرفوض'], recalled: ['Recalled', 'مسحوب'] } as const;

/** On a quote: does it need approval, where it stands, and the button to ask. */
export function QuoteApprovalBar({ quoteId, canEdit, draft, onChanged }: { quoteId: string; canEdit: boolean; draft: boolean; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const st = useLoad(() => api.quoteApproval(quoteId), [quoteId]); const [reason, setReason] = useState(''); const [open, setOpen] = useState(false); const [err, setErr] = useState<string | null>(null);
  const s = st.data; if (!s || (!s.needed && !s.status)) return null;
  const go = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setOpen(false); setReason(''); st.reload(); onChanged(); } catch (e) { setErr(errText(e)); } };
  return (
    <Stack gap={2}>
      {err ? <Banner tone="danger" body={err} /> : null}
      {s.pending ? <Banner tone="warning" title={L({ en: 'Waiting for approval', ar: 'بانتظار الموافقة' })} body={L({ en: 'The quote is locked until someone decides. You can recall the request to edit it.', ar: 'عرض السعر مقفل حتى يقرر أحد. يمكنك سحب الطلب لتعديله.' })} action={canEdit && s.request_id ? <Button size="sm" variant="secondary" label={L({ en: 'Recall request', ar: 'سحب الطلب' })} onPress={() => void go(() => api.recallApproval(s.request_id!))} /> : undefined} />
        : s.approved ? <Banner tone="success" title={L({ en: 'Approved', ar: 'تمت الموافقة' })} body={s.note || L({ en: 'You can send this quote. Changing it will need a new approval.', ar: 'يمكنك إرسال العرض. أي تغيير يحتاج موافقة جديدة.' })} />
        : s.needed ? <Banner tone="info" title={L({ en: 'This quote needs approval', ar: 'عرض السعر هذا يحتاج موافقة' })} body={`${s.rule_name ?? ''}${s.status === 'rejected' ? ` · ${L({ en: 'Rejected', ar: 'مرفوض' })}: ${s.note}` : ''}`} action={canEdit && draft ? <Button size="sm" label={L({ en: 'Ask for approval', ar: 'اطلب الموافقة' })} onPress={() => setOpen(true)} testID="ask-approval" /> : undefined} /> : null}
      {open ? <Dialog title={L({ en: 'Ask for approval', ar: 'طلب الموافقة' })} size="sm" onClose={() => setOpen(false)} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={() => setOpen(false)} /><Button label={L({ en: 'Send request', ar: 'إرسال الطلب' })} onPress={() => void go(() => api.requestApproval(quoteId, reason))} testID="send-approval" /></>}>
        <TextField label={L({ en: 'Why should this be approved?', ar: 'لماذا يجب الموافقة؟' })} value={reason} onChangeText={setReason} multiline /></Dialog> : null}
    </Stack>
  );
}

/** Everything waiting for the person, and what they asked for. */
export function Approvals() {
  const { L, money } = useI18n(); const errText = useErrorText(); const list = useLoad(() => api.approvals(), []); const [note, setNote] = useState<{ id: string; approve: boolean } | null>(null); const [text, setText] = useState(''); const [err, setErr] = useState<string | null>(null);
  const go = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); setNote(null); setText(''); list.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Page title={L({ en: 'Approvals', ar: 'الموافقات' })}>
      {err ? <Banner tone="danger" body={err} /> : null}
      {(list.data ?? []).length === 0 ? <EmptyState title={L({ en: 'Nothing to approve', ar: 'لا شيء للموافقة' })} /> : (list.data ?? []).map((a) => (
        <Card key={a.id} style={{ gap: 6 }}>
          <HRow gap={2} wrap><Text variant="h3">{a.record_label}</Text><Badge tone={TONE[a.status]} label={L({ en: STATUS[a.status][0], ar: STATUS[a.status][1] })} /><Badge tone="info" label={`${(a.discount_bp / 100).toFixed(1)}%`} /><Text>{money(a.amount_fils)}</Text></HRow>
          <Text tone="text-muted">{a.rule_name ?? ''}{a.reason ? ` · ${a.reason}` : ''}{a.decision_note ? ` · ${a.decision_note}` : ''}</Text>
          {a.can_decide ? <HRow gap={2}><Button size="sm" label={L({ en: 'Approve', ar: 'موافقة' })} accessibilityLabel={`${L({ en: 'Approve', ar: 'موافقة' })} ${a.record_label}`} onPress={() => void go(() => api.decideApproval(a.id, true, ''))} /><Button size="sm" variant="secondary" label={L({ en: 'Reject', ar: 'رفض' })} accessibilityLabel={`${L({ en: 'Reject', ar: 'رفض' })} ${a.record_label}`} onPress={() => setNote({ id: a.id, approve: false })} /></HRow> : null}
        </Card>))}
      {note ? <Dialog title={L({ en: 'Reject the request', ar: 'رفض الطلب' })} size="sm" onClose={() => setNote(null)} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={() => setNote(null)} /><Button label={L({ en: 'Reject', ar: 'رفض' })} disabled={!text.trim()} onPress={() => void go(() => api.decideApproval(note.id, false, text))} testID="do-reject" /></>}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={text} onChangeText={setText} multiline /></Dialog> : null}
    </Page>
  );
}

/** Administrators: when a quote needs approval and who may decide. */
export function ApprovalRules() {
  const { L, money } = useI18n(); const { session } = useSession(); const title = L({ en: 'Approval rules', ar: 'قواعد الموافقة' }); const rules = useLoad(() => api.approvalRules(), []); const [open, setOpen] = useState<ApprovalRule | 'new' | null>(null);
  if (!session?.isAdmin) return <Page title={title}><DeniedState /></Page>;
  const kindLabel = (r: ApprovalRule) => r.approver_kind === 'manager' ? L({ en: "the requester's manager", ar: 'مدير مقدم الطلب' }) : r.approver_kind === 'admin' ? L({ en: 'an administrator', ar: 'مدير النظام' }) : L({ en: 'a named person', ar: 'شخص محدد' });
  return (
    <Page title={title} actions={<Button label={L({ en: 'New rule', ar: 'قاعدة جديدة' })} onPress={() => setOpen('new')} testID="new-rule" />}>
      <Banner tone="info" body={L({ en: 'A quote that trips a rule cannot be sent until it is approved. The quote is locked while the request is waiting, and any change after approval needs a new approval. People never approve their own requests.', ar: 'لا يمكن إرسال عرض السعر الذي ينطبق عليه شرط حتى تتم الموافقة. يقفل العرض أثناء الانتظار وأي تغيير بعد الموافقة يحتاج موافقة جديدة. لا يوافق أحد على طلبه.' })} />
      {(rules.data ?? []).length === 0 ? <EmptyState title={L({ en: 'No rules yet', ar: 'لا قواعد بعد' })} /> : (rules.data ?? []).map((r) => (
        <Card key={r.id} style={{ gap: 6 }}><HRow gap={2} wrap><Text variant="h3">{r.name}</Text><Badge tone={r.active ? 'success' : 'neutral'} label={r.active ? L({ en: 'On', ar: 'مفعلة' }) : L({ en: 'Off', ar: 'متوقفة' })} /></HRow>
          <Text tone="text-muted">{[r.min_discount_bp !== null ? L({ en: `Discount of ${(r.min_discount_bp / 100).toFixed(1)}% or more`, ar: `خصم ${(r.min_discount_bp / 100).toFixed(1)}% أو أكثر` }) : null, r.min_total_fils !== null ? L({ en: `Total of ${money(r.min_total_fils)} or more`, ar: `إجمالي ${money(r.min_total_fils)} أو أكثر` }) : null].filter(Boolean).join(' · ')} → {kindLabel(r)}</Text>
          <HRow><Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit rule', ar: 'تعديل القاعدة' })} ${r.name}`} onPress={() => setOpen(r)} /></HRow></Card>))}
      {open ? <RuleDialog rule={open === 'new' ? null : open} onClose={() => setOpen(null)} onChanged={() => rules.reload()} /> : null}
    </Page>
  );
}

function RuleDialog({ rule, onClose, onChanged }: { rule: ApprovalRule | null; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const users = useLoad(() => api.users(), []); const [name, setName] = useState(rule?.name ?? ''); const [disc, setDisc] = useState(rule?.min_discount_bp != null ? String(rule.min_discount_bp / 100) : ''); const [total, setTotal] = useState(rule?.min_total_fils != null ? String(rule.min_total_fils / 100) : '');
  const [kind, setKind] = useState<ApprovalRule['approver_kind']>(rule?.approver_kind ?? 'manager'); const [who, setWho] = useState(rule?.approver_user_id ?? ''); const [active, setActive] = useState(rule?.active ?? true); const [err, setErr] = useState<string | null>(null);
  const go = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } };
  const save = () => go(() => api.saveApprovalRule(rule?.id ?? null, { name, min_discount_bp: disc.trim() ? Math.round(Number(disc) * 100) : null, min_total_fils: total.trim() ? Math.round(Number(total) * 100) : null, approver_kind: kind, approver_user_id: kind === 'user' ? who || null : null, active }));
  return (
    <Dialog title={rule ? L({ en: 'Edit rule', ar: 'تعديل القاعدة' }) : L({ en: 'New rule', ar: 'قاعدة جديدة' })} size="md" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{rule ? <Button variant="ghost" label={L({ en: 'Delete rule', ar: 'حذف القاعدة' })} onPress={() => void go(() => api.deleteApprovalRule(rule.id))} /> : null}<Button label={L({ en: 'Save', ar: 'حفظ' })} disabled={!name.trim()} onPress={() => void save()} testID="save-rule" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Rule name', ar: 'اسم القاعدة' })} value={name} onChangeText={setName} />
        <HRow gap={3} wrap><View style={{ flexBasis: 200, flexGrow: 1 }}><TextField label={L({ en: 'Discount of at least (%)', ar: 'خصم لا يقل عن (%)' })} value={disc} onChangeText={setDisc} ltr inputMode="decimal" /></View><View style={{ flexBasis: 200, flexGrow: 1 }}><TextField label={L({ en: 'Total of at least (AED)', ar: 'إجمالي لا يقل عن (درهم)' })} value={total} onChangeText={setTotal} ltr inputMode="decimal" /></View></HRow>
        <Select label={L({ en: 'Who approves', ar: 'من يوافق' })} value={kind} onChange={(v) => setKind(v as ApprovalRule['approver_kind'])} options={[{ value: 'manager', label: L({ en: "The requester's manager", ar: 'مدير مقدم الطلب' }) }, { value: 'admin', label: L({ en: 'An administrator', ar: 'مدير النظام' }) }, { value: 'user', label: L({ en: 'A named person', ar: 'شخص محدد' }) }]} />
        {kind === 'user' ? <Select label={L({ en: 'Person', ar: 'الشخص' })} value={who} onChange={setWho} options={(users.data ?? []).map((u) => ({ value: u.id, label: u.name }))} /> : null}
        <Checkbox label={L({ en: 'Rule is on', ar: 'القاعدة مفعلة' })} checked={active} onChange={setActive} /></Stack>
    </Dialog>
  );
}
