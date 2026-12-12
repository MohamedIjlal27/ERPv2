import { useState } from 'react';
import { View } from 'react-native';
import { api, type LoSetting } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, DeniedState, Row as HRow, Select, Stack, Tabs, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const n = (v: string) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export function LoyaltyScreen() {
  const { L } = useI18n(); const me = useLoad(() => api.loyalty.me(), []); const [tab, setTab] = useState<'cust' | 'setup'>('cust'); const title = L({ en: 'Loyalty', ar: 'الولاء' });
  if (!me.data) return <Page title={title}><Text>…</Text></Page>;
  if (!me.data.read) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      {me.data.admin ? <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'cust', label: L({ en: 'Customers', ar: 'العملاء' }) }, { value: 'setup', label: L({ en: 'Rules and plans', ar: 'القواعد والخطط' }) }]} /> : null}
      {tab === 'cust' || !me.data.admin ? <Customers canCreate={me.data.create} admin={me.data.admin} /> : <Setup />}
    </Page>
  );
}

function Customers({ canCreate, admin }: { canCreate: boolean; admin: boolean }) {
  const { L, money, dateTime } = useI18n(); const errText = useErrorText(); const [cid, setCid] = useState(''); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const contacts = useLoad(() => api.list('contact'), []); const [v, setV] = useState(0); const sum = useLoad(() => (cid ? api.loyalty.summary(cid) : Promise.resolve(null)), [cid, v]);
  const led = useLoad(() => (cid ? api.loyalty.ledger(cid) : Promise.resolve([])), [cid, v]); const pk = useLoad(() => api.loyalty.packages(), []); const own = useLoad(() => (cid ? api.loyalty.customerPackages(cid) : Promise.resolve([])), [cid, v]);
  const pl = useLoad(() => api.loyalty.plans(), []); const mem = useLoad(() => (cid ? api.loyalty.memberships(cid) : Promise.resolve([])), [cid, v]); const wal = useLoad(() => (cid ? api.loyalty.wallet(cid) : Promise.resolve([])), [cid, v]);
  const [amt, setAmt] = useState(''); const [ref, setRef] = useState(''); const [pts, setPts] = useState('100'); const [adj, setAdj] = useState(''); const [adjNote, setAdjNote] = useState(''); const [pkg, setPkg] = useState(''); const [plan, setPlan] = useState(''); const [w, setW] = useState('');
  const run = async (f: () => Promise<unknown>, ok: string) => { setErr(null); setMsg(null); try { await f(); if (ok) setMsg(ok); setV((x) => x + 1); } catch (e) { setErr(errText(e)); } };
  const cname = (r: Record<string, unknown>) => `${String(r.first_name ?? '')} ${String(r.last_name ?? '')}`.trim() || String(r.email ?? r.id);
  return (
    <Stack gap={3}>
      {err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}
      <Select label={L({ en: 'Customer', ar: 'العميل' })} value={cid} onChange={setCid} placeholder={L({ en: 'Choose a customer', ar: 'اختر عميلا' })} options={(contacts.data ?? []).map((c) => ({ value: String(c.id), label: cname(c) }))} />
      {cid && sum.data ? <>
        <HRow gap={2} wrap><Badge tone="accent" label={`${L({ en: 'Points', ar: 'النقاط' })}: ${sum.data.points}`} /><Badge tone="info" label={`${L({ en: 'Tier', ar: 'المستوى' })}: ${sum.data.tier ?? '—'}`} /><Badge tone="success" label={`${L({ en: 'Wallet', ar: 'المحفظة' })}: ${money(sum.data.wallet_fils)}`} /></HRow>
        {canCreate ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Points', ar: 'النقاط' })}</Text>
          <HRow gap={2} wrap><View style={{ width: 130 }}><TextField label={L({ en: 'Amount spent (AED)', ar: 'المبلغ المنفق (د.إ)' })} value={amt} onChangeText={setAmt} ltr inputMode="decimal" /></View><View style={{ width: 130 }}><TextField label={L({ en: 'Reference', ar: 'المرجع' })} value={ref} onChangeText={setRef} ltr /></View>
            <Button label={L({ en: 'Add points for spend', ar: 'أضف نقاطا للإنفاق' })} disabled={!n(amt)} onPress={() => void run(() => api.loyalty.earn(cid, Math.round(n(amt) * 100), false, ref), L({ en: 'Points added.', ar: 'تمت إضافة النقاط.' }))} testID="lo-earn" />
            <Button variant="secondary" label={L({ en: 'Add visit points', ar: 'أضف نقاط الزيارة' })} onPress={() => void run(() => api.loyalty.earn(cid, null, true, ''), L({ en: 'Visit points added.', ar: 'تمت إضافة نقاط الزيارة.' }))} /></HRow>
          <HRow gap={2} wrap><View style={{ width: 130 }}><TextField label={L({ en: 'Points to use', ar: 'النقاط المستخدمة' })} value={pts} onChangeText={setPts} ltr inputMode="numeric" /></View><Button label={L({ en: 'Redeem points', ar: 'استبدال النقاط' })} onPress={() => void run(async () => { const f = await api.loyalty.redeem(cid, n(pts)); setMsg(`${L({ en: 'Discount', ar: 'الخصم' })}: ${money(f)}`); }, '')} testID="lo-redeem" /></HRow>
          {admin ? <HRow gap={2} wrap><View style={{ width: 130 }}><TextField label={L({ en: 'Adjust by', ar: 'تعديل بمقدار' })} value={adj} onChangeText={setAdj} ltr inputMode="numeric" /></View><View style={{ width: 200 }}><TextField label={L({ en: 'Reason', ar: 'السبب' })} value={adjNote} onChangeText={setAdjNote} /></View><Button variant="secondary" label={L({ en: 'Adjust points', ar: 'عدّل النقاط' })} disabled={!n(adj) || !adjNote.trim()} onPress={() => void run(() => api.loyalty.adjust(cid, n(adj), adjNote), L({ en: 'Points adjusted.', ar: 'تم تعديل النقاط.' }))} /></HRow> : null}
          {(led.data ?? []).slice(0, 8).map((l) => <HRow key={l.id} gap={2} wrap><Text>{l.kind} {l.points > 0 ? '+' : ''}{l.points} · {dateTime(l.created_at)}{l.ref ? ` · ${l.ref}` : ''}</Text>{admin && !l.reverses && l.kind !== 'reverse' && l.kind !== 'expire' && !(led.data ?? []).some((x) => x.reverses === l.id) ? <Button size="sm" variant="ghost" label={L({ en: 'Reverse', ar: 'عكس' })} accessibilityLabel={`${L({ en: 'Reverse', ar: 'عكس' })} ${l.kind} ${l.points}`} onPress={() => void run(() => api.loyalty.reverse(l.id, ''), L({ en: 'Reversed.', ar: 'تم العكس.' }))} /> : null}</HRow>)}
        </Card> : null}
        {canCreate ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Packages', ar: 'الباقات' })}</Text>
          <HRow gap={2} wrap><View style={{ minWidth: 200 }}><Select label={L({ en: 'Package', ar: 'الباقة' })} value={pkg} onChange={setPkg} placeholder="—" options={(pk.data ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: `${p.name} · ${money(p.price_fils)}` }))} /></View><Button label={L({ en: 'Sell package', ar: 'بيع الباقة' })} disabled={!pkg} onPress={() => void run(() => api.loyalty.sell(cid, pkg), L({ en: 'Package sold.', ar: 'تم بيع الباقة.' }))} testID="lo-sell" /></HRow>
          {(own.data ?? []).map((o) => <HRow key={o.id} gap={2} wrap><Text>{(pk.data ?? []).find((p) => p.id === o.package_id)?.name ?? ''}: {o.sessions_left} {L({ en: 'left', ar: 'متبقية' })} · {o.expires_on}</Text><Button size="sm" variant="secondary" label={L({ en: 'Use a session', ar: 'استخدم جلسة' })} accessibilityLabel={`${L({ en: 'Use a session', ar: 'استخدم جلسة' })} ${o.expires_on}`} onPress={() => void run(() => api.loyalty.usePackage(o.id), L({ en: 'Session used.', ar: 'تم استخدام جلسة.' }))} /></HRow>)}
        </Card> : null}
        {canCreate ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Membership', ar: 'العضوية' })}</Text>
          {(mem.data ?? []).map((m) => <HRow key={m.id} gap={2} wrap><Text>{(pl.data ?? []).find((p) => p.id === m.plan_id)?.name ?? ''} · {m.status}</Text>{m.status === 'active' ? <Button size="sm" variant="ghost" label={L({ en: 'Cancel membership', ar: 'إلغاء العضوية' })} onPress={() => void run(() => api.loyalty.cancelMembership(m.id), L({ en: 'Membership cancelled.', ar: 'تم إلغاء العضوية.' }))} /> : null}</HRow>)}
          <HRow gap={2} wrap><View style={{ minWidth: 200 }}><Select label={L({ en: 'Plan', ar: 'الخطة' })} value={plan} onChange={setPlan} placeholder="—" options={(pl.data ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: `${p.name} · ${money(p.monthly_fils)}` }))} /></View><Button label={L({ en: 'Start membership', ar: 'ابدأ العضوية' })} disabled={!plan} onPress={() => void run(() => api.loyalty.join(cid, plan), L({ en: 'Membership started.', ar: 'بدأت العضوية.' }))} testID="lo-join" /></HRow>
        </Card> : null}
        <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Wallet credit', ar: 'رصيد المحفظة' })}</Text>
          {canCreate ? <HRow gap={2} wrap><View style={{ width: 130 }}><TextField label={L({ en: 'Wallet amount (AED)', ar: 'مبلغ المحفظة (د.إ)' })} value={w} onChangeText={setW} ltr inputMode="decimal" /></View><Button label={L({ en: 'Top up wallet', ar: 'اشحن المحفظة' })} disabled={!n(w)} onPress={() => void run(() => api.loyalty.walletAdd(cid, Math.round(n(w) * 100), 'topup', ''), L({ en: 'Wallet topped up.', ar: 'تم شحن المحفظة.' }))} testID="lo-topup" /><Button variant="secondary" label={L({ en: 'Spend from wallet', ar: 'اصرف من المحفظة' })} disabled={!n(w)} onPress={() => void run(() => api.loyalty.walletAdd(cid, Math.round(n(w) * 100), 'spend', ''), L({ en: 'Wallet charged.', ar: 'تم الخصم من المحفظة.' }))} /></HRow> : null}
          {(wal.data ?? []).slice(0, 6).map((t) => <Text key={t.id}>{t.kind} {money(t.amount_fils)} · {dateTime(t.created_at)}</Text>)}</Card>
      </> : <Text tone="text-muted">{L({ en: 'Choose a customer to see their points, packages and wallet.', ar: 'اختر عميلا لعرض نقاطه وباقاته ومحفظته.' })}</Text>}
    </Stack>
  );
}

function Setup() {
  const { L, money } = useI18n(); const errText = useErrorText(); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const [v, setV] = useState(0);
  const st = useLoad(() => api.loyalty.setting(), [v]); const tiers = useLoad(() => api.loyalty.tiers(), [v]); const pk = useLoad(() => api.loyalty.packages(), [v]); const pl = useLoad(() => api.loyalty.plans(), [v]);
  const [s, setS] = useState<LoSetting | null>(null); const cur = s ?? st.data; const [tn, setTn] = useState(''); const [tp, setTp] = useState(''); const [tm, setTm] = useState('100'); const [pn, setPn] = useState(''); const [ps, setPs] = useState(''); const [pprice, setPprice] = useState(''); const [mn, setMn] = useState(''); const [mp, setMp] = useState(''); const [md, setMd] = useState('0');
  const run = async (f: () => Promise<unknown>, ok: string) => { setErr(null); setMsg(null); try { await f(); if (ok) setMsg(ok); setS(null); setV((x) => x + 1); } catch (e) { setErr(errText(e)); } };
  if (!cur) return <Text>…</Text>;
  return (
    <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Points rules', ar: 'قواعد النقاط' })}</Text>
        <HRow gap={2} wrap><Button size="sm" variant={cur.enabled ? 'primary' : 'secondary'} label={cur.enabled ? L({ en: 'Loyalty is on', ar: 'الولاء مفعّل' }) : L({ en: 'Loyalty is off', ar: 'الولاء متوقف' })} onPress={() => setS({ ...cur, enabled: !cur.enabled })} testID="lo-toggle" />
          <View style={{ width: 120 }}><TextField label={L({ en: 'Points per AED', ar: 'نقاط لكل د.إ' })} value={String(cur.points_per_aed)} onChangeText={(t) => setS({ ...cur, points_per_aed: n(t) })} ltr inputMode="decimal" /></View><View style={{ width: 120 }}><TextField label={L({ en: 'Points per visit', ar: 'نقاط لكل زيارة' })} value={String(cur.points_per_visit)} onChangeText={(t) => setS({ ...cur, points_per_visit: Math.round(n(t)) })} ltr inputMode="numeric" /></View>
          <View style={{ width: 140 }}><TextField label={L({ en: 'Fils per 100 points', ar: 'فلس لكل 100 نقطة' })} value={String(cur.fils_per_100_points)} onChangeText={(t) => setS({ ...cur, fils_per_100_points: Math.round(n(t)) })} ltr inputMode="numeric" /></View><View style={{ width: 120 }}><TextField label={L({ en: 'Expiry (months)', ar: 'الصلاحية (أشهر)' })} value={String(cur.expiry_months)} onChangeText={(t) => setS({ ...cur, expiry_months: Math.round(n(t)) })} ltr inputMode="numeric" /></View></HRow>
        <HRow gap={2}><Button label={L({ en: 'Save rules', ar: 'احفظ القواعد' })} disabled={!s} onPress={() => void run(() => api.loyalty.saveSetting(cur), L({ en: 'Rules saved.', ar: 'تم حفظ القواعد.' }))} testID="lo-save" /><Button variant="secondary" label={L({ en: 'Expire old points', ar: 'أنهِ النقاط القديمة' })} onPress={() => void run(async () => { const c = await api.loyalty.expire(); setMsg(`${c}`); }, '')} /></HRow></Card>
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Tiers', ar: 'المستويات' })}</Text>
        {(tiers.data ?? []).map((t) => <HRow key={t.id} gap={2} wrap><Text>{t.name} · {t.min_points}+ · ×{t.multiplier_bp / 10000}</Text><Button size="sm" variant="ghost" label={L({ en: 'Delete tier', ar: 'احذف المستوى' })} accessibilityLabel={`${L({ en: 'Delete tier', ar: 'احذف المستوى' })} ${t.name}`} onPress={() => void run(() => api.loyalty.deleteTier(t.id), L({ en: 'Tier deleted.', ar: 'تم حذف المستوى.' }))} /></HRow>)}
        <HRow gap={2} wrap><View style={{ width: 130 }}><TextField label={L({ en: 'Tier name', ar: 'اسم المستوى' })} value={tn} onChangeText={setTn} /></View><View style={{ width: 120 }}><TextField label={L({ en: 'From points', ar: 'من النقاط' })} value={tp} onChangeText={setTp} ltr inputMode="numeric" /></View><View style={{ width: 130 }}><TextField label={L({ en: 'Multiplier %', ar: 'المضاعف %' })} value={tm} onChangeText={setTm} ltr inputMode="numeric" /></View>
          <Button label={L({ en: 'Add tier', ar: 'أضف مستوى' })} disabled={!tn.trim()} onPress={() => void run(() => api.loyalty.saveTier(null, { name: tn, min_points: Math.round(n(tp)), multiplier_bp: Math.round(n(tm) * 100) }), L({ en: 'Tier added.', ar: 'تمت إضافة المستوى.' }))} testID="lo-tier" /></HRow></Card>
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Package types', ar: 'أنواع الباقات' })}</Text>
        {(pk.data ?? []).map((p) => <Text key={p.id}>{p.name} · {p.sessions} · {money(p.price_fils)}</Text>)}
        <HRow gap={2} wrap><View style={{ width: 150 }}><TextField label={L({ en: 'Package name', ar: 'اسم الباقة' })} value={pn} onChangeText={setPn} /></View><View style={{ width: 100 }}><TextField label={L({ en: 'Sessions', ar: 'الجلسات' })} value={ps} onChangeText={setPs} ltr inputMode="numeric" /></View><View style={{ width: 120 }}><TextField label={L({ en: 'Price (AED)', ar: 'السعر (د.إ)' })} value={pprice} onChangeText={setPprice} ltr inputMode="decimal" /></View>
          <Button label={L({ en: 'Add package type', ar: 'أضف نوع باقة' })} disabled={!pn.trim() || !n(ps)} onPress={() => void run(() => api.loyalty.savePackage(null, { name: pn, sessions: Math.round(n(ps)), price_fils: Math.round(n(pprice) * 100), valid_days: 365, active: true }), L({ en: 'Package type added.', ar: 'تمت إضافة نوع الباقة.' }))} /></HRow></Card>
      <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Membership plans', ar: 'خطط العضوية' })}</Text>
        {(pl.data ?? []).map((p) => <Text key={p.id}>{p.name} · {money(p.monthly_fils)} · {p.discount_bp / 100}% · +{p.bonus_points}</Text>)}
        <HRow gap={2} wrap><View style={{ width: 150 }}><TextField label={L({ en: 'Plan name', ar: 'اسم الخطة' })} value={mn} onChangeText={setMn} /></View><View style={{ width: 120 }}><TextField label={L({ en: 'Monthly (AED)', ar: 'شهريا (د.إ)' })} value={mp} onChangeText={setMp} ltr inputMode="decimal" /></View><View style={{ width: 120 }}><TextField label={L({ en: 'Member discount %', ar: 'خصم الأعضاء %' })} value={md} onChangeText={setMd} ltr inputMode="decimal" /></View>
          <Button label={L({ en: 'Add plan', ar: 'أضف خطة' })} disabled={!mn.trim()} onPress={() => void run(() => api.loyalty.savePlan(null, { name: mn, monthly_fils: Math.round(n(mp) * 100), discount_bp: Math.round(n(md) * 100), bonus_points: 0, active: true }), L({ en: 'Plan added.', ar: 'تمت إضافة الخطة.' }))} /></HRow></Card>
    </Stack>
  );
}
