import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { DEFAULT_TIP_RULES, can, type StaffRole, type TipMode, type TipRules } from '@app/core';
import { dashboard, type Range, type TipRow } from '@app/api';
import { AmountText, Banner, Button, Card, Row, Segmented, Stack, Text, TextField } from '@app/ui';
import { DashShell, DataTable, LoadState, RangePicker, useL, useLoad, useSession } from '@/features/dashboard/kit';

/** S59 tips per staff member (waiters see only their own row). */
export default function Tips() {
  const L = useL();
  const { session } = useSession();
  const [range, setRange] = useState<Range>('7d');
  const s = useLoad(() => dashboard.tips(range), [range]);
  const total = (s.data ?? []).reduce((x, r) => x + r.tipsMinor, 0);

  return (
    <DashShell title={{ en: 'Tips', ar: 'الإكراميات' }} requires="tips.view_own" action={<RangePicker value={range} onChange={setRange} />}>
      <Stack gap={3}>
        {!can(session?.role, 'tips.view_all') ? <Banner tone="info" body={L({ en: 'You are seeing your own tips only.', ar: 'تظهر لك إكرامياتك فقط.' })} /> : null}
        <Text variant="body" tone="text-muted">{L({ en: 'Staff receive 100% of their tips: nothing is deducted, and card fees on tips are paid by the venue. Tips go to the server assigned to the table when the guest paid, or are shared as the venue tip rule says. Refunded payments are left out.', ar: 'يحصل الموظفون على 100% من إكرامياتهم: لا يُخصم أي شيء، وتتحمل المنشأة رسوم البطاقات على الإكراميات. تذهب الإكرامية إلى النادل المسؤول عن الطاولة وقت الدفع. لا تُحتسب المدفوعات المستردة.' })}</Text>
        {can(session?.role, 'settings.manage') ? <RulesCard onSaved={s.reload} /> : null}
        <LoadState state={s}>
          <DataTable<TipRow>
            caption={L({ en: 'Tips by staff', ar: 'الإكراميات حسب الموظف' })}
            rows={s.data ?? []}
            rowKey={(r) => r.staffId ?? 'pool'}
            empty={L({ en: 'No tips in this period yet.', ar: 'لا توجد إكراميات في هذه الفترة بعد.' })}
            columns={[
              { key: 'name', label: L({ en: 'Staff', ar: 'الموظف' }), width: 160, render: (r) => <Text variant="label" weight="semibold">{r.name}</Text> },
              { key: 'n', label: L({ en: 'Payments', ar: 'العمليات' }), width: 140, end: true, render: (r) => <Text variant="label">{String(r.payments)}</Text> },
              { key: 'rate', label: L({ en: 'Tip rate', ar: 'نسبة الإكرامية' }), width: 110, end: true, render: (r) => <Text variant="label">{`${(r.tipRateBp / 100).toFixed(1)}%`}</Text> },
              { key: 'own', label: L({ en: 'From own tables', ar: 'من طاولاته' }), width: 150, end: true, render: (r) => <AmountText minor={r.ownTipsMinor} variant="label" tone="text-muted" /> },
              { key: 'tips', label: L({ en: 'Receives', ar: 'يستلم' }), width: 140, end: true, render: (r) => <AmountText minor={r.tipsMinor} variant="label" weight="semibold" /> },
            ]}
          />
        </LoadState>
        {s.data?.length ? <Text variant="label" align="center">{L({ en: 'Total', ar: 'الإجمالي' })}: <AmountText minor={total} variant="label" weight="semibold" /></Text> : null}
      </Stack>
    </DashShell>
  );
}

const ROLES: { role: StaffRole; en: string; ar: string }[] = [
  { role: 'waiter', en: 'Waiters', ar: 'النُّدُل' }, { role: 'cashier', en: 'Cashiers', ar: 'الكاشير' },
  { role: 'manager', en: 'Managers', ar: 'المديرون' }, { role: 'owner', en: 'Owners', ar: 'الملاك' },
];

/** How tips are shared. Guests see "goes to the team" instead of a server's name when it is pooled. */
function RulesCard({ onSaved }: { onSaved: () => void }) {
  const L = useL();
  const rules = useLoad(() => dashboard.tipRules(), []);
  const [mode, setMode] = useState<TipMode>('individual');
  const [weights, setWeights] = useState<Record<StaffRole, string>>({ owner: '0', manager: '0', cashier: '0.5', waiter: '1' });
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  useEffect(() => {
    const r: TipRules = rules.data ?? DEFAULT_TIP_RULES;
    setMode(r.mode);
    setWeights({ owner: String(r.weights.owner), manager: String(r.weights.manager), cashier: String(r.weights.cashier), waiter: String(r.weights.waiter) });
  }, [rules.data]);
  const save = async () => {
    try {
      await dashboard.saveTipRules({ mode, weights: { owner: Number(weights.owner), manager: Number(weights.manager), cashier: Number(weights.cashier), waiter: Number(weights.waiter) } });
      setMsg({ tone: 'success', text: L({ en: 'Tip rule saved. It applies to tips from now on.', ar: 'تم حفظ قاعدة الإكراميات. تُطبَّق على الإكراميات من الآن.' }) });
      onSaved();
    } catch (e) {
      const errs = ((e as { detail?: { errors?: string[] } }).detail?.errors) ?? [];
      setMsg({ tone: 'danger', text: errs.includes('NO_ONE_IN_POOL') ? L({ en: 'Give at least one role a share above 0.', ar: 'امنح دورًا واحدًا على الأقل حصة أكبر من 0.' }) : L({ en: 'Shares must be numbers from 0 to 10.', ar: 'يجب أن تكون الحصص أرقامًا من 0 إلى 10.' }) });
    }
  };
  return (
    <Card>
      <Stack gap={3}>
        <Text variant="h3" level={2}>{L({ en: 'How tips are shared', ar: 'كيف تُوزَّع الإكراميات' })}</Text>
        <Segmented<TipMode>
          label={L({ en: 'Tip sharing', ar: 'توزيع الإكراميات' })}
          value={mode} onChange={setMode} columns={2}
          options={[
            { value: 'individual', label: L({ en: 'Each server keeps their own tables tips', ar: 'كل نادل يحتفظ بإكراميات طاولاته' }) },
            { value: 'pooled_equal', label: L({ en: 'One pool, shared equally', ar: 'صندوق واحد يُقسَّم بالتساوي' }) },
            { value: 'pooled_weighted', label: L({ en: 'One pool, shared by role', ar: 'صندوق واحد يُقسَّم حسب الدور' }) },
          ]}
        />
        {mode !== 'individual' ? (
          <Row gap={3} style={{ flexWrap: 'wrap' }}>
            {ROLES.map((r) => (
              <View key={r.role} style={{ width: 130 }}>
                <TextField ltr inputMode="decimal" label={`${L(r)} (0–10)`} value={weights[r.role]} onChangeText={(v) => setWeights((w) => ({ ...w, [r.role]: v }))} hint={mode === 'pooled_equal' ? L({ en: 'Above 0 = in the pool (equal shares)', ar: 'أكبر من 0 = ضمن الصندوق (حصص متساوية)' }) : L({ en: '0 = not in the pool', ar: '0 = خارج الصندوق' })} />
              </View>
            ))}
          </Row>
        ) : null}
        {mode !== 'individual' ? <Text variant="caption" tone="text-muted">{L({ en: 'Active staff share the pool. Every dirham still goes to staff: the pool is added up and split exactly, with no fee.', ar: 'يتشارك الموظفون النشطون الصندوق. كل درهم يذهب للموظفين: يُجمَع الصندوق ويُقسَّم بدقة دون أي رسوم.' })}</Text> : null}
        {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
        <Row><Button label={L({ en: 'Save tip rule', ar: 'حفظ قاعدة الإكراميات' })} onPress={() => void save()} /></Row>
      </Stack>
    </Card>
  );
}
