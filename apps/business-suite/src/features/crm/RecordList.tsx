import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Download, Plus } from 'lucide-react-native';
import { scoreBand } from '@/core/scoring';
import { api, ApiError, extras, type ObjectName, type Row } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DataTable, DeniedState, Dialog, Row as HRow, Select, Stack, Text, TextField, useTheme, type Column } from '@/ui';
import { download, Page, RecordForm, useErrorText, useLayoutFields, useLoad, useLookups } from '../common';
import { KINDS, OBJ, SOURCES, STATUSES, label as optLabel } from './config';
import { useSession } from '../session';

export const statusTone = (s: string): 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent' => ({ new: 'info', working: 'accent', nurturing: 'warning', qualified: 'success', unqualified: 'neutral', converted: 'success', draft: 'neutral', sent: 'info', accepted: 'success', rejected: 'danger', expired: 'warning' } as const)[s as 'new'] ?? 'neutral';
export const bandTone = (score: number) => ({ hot: 'danger', warm: 'warning', cold: 'neutral' } as const)[scoreBand(score)];

export function RecordList({ object, preset }: { object: ObjectName; preset?: Record<string, unknown> }) {
  const { L, money, locale } = useI18n(); const { c } = useTheme(); const router = useRouter(); const { session } = useSession(); const errText = useErrorText();
  const cfg = OBJ[object]; const lk = useLookups(); const layoutFields = useLayoutFields(object);
  const rows = useLoad(() => api.list(object), [object]);
  const defs = useLoad(() => api.customFields(object), [object]);
  const views = useLoad(() => extras.savedViews(object).catch(() => []), [object]); const [viewName, setViewName] = useState(''); const [shareView, setShareView] = useState(false);
  const [q, setQ] = useState(''); const [mine, setMine] = useState(false); const [filter, setFilter] = useState(''); const [creating, setCreating] = useState(false);
  const [dupes, setDupes] = useState<{ id: string; score: number }[] | null>(null); const [serverError, setServerError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const pending = useRef<null | { changes: Record<string, unknown>; custom: Record<string, unknown> }>(null);
  const canCreate = !!session?.can[object]?.create && object !== 'quote';
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows.data ?? []).filter((r) => (!mine || r.owner_id === session?.user.id) && (!needle || cfg.searchKeys.some((k) => String(r[k] ?? '').toLowerCase().includes(needle)))
      && (!filter || (object === 'lead' ? r.status === filter : object === 'opportunity' ? r.stage_id === filter : object === 'quote' ? r.status === filter : object === 'activity' ? r.kind === filter : true)));
  }, [rows.data, q, mine, filter, session, cfg, object]);

  const money_ = (r: Row, k: string) => (k in r ? <Text weight="600">{money(r[k] as number)}</Text> : <Text tone="text-muted" style={{ fontStyle: 'italic' }}>{L({ en: 'No access', ar: 'لا صلاحية' })}</Text>);
  const owner = (r: Row) => <Text>{lk.user(r.owner_id)}</Text>;
  const cols: Column<Row>[] = ({
    lead: [
      { key: 'name', label: L({ en: 'Name', ar: 'الاسم' }), render: (r) => <Text weight="600" tone="accent">{cfg.title(r) || '–'}</Text>, sort: (r) => cfg.title(r) },
      { key: 'company', label: L({ en: 'Company', ar: 'الشركة' }), render: (r) => <Text>{String(r.company_name ?? '')}</Text>, sort: (r) => String(r.company_name ?? '') },
      { key: 'status', label: L({ en: 'Status', ar: 'الحالة' }), render: (r) => <Badge label={optLabel(STATUSES, r.status, L)} tone={statusTone(String(r.status))} />, sort: (r) => String(r.status) },
      { key: 'score', label: L({ en: 'Score', ar: 'الدرجة' }), hideOnPhone: true, render: (r) => (typeof r.score === 'number' ? <Badge label={String(r.score)} tone={bandTone(r.score)} /> : <Text tone="text-muted">–</Text>), sort: (r) => (typeof r.score === 'number' ? r.score : null) },
      { key: 'source', label: L({ en: 'Source', ar: 'المصدر' }), hideOnPhone: true, render: (r) => <Text>{optLabel(SOURCES, r.source, L)}</Text> },
      { key: 'owner', label: L({ en: 'Owner', ar: 'المالك' }), render: owner, sort: (r) => lk.user(r.owner_id) },
    ],
    account: [
      { key: 'name', label: L({ en: 'Account', ar: 'الحساب' }), render: (r) => <Text weight="600" tone="accent">{String(r.name)}</Text>, sort: (r) => String(r.name) },
      { key: 'industry', label: L({ en: 'Industry', ar: 'القطاع' }), render: (r) => <Text>{String(r.industry ?? '')}</Text> }, { key: 'city', label: L({ en: 'City', ar: 'المدينة' }), hideOnPhone: true, render: (r) => <Text>{String(r.billing_city ?? '')}</Text> },
      { key: 'employees', label: L({ en: 'Employees', ar: 'الموظفون' }), align: 'end', hideOnPhone: true, render: (r) => <Text>{r.employees === null || r.employees === undefined ? '–' : String(r.employees)}</Text>, sort: (r) => (typeof r.employees === 'number' ? r.employees : null) },
      { key: 'owner', label: L({ en: 'Owner', ar: 'المالك' }), render: owner, sort: (r) => lk.user(r.owner_id) },
    ],
    contact: [
      { key: 'name', label: L({ en: 'Name', ar: 'الاسم' }), render: (r) => <Text weight="600" tone="accent">{cfg.title(r) || '–'}</Text>, sort: (r) => cfg.title(r) },
      { key: 'account', label: L({ en: 'Account', ar: 'الحساب' }), render: (r) => <Text>{lk.account(r.account_id)}</Text> }, { key: 'title', label: L({ en: 'Title', ar: 'المسمى' }), hideOnPhone: true, render: (r) => <Text>{String(r.title ?? '')}</Text> },
      { key: 'email', label: L({ en: 'Email', ar: 'البريد' }), hideOnPhone: true, render: (r) => <Text style={{ writingDirection: 'ltr' }}>{String(r.email ?? '')}</Text> }, { key: 'owner', label: L({ en: 'Owner', ar: 'المالك' }), render: owner },
    ],
    opportunity: [
      { key: 'name', label: L({ en: 'Opportunity', ar: 'الفرصة' }), render: (r) => <Text weight="600" tone="accent">{String(r.name)}</Text>, sort: (r) => String(r.name) },
      { key: 'account', label: L({ en: 'Account', ar: 'الحساب' }), render: (r) => <Text>{lk.account(r.account_id)}</Text> },
      { key: 'stage', label: L({ en: 'Stage', ar: 'المرحلة' }), render: (r) => { const s = lk.stage(r.stage_id); return <Badge label={s ? (locale === 'ar' ? s.name.ar : s.name.en) : ''} tone={s?.is_won ? 'success' : s?.is_closed ? 'danger' : 'accent'} />; }, sort: (r) => lk.stage(r.stage_id)?.position ?? 0 },
      { key: 'amount', label: L({ en: 'Amount', ar: 'المبلغ' }), align: 'end', render: (r) => money_(r, 'amount'), sort: (r) => (typeof r.amount === 'number' ? r.amount : null) },
      { key: 'close', label: L({ en: 'Close date', ar: 'تاريخ الإغلاق' }), hideOnPhone: true, render: (r) => <Text style={{ writingDirection: 'ltr' }}>{String(r.close_date)}</Text>, sort: (r) => String(r.close_date) }, { key: 'owner', label: L({ en: 'Owner', ar: 'المالك' }), hideOnPhone: true, render: owner },
    ],
    quote: [
      { key: 'number', label: L({ en: 'Quote', ar: 'عرض السعر' }), render: (r) => <Text weight="600" tone="accent" style={{ writingDirection: 'ltr' }}>{String(r.number)}</Text>, sort: (r) => String(r.number) },
      { key: 'account', label: L({ en: 'Account', ar: 'الحساب' }), render: (r) => <Text>{lk.account(r.account_id)}</Text> },
      { key: 'status', label: L({ en: 'Status', ar: 'الحالة' }), render: (r) => <Badge label={optLabel(STATUSES, r.status, L) || String(r.status)} tone={statusTone(String(r.status))} /> },
      { key: 'total', label: L({ en: 'Total (incl. VAT)', ar: 'الإجمالي (شامل الضريبة)' }), align: 'end', render: (r) => money_(r, 'grand_total') }, { key: 'exp', label: L({ en: 'Expires', ar: 'ينتهي' }), hideOnPhone: true, render: (r) => <Text>{String(r.expires_on)}</Text> },
    ],
    product: [
      { key: 'sku', label: 'SKU', render: (r) => <Text weight="600" tone="accent" style={{ writingDirection: 'ltr' }}>{String(r.sku)}</Text>, sort: (r) => String(r.sku) },
      { key: 'name', label: L({ en: 'Name', ar: 'الاسم' }), render: (r) => <Text>{locale === 'ar' && r.name_ar ? String(r.name_ar) : String(r.name_en)}</Text> }, { key: 'family', label: L({ en: 'Family', ar: 'الفئة' }), hideOnPhone: true, render: (r) => <Text>{String(r.family ?? '')}</Text> },
      { key: 'price', label: L({ en: 'Price', ar: 'السعر' }), align: 'end', render: (r) => money_(r, 'unit_price') }, { key: 'cost', label: L({ en: 'Cost', ar: 'التكلفة' }), align: 'end', hideOnPhone: true, render: (r) => ('cost' in r ? <Text>{money(r.cost as number)}</Text> : <Text tone="text-muted">–</Text>) },
    ],
    activity: [
      { key: 'subject', label: L({ en: 'Subject', ar: 'الموضوع' }), render: (r) => <Text weight="600" tone="accent">{String(r.subject)}</Text>, sort: (r) => String(r.subject) },
      { key: 'kind', label: L({ en: 'Type', ar: 'النوع' }), render: (r) => <Text>{optLabel(KINDS, r.kind, L)}</Text> }, { key: 'due', label: L({ en: 'Due', ar: 'الاستحقاق' }), render: (r) => <Text>{r.due_date ? String(r.due_date) : '–'}</Text>, sort: (r) => (r.due_date ? String(r.due_date) : null) },
      { key: 'done', label: L({ en: 'Status', ar: 'الحالة' }), render: (r) => <Badge label={r.done_at ? L({ en: 'Done', ar: 'منجز' }) : L({ en: 'Open', ar: 'مفتوح' })} tone={r.done_at ? 'success' : 'warning'} /> }, { key: 'owner', label: L({ en: 'Owner', ar: 'المالك' }), hideOnPhone: true, render: owner },
    ],
  } as Record<ObjectName, Column<Row>[]>)[object];

  const filterOptions = object === 'lead' ? STATUSES.map((s) => ({ value: s.value, label: L(s.label) })) : object === 'opportunity' ? lk.stages.map((s) => ({ value: s.id, label: locale === 'ar' ? s.name.ar : s.name.en })) : object === 'quote' ? ['draft', 'sent', 'accepted', 'rejected', 'expired'].map((s) => ({ value: s, label: s })) : object === 'activity' ? KINDS.map((s) => ({ value: s.value, label: L(s.label) })) : [];

  const create = async (changes: Record<string, unknown>, custom: Record<string, unknown>, force = false) => {
    setBusy(true); setServerError(null);
    try {
      if (!force && (object === 'lead' || object === 'contact' || object === 'account')) {
        const d = await api.duplicates(object, changes);
        if (d.length) { setDupes(d); setBusy(false); pending.current = { changes, custom }; return; }
      }
      const id = await api.create(object, { ...changes, ...(Object.keys(custom).length ? { custom } : {}), ...(preset ?? {}) });
      setCreating(false); router.push(`${cfg.route}/${id}` as never);
    } catch (e) { setServerError(errText(e)); } finally { setBusy(false); }
  };
  const exportCsv = async () => { try { download(`${object}s.csv`, await api.exportCsv(object)); } catch (e) { setServerError(errText(e instanceof ApiError ? e : e)); } };

  if (rows.error === 'FORBIDDEN') return <Page title={L(cfg.plural)}><DeniedState /></Page>;
  return (
    <Page title={L(cfg.plural)} actions={<>
      <Button variant="secondary" size="md" icon={<Download size={16} color={c.text} />} label={L({ en: 'Export CSV', ar: 'تصدير CSV' })} onPress={exportCsv} />
      {canCreate ? <Button icon={<Plus size={16} color={c['on-accent']} />} label={L({ en: `New ${cfg.label.en.toLowerCase()}`, ar: `${cfg.label.ar} جديد` })} onPress={() => { setCreating(true); setDupes(null); setServerError(null); }} testID="new-record" /> : null}
    </>}>
      <Card><HRow gap={3} wrap align="flex-end">
        <View style={{ flexGrow: 1, flexBasis: 220 }}><TextField label={L({ en: 'Search', ar: 'بحث' })} value={q} onChangeText={setQ} placeholder={L({ en: 'Name, email, phone…', ar: 'الاسم، البريد، الهاتف…' })} /></View>
        {filterOptions.length ? <View style={{ flexBasis: 200 }}><Select label={L({ en: 'Filter', ar: 'تصفية' })} value={filter} onChange={setFilter} options={filterOptions} placeholder={L({ en: 'All', ar: 'الكل' })} /></View> : null}
        <Checkbox label={L({ en: 'Only mine', ar: 'سجلاتي فقط' })} checked={mine} onChange={setMine} />
      </HRow>
        <HRow gap={2} wrap align="flex-end">
          <View style={{ flexBasis: 220 }}><Select label={L({ en: 'Saved views', ar: 'العروض المحفوظة' })} value="" onChange={(id) => { const v = (views.data ?? []).find((x) => x.id === id); if (v) { const c = v.config as { q?: string; filter?: string; mine?: boolean }; setQ(c.q ?? ''); setFilter(c.filter ?? ''); setMine(!!c.mine); } }} options={(views.data ?? []).map((v) => ({ value: v.id, label: v.shared ? `${v.name} (${L({ en: 'team', ar: 'الفريق' })})` : v.name }))} placeholder={(views.data ?? []).length ? L({ en: 'Pick a view', ar: 'اختر عرضًا' }) : L({ en: 'None saved', ar: 'لا شيء محفوظ' })} /></View>
          <View style={{ flexBasis: 180 }}><TextField label={L({ en: 'Name this view', ar: 'سمِّ هذا العرض' })} value={viewName} onChangeText={setViewName} /></View>
          {session?.isAdmin ? <Checkbox label={L({ en: 'Share with the team', ar: 'شارك مع الفريق' })} checked={shareView} onChange={setShareView} /> : null}
          <Button variant="secondary" size="md" label={L({ en: 'Save view', ar: 'حفظ العرض' })} disabled={!viewName.trim()} onPress={() => { void extras.saveView({ object, name: viewName, config: { q, filter, mine }, shared: shareView }).then(() => { setViewName(''); views.reload(); }).catch((e) => setServerError(errText(e))); }} />
          {(views.data ?? []).some((v) => v.owner_id === session?.user.id || session?.isAdmin) ? <Button variant="ghost" size="md" label={L({ en: 'Delete views', ar: 'حذف العروض' })} onPress={() => { void Promise.all((views.data ?? []).filter((v) => v.owner_id === session?.user.id || session?.isAdmin).map((v) => extras.deleteView(v.id))).then(() => views.reload()); }} /> : null}
        </HRow></Card>
      {serverError && !creating ? <Banner tone="danger" body={serverError} /> : null}
      <Text variant="caption" tone="text-muted" nativeID="count">{L({ en: `${filtered.length} of ${rows.data?.length ?? 0} shown`, ar: `${filtered.length} من ${rows.data?.length ?? 0}` })}</Text>
      <DataTable caption={L(cfg.plural)} columns={cols} rows={filtered} rowKey={(r) => r.id} loading={rows.loading} onRowPress={(r) => router.push(`${cfg.route}/${r.id}` as never)} rowLabel={(r) => `${L({ en: 'Open', ar: 'فتح' })} ${cfg.title(r)}`}
        empty={<View style={{ alignItems: 'center', gap: 8, padding: 24 }}><Text variant="h3">{q || filter ? L({ en: 'No matches', ar: 'لا توجد نتائج' }) : L({ en: `No ${cfg.plural.en.toLowerCase()} yet`, ar: `لا توجد ${cfg.plural.ar} بعد` })}</Text><Text tone="text-muted">{q || filter ? L({ en: 'Try a different search or filter.', ar: 'جرّب بحثًا أو تصفية مختلفة.' }) : canCreate ? L({ en: 'Create the first one, or import a CSV file.', ar: 'أنشئ أول سجل أو استورد ملف CSV.' }) : L({ en: 'Records you may see will appear here.', ar: 'ستظهر هنا السجلات التي يمكنك رؤيتها.' })}</Text></View>} />
      {creating ? (
        <Dialog title={L({ en: `New ${cfg.label.en.toLowerCase()}`, ar: `${cfg.label.ar} جديد` })} onClose={() => setCreating(false)} size="lg">
          {dupes ? (
            <Banner tone="warning" title={L({ en: 'This looks like a record you already have', ar: 'يبدو أن هذا سجل موجود لديك' })} body={dupes.map((d) => { const r = [...(rows.data ?? []), ...lk.contacts].find((x) => x.id === d.id); return `${r ? (OBJ[object].title(r) || '…') : d.id} (${d.score}%)`; }).join(', ')}
              action={<HRow gap={2} wrap><Button size="sm" variant="secondary" label={L({ en: 'Create anyway', ar: 'أنشئ على أي حال' })} onPress={() => pending.current && void create(pending.current.changes, pending.current.custom, true)} /><Button size="sm" variant="ghost" label={L({ en: 'Keep editing', ar: 'تابع التعديل' })} onPress={() => setDupes(null)} /></HRow>} />
          ) : null}
          <RecordForm fields={layoutFields} customDefs={defs.data ?? []} lookups={lk} onSubmit={(c1, c2) => void create(c1, c2)} onCancel={() => setCreating(false)} submitLabel={L({ en: 'Create', ar: 'إنشاء' })} serverError={serverError} busy={busy} />
        </Dialog>
      ) : null}
    </Page>
  );
}
