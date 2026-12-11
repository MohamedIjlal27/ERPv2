import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { applyLayout, pickLayout, type LayoutField } from '@/core/layout';
import { api } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Card, Checkbox, DeniedState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { OBJ } from '../crm/config';
import { useSession } from '../session';

const OBJECTS = ['lead', 'account', 'contact', 'opportunity'] as const;

/** Administrators: arrange the form of a CRM object, for everyone or for one role. A hidden field is only hidden on screen; use field-level security to keep data from someone. */
export function Layouts() {
  const { L } = useI18n(); const { session } = useSession(); const errText = useErrorText(); const title = L({ en: 'Page layouts', ar: 'تخطيط الصفحات' });
  const layouts = useLoad(() => api.layouts(), []); const roles = useLoad(() => api.roles(), []);
  const [object, setObject] = useState<(typeof OBJECTS)[number]>('lead'); const [role, setRole] = useState(''); const [rows, setRows] = useState<LayoutField[]>([]); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const base = OBJ[object].fields; const own = layouts.data?.find((l) => l.object === object && (l.role_id ?? '') === role);
  // what the form shows now for this choice: the saved layout (this role or default), else the built-in order
  useEffect(() => { const eff = applyLayout(base, own ?? undefined); setRows(eff.map((f) => { const sav = own?.fields.find((x) => x.key === f.key); return { key: f.key, hidden: sav?.hidden === true, required: f.required === true, heading_en: sav?.heading_en ?? '', heading_ar: sav?.heading_ar ?? '' }; })); }, [object, role, layouts.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!session?.isAdmin) return <Page title={title}><DeniedState /></Page>;
  const lock = (k: string) => base.find((f) => f.key === k)?.required === true;
  const set = (i: number, p: Partial<LayoutField>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rows.length) return; const c = [...rows]; [c[i], c[j]] = [c[j]!, c[i]!]; setRows(c); };
  const run = async (f: () => Promise<unknown>, ok: string) => { setErr(null); setMsg(null); try { await f(); layouts.reload(); setMsg(ok); } catch (e) { setErr(errText(e)); } };
  const clean = rows.map((r) => ({ key: r.key, ...(r.hidden ? { hidden: true } : {}), ...(r.required && !lock(r.key) ? { required: true } : {}), ...(r.heading_en?.trim() ? { heading_en: r.heading_en.trim() } : {}), ...(r.heading_ar?.trim() ? { heading_ar: r.heading_ar.trim() } : {}) }));
  const eff = pickLayout(layouts.data ?? [], object, role || null);
  return (
    <Page title={title}>
      {err ? <Banner tone="danger" body={err} /> : null}{msg ? <Banner tone="success" body={msg} /> : null}
      <HRow gap={3} wrap align="flex-end"><View style={{ minWidth: 200 }}><Select label={L({ en: 'Object', ar: 'الكائن' })} value={object} onChange={(v) => setObject(v as typeof object)} options={OBJECTS.map((o) => ({ value: o, label: L(OBJ[o].label) }))} /></View>
        <View style={{ minWidth: 240 }}><Select label={L({ en: 'For', ar: 'لـ' })} value={role} onChange={setRole} options={[{ value: '', label: L({ en: 'Everyone (default)', ar: 'الجميع (الافتراضي)' }) }, ...(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))]} /></View></HRow>
      {!own && role && eff ? <Text tone="text-muted">{L({ en: 'This role has no layout of its own yet; it uses the default. Save to give it one.', ar: 'ليس لهذا الدور تخطيط خاص بعد، ويستخدم الافتراضي. احفظ لإنشاء تخطيط له.' })}</Text> : null}
      <Card style={{ gap: 8 }}>{rows.map((r, i) => { const f = base.find((x) => x.key === r.key)!; return (
        <Stack key={r.key} gap={1}><HRow gap={2} wrap align="flex-end"><View style={{ flexBasis: 170, flexGrow: 1 }}><Text weight="600">{L(f.label)}</Text></View>
          <Button size="sm" variant="ghost" label="↑" accessibilityLabel={`${L({ en: 'Move up', ar: 'تحريك لأعلى' })} ${L(f.label)}`} disabled={i === 0} onPress={() => move(i, -1)} /><Button size="sm" variant="ghost" label="↓" accessibilityLabel={`${L({ en: 'Move down', ar: 'تحريك لأسفل' })} ${L(f.label)}`} disabled={i === rows.length - 1} onPress={() => move(i, 1)} />
          <Checkbox label={L({ en: 'Hidden', ar: 'مخفي' })} checked={r.hidden === true} onChange={(v) => set(i, { hidden: v })} disabled={lock(r.key)} />
          <Checkbox label={L({ en: 'Required', ar: 'مطلوب' })} checked={r.required === true} onChange={(v) => set(i, { required: v })} disabled={lock(r.key)} /></HRow>
          <HRow gap={2} wrap><View style={{ flexBasis: 200, flexGrow: 1 }}><TextField label={`${L({ en: 'Section heading above (English)', ar: 'عنوان القسم أعلاه (إنجليزي)' })} · ${L(f.label)}`} value={r.heading_en ?? ''} onChangeText={(v) => set(i, { heading_en: v })} /></View><View style={{ flexBasis: 200, flexGrow: 1 }}><TextField label={`${L({ en: 'Section heading above (Arabic)', ar: 'عنوان القسم أعلاه (عربي)' })} · ${L(f.label)}`} value={r.heading_ar ?? ''} onChangeText={(v) => set(i, { heading_ar: v })} /></View></HRow></Stack>); })}</Card>
      <HRow gap={2}><Button label={L({ en: 'Save layout', ar: 'حفظ التخطيط' })} onPress={() => void run(() => api.saveLayout(object, role || null, clean), L({ en: 'Layout saved.', ar: 'تم حفظ التخطيط.' }))} testID="save-layout" />
        {own ? <Button variant="ghost" label={L({ en: 'Remove this layout', ar: 'إزالة هذا التخطيط' })} onPress={() => void run(() => api.deleteLayout(object, role || null), L({ en: 'Layout removed.', ar: 'تمت إزالة التخطيط.' }))} /> : null}</HRow>
      <Text variant="caption" tone="text-muted">{L({ en: 'Fields that the form always needs cannot be hidden or made optional. Custom fields keep their own order.', ar: 'الحقول التي يحتاجها النموذج دائما لا يمكن إخفاؤها أو جعلها اختيارية. تحتفظ الحقول المخصصة بترتيبها.' })}</Text>
    </Page>
  );
}
