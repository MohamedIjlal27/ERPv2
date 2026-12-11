import { useState } from 'react';
import { api, type Team } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, Dialog, EmptyState, Row as HRow, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';

/** Administrators: teams whose members share each other's CRM records (leads, accounts, contacts, deals, quotes, activities). */
export function Teams() {
  const { L } = useI18n(); const { session } = useSession(); const title = L({ en: 'Teams', ar: 'الفرق' }); const teams = useLoad(() => api.teams(), []); const users = useLoad(() => api.users(), []); const [open, setOpen] = useState<Team | 'new' | null>(null);
  if (!session?.isAdmin) return <Page title={title}><DeniedState /></Page>;
  const nameOf = (id: string) => users.data?.find((u) => u.id === id)?.name ?? id;
  return (
    <Page title={title} actions={<Button label={L({ en: 'New team', ar: 'فريق جديد' })} onPress={() => setOpen('new')} testID="new-team" />}>
      <Banner tone="info" body={L({ en: 'People in the same team see and, with the edit right, change each other\'s leads, accounts, contacts, deals, quotes and activities. Their permission sets still decide what they can open at all. HR and accounting data are never shared this way.', ar: 'يرى الأشخاص في الفريق نفسه عملاء بعضهم المحتملين وحساباتهم وجهات اتصالهم وصفقاتهم وعروضهم وأنشطتهم، ويعدّلونها إن كانت لديهم صلاحية التعديل. تبقى مجموعات الصلاحيات هي التي تحدد ما يمكنهم فتحه. بيانات الموارد البشرية والمحاسبة لا تُشارَك بهذه الطريقة.' })} />
      {(teams.data ?? []).length === 0 ? <EmptyState title={L({ en: 'No teams yet', ar: 'لا توجد فرق بعد' })} /> : (teams.data ?? []).map((t) => (
        <Card key={t.id} style={{ gap: 6 }}><HRow gap={2} wrap><Text variant="h3">{t.name}</Text><Badge tone={t.sharing ? 'success' : 'neutral'} label={t.sharing ? L({ en: 'Sharing', ar: 'مشاركة' }) : L({ en: 'Not sharing', ar: 'بدون مشاركة' })} /></HRow>
          <Text tone="text-muted">{t.memberIds.length ? t.memberIds.map(nameOf).join(', ') : L({ en: 'No members', ar: 'لا أعضاء' })}</Text>
          <HRow><Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit team', ar: 'تعديل الفريق' })} ${t.name}`} onPress={() => setOpen(t)} /></HRow></Card>))}
      {open ? <TeamDialog team={open === 'new' ? null : open} users={users.data ?? []} onClose={() => setOpen(null)} onChanged={() => teams.reload()} /> : null}
    </Page>
  );
}

function TeamDialog({ team, users, onClose, onChanged }: { team: Team | null; users: { id: string; name: string }[]; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [name, setName] = useState(team?.name ?? ''); const [sharing, setSharing] = useState(team?.sharing ?? true); const [members, setMembers] = useState<string[]>(team?.memberIds ?? []); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async (f: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await f(); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const save = () => go(async () => { const id = await api.saveTeam(team?.id ?? null, name, sharing); await api.setTeamMembers(id, members); });
  return (
    <Dialog title={team ? L({ en: 'Edit team', ar: 'تعديل الفريق' }) : L({ en: 'New team', ar: 'فريق جديد' })} size="md" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
      {team ? <Button variant="ghost" label={L({ en: 'Delete team', ar: 'حذف الفريق' })} onPress={() => void go(() => api.deleteTeam(team.id))} /> : null}<Button label={L({ en: 'Save', ar: 'حفظ' })} loading={busy} disabled={!name.trim()} onPress={() => void save()} testID="save-team" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Team name', ar: 'اسم الفريق' })} value={name} onChangeText={setName} />
        <Checkbox label={L({ en: 'Members share their CRM records', ar: 'يشارك الأعضاء سجلات العملاء' })} checked={sharing} onChange={setSharing} />
        <Text weight="600">{L({ en: 'Members', ar: 'الأعضاء' })}</Text>{users.map((u) => <Checkbox key={u.id} label={u.name} checked={members.includes(u.id)} onChange={(v) => setMembers(v ? [...members, u.id] : members.filter((m) => m !== u.id))} />)}</Stack>
    </Dialog>
  );
}
