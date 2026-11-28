import { useState } from 'react';
import { View } from 'react-native';
import { assignableRoles, PayError, type StaffRole } from '@app/core';
import { dashboard, type StaffRow } from '@app/api';
import { Banner, Button, Card, ChoiceGrid, Pill, Row, Stack, Text, TextField } from '@app/ui';
import { DashShell, DataTable, LoadState, ROLE_LABEL, useL, useLoad, useSession } from '@/features/dashboard/kit';

/** S64 staff & roles. Managers can't create or edit owners; nobody can change their own role. */
export default function Staff() {
  const L = useL();
  const { session } = useSession();
  const s = useLoad(() => dashboard.listStaff(), []);
  const roles = session ? assignableRoles(session.role) : [];
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+971');
  const [role, setRole] = useState<StaffRole>('waiter');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const invite = async () => {
    setMsg(null);
    try {
      await dashboard.inviteStaff(name, phone, role);
      setMsg({ tone: 'success', text: L({ en: `${name} was added. In the live product they get a one-time code by SMS to sign in.`, ar: `تمت إضافة ${name}. في المنتج الفعلي يصلهم رمز لمرة واحدة عبر رسالة نصية لتسجيل الدخول.` }) });
      setName(''); setPhone('+971');
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof PayError && e.code === 'FORBIDDEN' ? L({ en: "Your role can't add that role.", ar: 'لا يسمح دورك بإضافة هذا الدور.' }) : L({ en: 'Check the name and phone number.', ar: 'تحقق من الاسم ورقم الهاتف.' }) });
    }
  };

  const act = async (fn: () => Promise<void>) => {
    setMsg(null);
    try { await fn(); setEditing(null); } catch {
      setMsg({ tone: 'danger', text: L({ en: "You can't make that change.", ar: 'لا يمكنك إجراء هذا التغيير.' }) });
    }
  };

  return (
    <DashShell title={{ en: 'Staff & roles', ar: 'الموظفون والأدوار' }} requires="staff.manage">
      <Stack gap={4}>
        <Card>
          <Stack gap={3}>
            <Text variant="h3">{L({ en: 'Add a team member', ar: 'إضافة عضو للفريق' })}</Text>
            {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
            <Row gap={3} style={{ flexWrap: 'wrap' }}>
              <View style={{ minWidth: 200, flexGrow: 1 }}><TextField label={L({ en: 'Name', ar: 'الاسم' })} value={name} onChangeText={setName} autoComplete="name" /></View>
              <View style={{ minWidth: 200, flexGrow: 1 }}><TextField ltr label={L({ en: 'Mobile number', ar: 'رقم الجوال' })} value={phone} onChangeText={setPhone} inputMode="tel" autoComplete="tel" /></View>
            </Row>
            <ChoiceGrid label={L({ en: 'Role', ar: 'الدور' })} columns={4} value={role} onChange={setRole}
              options={roles.map((r) => ({ value: r, label: L(ROLE_LABEL[r]!) }))} />
            <Button label={L({ en: 'Add', ar: 'إضافة' })} disabled={name.trim().length < 2 || phone.replace(/\D/g, '').length < 9} onPress={() => void invite()} />
          </Stack>
        </Card>
        <LoadState state={s}>
          <DataTable<StaffRow>
            caption={L({ en: 'Staff', ar: 'الموظفون' })}
            rows={s.data ?? []}
            rowKey={(r) => r.id}
            empty={L({ en: 'No staff yet.', ar: 'لا يوجد موظفون بعد.' })}
            columns={[
              { key: 'name', label: L({ en: 'Name', ar: 'الاسم' }), width: 160, render: (r) => <Text variant="label" weight="semibold">{`${r.name}${r.id === session?.staffId ? L({ en: ' (you)', ar: ' (أنت)' }) : ''}`}</Text> },
              { key: 'phone', label: L({ en: 'Mobile', ar: 'الجوال' }), width: 160, render: (r) => <Text variant="label" weight="regular">{r.phone}</Text> },
              { key: 'role', label: L({ en: 'Role', ar: 'الدور' }), width: 260, render: (r) => editing === r.id ? (
                <ChoiceGrid label={L({ en: 'Role', ar: 'الدور' })} columns={2} value={r.role} onChange={(v) => void act(() => dashboard.setRole(r.id, v))} options={roles.map((x) => ({ value: x, label: L(ROLE_LABEL[x]!) }))} />
              ) : <Text variant="label">{L(ROLE_LABEL[r.role]!)}</Text> },
              { key: 'tables', label: L({ en: 'Tables', ar: 'الطاولات' }), width: 90, end: true, render: (r) => <Text variant="label">{String(r.tables)}</Text> },
              { key: 'active', label: L({ en: 'Status', ar: 'الحالة' }), width: 110, render: (r) => <Pill tone={r.active ? 'success' : 'neutral'} label={r.active ? L({ en: 'Active', ar: 'نشط' }) : L({ en: 'Removed', ar: 'محذوف' })} /> },
              { key: 'act', label: '', width: 220, render: (r) => r.id === session?.staffId || (r.role === 'owner' && session?.role !== 'owner') ? null : (
                <Row gap={1}>
                  <Button size="sm" variant="ghost" label={L({ en: 'Change role', ar: 'تغيير الدور' })} onPress={() => setEditing(editing === r.id ? null : r.id)} />
                  <Button size="sm" variant="ghost" label={r.active ? L({ en: 'Remove access', ar: 'إلغاء الوصول' }) : L({ en: 'Restore', ar: 'استعادة' })} onPress={() => void act(() => dashboard.setActive(r.id, !r.active))} />
                </Row>
              ) },
            ]}
          />
        </LoadState>
      </Stack>
    </DashShell>
  );
}
