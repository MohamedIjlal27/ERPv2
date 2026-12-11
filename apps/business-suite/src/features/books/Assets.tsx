import { useState } from 'react';
import { View } from 'react-native';
import { parseAmount } from '@/core/money';
import { assets as assetsApi, type FixedAsset } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, Badge, Banner, Button, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const today = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);

export function Assets() {
  const { L } = useI18n(); const errText = useErrorText(); const title = L({ en: 'Fixed assets', ar: 'الأصول الثابتة' }); const me = useLoad(() => assetsApi.me(), []); const list = useLoad(() => assetsApi.assets(), []);
  const [dlg, setDlg] = useState<'new' | FixedAsset | null>(null); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const run = async () => { setBusy(true); setErr(null); setMsg(null); try { const n = await assetsApi.depreciate(today()); setMsg(n ? L({ en: `Depreciation booked for ${n} month(s).`, ar: `تم قيد الإهلاك لعدد ${n} شهر.` }) : L({ en: 'Depreciation is already up to date.', ar: 'الإهلاك محدّث بالفعل.' })); list.reload(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  return (
    <Page title={title} actions={me.data?.canPost ? <HRow gap={2}><Button variant="secondary" label={L({ en: 'Book depreciation', ar: 'قيد الإهلاك' })} loading={busy} onPress={() => void run()} testID="run-depr" /><Button label={L({ en: 'Register an asset', ar: 'تسجيل أصل' })} onPress={() => setDlg('new')} testID="new-asset" /></HRow> : undefined}>
      <Banner tone="info" body={L({ en: 'Straight-line depreciation by whole months, starting in the month of purchase. Every step is posted to the ledger. Have your accountant confirm the lives and the treatment.', ar: 'إهلاك بالقسط الثابت بالأشهر الكاملة، يبدأ في شهر الشراء. كل خطوة تُرحَّل إلى دفتر الأستاذ. اطلب من محاسبك تأكيد الأعمار والمعالجة.' })} />
      {msg ? <Banner tone="success" body={msg} /> : null}{err ? <Banner tone="danger" body={err} /> : null}
      <DataTable caption={title} rows={list.data ?? []} rowKey={(a) => a.id} loading={list.loading} onRowPress={setDlg} rowLabel={(a) => `${L({ en: 'Open asset', ar: 'فتح الأصل' })} ${a.number}`} empty={<EmptyState title={L({ en: 'No assets yet', ar: 'لا توجد أصول بعد' })} />}
        columns={[{ key: 'n', label: '#', primary: true, render: (a) => <Text weight="600" style={{ writingDirection: 'ltr' }}>{a.number}</Text> }, { key: 'a', label: L({ en: 'Asset', ar: 'الأصل' }), render: (a) => <Text>{a.name}</Text> }, { key: 'c', label: L({ en: 'Cost', ar: 'التكلفة' }), align: 'end', render: (a) => <Amount fils={a.cost_fils} /> },
          { key: 'b', label: L({ en: 'Book value', ar: 'القيمة الدفترية' }), align: 'end', render: (a) => <Amount fils={a.cost_fils - a.accumulated_fils} /> }, { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (a) => <Badge tone={a.status === 'active' ? 'success' : 'neutral'} label={a.status === 'active' ? L({ en: 'In use', ar: 'قيد الاستخدام' }) : L({ en: 'Sold', ar: 'مباع' })} /> }]} />
      {dlg === 'new' ? <NewAsset onClose={() => setDlg(null)} onSaved={() => { setDlg(null); list.reload(); }} /> : null}
      {dlg && dlg !== 'new' ? <AssetDialog asset={dlg} canPost={!!me.data?.canPost} onClose={() => setDlg(null)} onChanged={() => { setDlg(null); list.reload(); }} /> : null}
    </Page>
  );
}

function NewAsset({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [name, setName] = useState(''); const [cost, setCost] = useState(''); const [salvage, setSalvage] = useState(''); const [vat, setVat] = useState(''); const [on, setOn] = useState(today()); const [life, setLife] = useState('60'); const [from, setFrom] = useState('bank'); const [err, setErr] = useState<string | null>(null);
  const c = parseAmount(cost); const ok = name.trim() && c && c > 0 && Number(life) >= 1;
  const save = async () => { setErr(null); try { await assetsApi.register({ name, cost_fils: c ?? 0, salvage_fils: parseAmount(salvage) ?? 0, vat_fils: parseAmount(vat) ?? 0, purchased_on: on, life_months: Math.trunc(Number(life)), paid_from: from as 'bank' }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={L({ en: 'Register an asset', ar: 'تسجيل أصل' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void save()} disabled={!ok} testID="save-asset" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <TextField label={L({ en: 'Name', ar: 'الاسم' })} value={name} onChangeText={setName} /><HRow gap={3} wrap><View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'Cost (AED, before VAT)', ar: 'التكلفة (درهم، قبل الضريبة)' })} value={cost} onChangeText={setCost} ltr inputMode="decimal" /></View><View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'VAT paid (AED)', ar: 'الضريبة المدفوعة (درهم)' })} value={vat} onChangeText={setVat} ltr inputMode="decimal" /></View></HRow>
        <HRow gap={3} wrap><View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'Value at the end (AED)', ar: 'القيمة في النهاية (درهم)' })} value={salvage} onChangeText={setSalvage} ltr inputMode="decimal" /></View><View style={{ flex: 1, minWidth: 140 }}><TextField label={L({ en: 'Life (months)', ar: 'العمر (أشهر)' })} value={life} onChangeText={setLife} ltr inputMode="numeric" /></View></HRow>
        <TextField label={L({ en: 'Bought on', ar: 'تاريخ الشراء' })} value={on} onChangeText={setOn} ltr hint="YYYY-MM-DD" />
        <Select label={L({ en: 'Paid from', ar: 'مدفوع من' })} value={from} onChange={setFrom} options={[{ value: 'bank', label: L({ en: 'Bank', ar: 'البنك' }) }, { value: 'cash', label: L({ en: 'Cash', ar: 'النقد' }) }, { value: 'payable', label: L({ en: 'Owed to a supplier', ar: 'مستحق لمورد' }) }, { value: 'none', label: L({ en: 'Do not post (register only)', ar: 'بدون قيد (تسجيل فقط)' }) }]} /></Stack>
    </Dialog>
  );
}

function AssetDialog({ asset, canPost, onClose, onChanged }: { asset: FixedAsset; canPost: boolean; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [sell, setSell] = useState(false); const [on, setOn] = useState(today()); const [proceeds, setProceeds] = useState(''); const [to, setTo] = useState('bank'); const [err, setErr] = useState<string | null>(null);
  const nbv = asset.cost_fils - asset.accumulated_fils; const p = parseAmount(proceeds) ?? 0;
  const dispose = async () => { setErr(null); try { await assetsApi.dispose(asset.id, on, p, to as 'bank'); onChanged(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={`${asset.number} · ${asset.name}`} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{canPost && asset.status === 'active' ? (sell ? <Button label={L({ en: 'Confirm sale', ar: 'تأكيد البيع' })} onPress={() => void dispose()} testID="confirm-dispose" /> : <Button variant="secondary" label={L({ en: 'Sell or scrap', ar: 'بيع أو إتلاف' })} onPress={() => setSell(true)} testID="dispose-asset" />) : null}</>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <HRow justify="space-between"><Text>{L({ en: 'Cost', ar: 'التكلفة' })}</Text><Amount fils={asset.cost_fils} /></HRow><HRow justify="space-between"><Text>{L({ en: 'Depreciation so far', ar: 'الإهلاك حتى الآن' })}</Text><Amount fils={asset.accumulated_fils} /></HRow><HRow justify="space-between"><Text weight="600">{L({ en: 'Book value', ar: 'القيمة الدفترية' })}</Text><Amount fils={nbv} /></HRow>
        <Text tone="text-muted">{L({ en: 'Bought', ar: 'اشتري في' })} {asset.purchased_on} · {asset.life_months} {L({ en: 'months', ar: 'شهر' })}{asset.status === 'disposed' ? ` · ${L({ en: 'sold on', ar: 'بيع في' })} ${asset.disposed_on}` : ''}</Text>
        {sell ? <Stack gap={3}><TextField label={L({ en: 'Date', ar: 'التاريخ' })} value={on} onChangeText={setOn} ltr hint="YYYY-MM-DD" /><TextField label={L({ en: 'Proceeds (AED)', ar: 'المتحصل (درهم)' })} value={proceeds} onChangeText={setProceeds} ltr inputMode="decimal" /><Select label={L({ en: 'Received in', ar: 'مستلم في' })} value={to} onChange={setTo} options={[{ value: 'bank', label: L({ en: 'Bank', ar: 'البنك' }) }, { value: 'cash', label: L({ en: 'Cash', ar: 'النقد' }) }]} />
          <Text tone={p >= nbv ? 'success' : 'danger'}>{p >= nbv ? L({ en: 'Gain', ar: 'ربح' }) : L({ en: 'Loss', ar: 'خسارة' })}: <Amount fils={Math.abs(p - nbv)} /></Text></Stack> : null}</Stack>
    </Dialog>
  );
}
