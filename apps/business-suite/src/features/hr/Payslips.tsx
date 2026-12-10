import { useState } from 'react';
import { Platform, View } from 'react-native';
import type { Payslip } from '@/data';
import { hr } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, Banner, Button, Card, DataTable, DeniedState, Dialog, Row as HRow, Select, Stack, Tabs, Text } from '@/ui';
import { Page, useLoad } from '../common';
import { Ltr, useStaff } from './Hr1';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const monthLabel = (m: string, locale: 'en' | 'ar') => new Date(`${m.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString(locale === 'ar' ? 'ar-AE' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Payslips: everyone sees their own once the pay sheet is final; payroll staff can open any. Every open is logged. Print or save as PDF from the browser. */
export function Payslips() {
  const { L, locale } = useI18n(); const staff = useStaff(); const title = L({ en: 'Payslips', ar: 'كشوف الرواتب' }); const [tab, setTab] = useState<'mine' | 'sheets'>('mine'); const [open, setOpen] = useState<string | null>(null);
  if (staff.me && !staff.me.employeeId && !staff.me.canPayroll) return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title}>
      <Banner tone="info" body={L({ en: 'A payslip appears here when payroll finalises the month. Only you and payroll staff can open yours, and each time it is opened it is recorded.', ar: 'يظهر كشف الراتب هنا عند اعتماد الرواتب للشهر. أنت وموظفو الرواتب فقط يمكنهم فتحه، ويُسجَّل كل فتح.' })} />
      {staff.me?.canPayroll ? <Tabs label={title} value={tab} onChange={setTab} options={[{ value: 'mine', label: L({ en: 'My payslips', ar: 'كشوفي' }) }, { value: 'sheets', label: L({ en: 'Pay sheets', ar: 'كشوف الرواتب الشهرية' }) }]} /> : null}
      {tab === 'mine' || !staff.me?.canPayroll ? <Mine onOpen={setOpen} monthLabel={(m) => monthLabel(m, locale)} /> : <Sheets onOpen={setOpen} monthLabel={(m) => monthLabel(m, locale)} />}
      {open ? <Slip lineId={open} onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}

function Mine({ onOpen, monthLabel: ml }: { onOpen: (id: string) => void; monthLabel: (m: string) => string }) {
  const { L } = useI18n(); const list = useLoad(() => hr.myPayslips(), []);
  return <DataTable caption={L({ en: 'My payslips', ar: 'كشوفي' })} rows={list.data ?? []} rowKey={(r) => r.id} loading={list.loading} onRowPress={(r) => onOpen(r.id)} rowLabel={(r) => `${L({ en: 'Open payslip', ar: 'فتح كشف' })} ${ml(r.month)}`} empty={L({ en: 'No payslips yet.', ar: 'لا توجد كشوف بعد.' })} columns={[{ key: 'm', label: L({ en: 'Month', ar: 'الشهر' }), primary: true, render: (r) => <Text weight="600" tone="accent">{ml(r.month)}</Text> }]} />;
}

function Sheets({ onOpen, monthLabel: ml }: { onOpen: (id: string) => void; monthLabel: (m: string) => string }) {
  const { L } = useI18n(); const sheets = useLoad(() => hr.paySheets(), []); const [sel, setSel] = useState(''); const people = useLoad(() => (sel ? hr.payslipsOfSheet(sel) : Promise.resolve([])), [sel]);
  return (
    <Stack gap={3}>
      <Card><Select label={L({ en: 'Pay sheet', ar: 'كشف الرواتب' })} value={sel} onChange={setSel} placeholder={L({ en: '(choose a month)', ar: '(اختر شهرًا)' })} options={(sheets.data ?? []).map((s) => ({ value: s.id, label: `${ml(s.month)}${s.status === 'draft' ? ` · ${L({ en: 'draft', ar: 'مسودة' })}` : ''}` }))} /></Card>
      {sel ? <DataTable caption={L({ en: 'People on this sheet', ar: 'الموظفون في هذا الكشف' })} rows={people.data ?? []} rowKey={(r) => r.id} loading={people.loading} onRowPress={(r) => onOpen(r.id)} rowLabel={(r) => `${L({ en: 'Open payslip of', ar: 'فتح كشف' })} ${r.name}`} columns={[{ key: 'n', label: L({ en: 'Person', ar: 'الموظف' }), primary: true, render: (r) => <Text weight="600" tone="accent">{r.name}</Text> }]} /> : null}
    </Stack>
  );
}

function Slip({ lineId, onClose }: { lineId: string; onClose: () => void }) {
  const { L, locale, money } = useI18n(); const slip = useLoad(() => hr.payslip(lineId), [lineId]); const [lang, setLang] = useState<'en' | 'ar' | 'both'>(locale);
  const p = slip.data;
  const print = (x: Payslip) => {
    if (Platform.OS !== 'web') return; const both = lang === 'both'; const ar = lang === 'ar'; const t = (e: string, a: string) => (both ? `${esc(e)} / ${esc(a)}` : ar ? esc(a) : esc(e)); const w = window.open('', '_blank', 'width=800,height=1000'); if (!w) return;
    const row = (e: string, a: string, v: string, strong = false) => `<tr${strong ? ' class="net"' : ''}><td>${t(e, a)}</td><td class="n">${esc(v)}</td></tr>`;
    w.document.write(`<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(x.employee.name_en)} ${esc(x.month.slice(0, 7))}</title><style>body{font:14px system-ui,'IBM Plex Sans Arabic',sans-serif;margin:32px;color:#14181f}table{width:100%;border-collapse:collapse;margin:14px 0}td,th{padding:6px 8px;border-bottom:1px solid #d9dee6;text-align:start}.n{text-align:end;font-variant-numeric:tabular-nums}.net td{font-weight:700;border-top:2px solid #14181f}h1{font-size:20px;margin:0 0 4px}small{color:#4a5563}</style></head><body>
      <h1>${t('Payslip', 'كشف راتب')} · ${esc(monthLabel(x.month, ar ? 'ar' : 'en'))}</h1><small>${esc(x.company)}</small>
      <table><tr><td>${t('Name', 'الاسم')}</td><td>${esc(ar && x.employee.name_ar ? x.employee.name_ar : x.employee.name_en)}</td></tr><tr><td>${t('Employee number', 'الرقم الوظيفي')}</td><td>${esc(x.employee.number || '–')}</td></tr><tr><td>${t('Department', 'القسم')}</td><td>${esc(x.employee.department ?? '–')}</td></tr><tr><td>${t('Position', 'المنصب')}</td><td>${esc(x.employee.position ?? '–')}</td></tr></table>
      <table>${row('Basic salary', 'الراتب الأساسي', money(x.basic_fils))}${row('Allowances', 'البدلات', money(x.allowances_fils))}${row('Deductions', 'الاستقطاعات', `-${money(x.deductions_fils)}`)}${row('Net pay', 'صافي الراتب', money(x.net_fils), true)}</table>
      ${x.unpaid_days ? `<p>${t('Unpaid leave days in the month', 'أيام الإجازة بدون راتب في الشهر')}: ${esc(x.unpaid_days)}</p>` : ''}${x.status === 'draft' ? `<p><b>${t('DRAFT: not final', 'مسودة: غير نهائي')}</b></p>` : ''}
      <small>${t('Prepared from the company pay sheet. Amounts in AED.', 'أُعد من كشف رواتب الشركة. المبالغ بالدرهم.')}</small><script>window.onload=function(){window.print()}</script></body></html>`); w.document.close();
  };
  return (
    <Dialog title={p ? `${L({ en: 'Payslip', ar: 'كشف راتب' })} · ${monthLabel(p.month, locale)}` : L({ en: 'Payslip', ar: 'كشف راتب' })} size="md" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{p ? <Button label={L({ en: 'Print or save as PDF', ar: 'طباعة أو حفظ PDF' })} onPress={() => print(p)} testID="print-payslip" /> : null}</>}>
      {slip.error ? <Banner tone="danger" body={L({ en: 'This payslip is not available to you.', ar: 'كشف الراتب هذا غير متاح لك.' })} /> : null}
      {p ? <Stack gap={3}>
        <Text>{locale === 'ar' && p.employee.name_ar ? p.employee.name_ar : p.employee.name_en} · <Ltr>{p.employee.number || '–'}</Ltr> · {p.employee.department ?? '–'}{p.employee.position ? ` · ${p.employee.position}` : ''}</Text>
        {p.status === 'draft' ? <Banner tone="warning" body={L({ en: 'This pay sheet is still a draft.', ar: 'كشف الرواتب هذا ما زال مسودة.' })} /> : null}
        <HRow justify="space-between"><Text>{L({ en: 'Basic salary', ar: 'الراتب الأساسي' })}</Text><Amount fils={p.basic_fils} /></HRow>
        <HRow justify="space-between"><Text>{L({ en: 'Allowances', ar: 'البدلات' })}</Text><Amount fils={p.allowances_fils} /></HRow>
        <HRow justify="space-between"><Text>{L({ en: 'Deductions', ar: 'الاستقطاعات' })}</Text><Amount fils={-p.deductions_fils} /></HRow>
        <HRow justify="space-between"><Text variant="h3" level={3}>{L({ en: 'Net pay', ar: 'صافي الراتب' })}</Text><Amount fils={p.net_fils} variant="h3" /></HRow>
        {p.unpaid_days ? <Text tone="text-muted">{L({ en: 'Unpaid leave days in the month', ar: 'أيام الإجازة بدون راتب في الشهر' })}: <Ltr>{p.unpaid_days}</Ltr></Text> : null}
        <View style={{ maxWidth: 260 }}><Select label={L({ en: 'Language of the printout', ar: 'لغة المطبوعة' })} value={lang} onChange={(v) => setLang(v as 'en')} options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }, { value: 'both', label: L({ en: 'Both', ar: 'الاثنتان' }) }]} /></View>
      </Stack> : <Text tone="text-muted">…</Text>}
    </Dialog>
  );
}
