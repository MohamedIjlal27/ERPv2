import { useState } from 'react';
import { View } from 'react-native';
import { api, MODULES, type ModuleFlags, type ModuleKey, type UserRow } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Checkbox, DeniedState, Row as HRow, Select, Skeleton, Stack, Text } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { useSession } from '../session';

const NAME: Record<ModuleKey, { en: string; ar: string; en2: string; ar2: string }> = {
  crm: { en: 'CRM', ar: 'العملاء', en2: 'Leads, accounts, deals, quotes, design studio, loyalty, bookings', ar2: 'العملاء المحتملون والحسابات والصفقات وعروض الأسعار والتصميم والولاء والحجوزات' },
  hr: { en: 'HR', ar: 'الموارد البشرية', en2: 'People, time off, attendance, recruitment, payroll', ar2: 'الموظفون والإجازات والحضور والتوظيف والرواتب' },
  shop: { en: 'Shop', ar: 'المتجر', en2: 'Products, orders, inventory, storefront', ar2: 'المنتجات والطلبات والمخزون والمتجر' },
  desk: { en: 'Support', ar: 'الدعم', en2: 'Tickets and the knowledge base', ar2: 'التذاكر وقاعدة المعرفة' },
  buy: { en: 'Buy', ar: 'المشتريات', en2: 'Suppliers and purchase orders', ar2: 'الموردون وأوامر الشراء' },
  make: { en: 'Make', ar: 'التصنيع', en2: 'Recipes and production orders', ar2: 'الوصفات وأوامر الإنتاج' },
  projects: { en: 'Projects', ar: 'المشاريع', en2: 'Projects, tasks and time', ar2: 'المشاريع والمهام والوقت' },
  marketing: { en: 'Marketing', ar: 'التسويق', en2: 'Email campaigns', ar2: 'حملات البريد' },
  books: { en: 'Books', ar: 'الحسابات', en2: 'Journal, reports, invoices, assets, bank', ar2: 'اليومية والتقارير والفواتير والأصول والبنك' },
};

export function Access() {
  const { L } = useI18n(); const errText = useErrorText(); const { session } = useSession(); const isAdmin = !!session?.isAdmin;
  const company = useLoad(() => api.companyModules(), []); const users = useLoad(() => api.adminUsers().catch(() => [] as UserRow[]), []);
  const [uid, setUid] = useState(''); const [err, setErr] = useState<string | null>(null);
  const act = async (f: () => Promise<void>) => { setErr(null); try { await f(); company.reload(); users.reload(); } catch (e) { setErr(errText(e)); } };
  if (!session?.canManageAccess) return <Page title={L({ en: 'Modules and access', ar: 'الوحدات والوصول' })}><DeniedState /></Page>;
  const list = users.data ?? []; const u = list.find((x) => x.id === (uid || list[0]?.id)) ?? null; const cm = company.data;
  const locked = !!u && !isAdmin && (u.is_admin || !!u.can_manage_access || u.id === session.user.id);
  const flag = (m: ModuleKey): ModuleFlags => ({ web: u?.modules?.[m]?.web ?? true, mobile: u?.modules?.[m]?.mobile ?? true, desktop: u?.modules?.[m]?.desktop ?? true });
  const setU = (m: ModuleKey, p: Partial<ModuleFlags>) => u && void act(() => api.setUserModule(u.id, m, { ...flag(m), ...p }));
  return (
    <Page title={L({ en: 'Modules and access', ar: 'الوحدات والوصول' })}>
      <Banner tone="info" body={L({ en: 'Switch whole modules on or off for the company, on the web, in the mobile app and in the installed desktop app. Then decide, person by person, which of the allowed modules they can open and where. A person needs both switches on. What they can do inside a module is set by their permission sets.', ar: 'شغّل وحدات كاملة أو أوقفها للشركة، على الويب وفي تطبيق الجوال. ثم حدد لكل شخص أي الوحدات المسموحة يفتحها وأين. يلزم تشغيل المفتاحين معا. وما يستطيع فعله داخل الوحدة تحدده مجموعات صلاحياته.' })} />
      {err ? <Banner tone="danger" body={err} /> : null}
      <Card style={{ gap: 8 }}>
        <Text variant="h3" level={2}>{L({ en: 'Company modules', ar: 'وحدات الشركة' })}</Text>
        {!isAdmin ? <Text tone="text-muted">{L({ en: 'Only an administrator can change these.', ar: 'المسؤول فقط يغيّر هذه.' })}</Text> : null}
        {!cm ? <Skeleton height={120} /> : MODULES.map((m) => (
          <HRow key={m} justify="space-between" wrap gap={3} style={{ paddingVertical: 4 }}>
            <View style={{ flexShrink: 1, minWidth: 180 }}><Text weight="600">{L(NAME[m])}</Text><Text variant="caption" tone="text-muted">{L({ en: NAME[m].en2, ar: NAME[m].ar2 })}</Text></View>
            <HRow gap={3}><Checkbox label={`${L(NAME[m])} ${L({ en: 'on the web', ar: 'على الويب' })}`} checked={cm[m].web} disabled={!isAdmin} onChange={(v) => void act(() => api.setCompanyModule(m, { ...cm[m], web: v }))} />
              <Checkbox label={`${L(NAME[m])} ${L({ en: 'in the mobile app', ar: 'في تطبيق الجوال' })}`} checked={cm[m].mobile} disabled={!isAdmin} onChange={(v) => void act(() => api.setCompanyModule(m, { ...cm[m], mobile: v }))} />
              <Checkbox label={`${L(NAME[m])} ${L({ en: 'in the desktop app', ar: 'في تطبيق سطح المكتب' })}`} checked={cm[m].desktop} disabled={!isAdmin} onChange={(v) => void act(() => api.setCompanyModule(m, { ...cm[m], desktop: v }))} /></HRow>
          </HRow>))}
      </Card>
      <Card style={{ gap: 8 }}>
        <Text variant="h3" level={2}>{L({ en: 'Per person', ar: 'لكل شخص' })}</Text>
        <View style={{ maxWidth: 360 }}><Select label={L({ en: 'Person', ar: 'الشخص' })} value={u?.id ?? ''} onChange={setUid} options={list.map((x) => ({ value: x.id, label: `${x.name}${x.is_admin ? ' (admin)' : ''}` }))} /></View>
        {u ? <>
          <HRow gap={2} wrap>{u.is_admin ? <Badge tone="accent" label={L({ en: 'Administrator', ar: 'مسؤول' })} /> : null}{u.can_manage_access ? <Badge tone="info" label={L({ en: 'Access manager', ar: 'مدير الوصول' })} /> : null}{!u.active ? <Badge tone="warning" label={L({ en: 'Deactivated', ar: 'معطّل' })} /> : null}</HRow>
          {u.is_admin ? <Text tone="text-muted">{L({ en: 'Administrators follow the company switches only.', ar: 'المسؤولون يتبعون مفاتيح الشركة فقط.' })}</Text> : null}
          {locked && !u.is_admin ? <Banner tone="info" body={L({ en: 'You cannot change an access manager or yourself. Ask an administrator.', ar: 'لا يمكنك تغيير مدير وصول أو نفسك. اطلب من المسؤول.' })} /> : null}
          {MODULES.map((m) => { const off = cm && !cm[m].web && !cm[m].mobile && !cm[m].desktop; const f = flag(m); return (
            <HRow key={m} justify="space-between" wrap gap={3} style={{ paddingVertical: 2 }}>
              <HRow gap={2}><Text weight="600">{L(NAME[m])}</Text>{cm && (!cm[m].web || !cm[m].mobile || !cm[m].desktop) ? <Badge tone="warning" label={off ? L({ en: 'Off for everyone', ar: 'متوقفة للجميع' }) : !cm[m].web ? L({ en: 'Off on web', ar: 'متوقفة على الويب' }) : !cm[m].mobile ? L({ en: 'Off on mobile', ar: 'متوقفة على الجوال' }) : L({ en: 'Off on desktop', ar: 'متوقفة على سطح المكتب' })} /> : null}</HRow>
              <HRow gap={3}><Checkbox label={`${L(NAME[m])} ${L({ en: 'web for', ar: 'ويب لـ' })} ${u.name}`} checked={f.web} disabled={locked || u.is_admin} onChange={(v) => setU(m, { web: v })} />
                <Checkbox label={`${L(NAME[m])} ${L({ en: 'mobile for', ar: 'جوال لـ' })} ${u.name}`} checked={f.mobile} disabled={locked || u.is_admin} onChange={(v) => setU(m, { mobile: v })} />
                <Checkbox label={`${L(NAME[m])} ${L({ en: 'desktop for', ar: 'سطح المكتب لـ' })} ${u.name}`} checked={f.desktop} disabled={locked || u.is_admin} onChange={(v) => setU(m, { desktop: v })} /></HRow>
            </HRow>); })}
          {!locked && !u.is_admin ? <HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Reset to company defaults', ar: 'إعادة إلى إعدادات الشركة' })} onPress={() => void act(async () => { for (const m of MODULES) if (u.modules?.[m]) await api.setUserModule(u.id, m, null); })} /></HRow> : null}
          {isAdmin && !u.is_admin ? <View style={{ gap: 4, paddingTop: 8 }}><Text weight="600">{L({ en: 'Delegation', ar: 'التفويض' })}</Text>
            <Checkbox label={L({ en: `${u.name} can manage access for other people`, ar: `يستطيع ${u.name} إدارة الوصول للآخرين` })} checked={!!u.can_manage_access} onChange={(v) => void act(() => api.setManager(u.id, v))} />
            <Text variant="caption" tone="text-muted">{L({ en: 'An access manager can change other people\'s roles, permission sets and module access. They cannot touch administrators, other access managers, themselves, or the company switches.', ar: 'مدير الوصول يستطيع تغيير أدوار الآخرين ومجموعات صلاحياتهم ووصولهم للوحدات. لا يستطيع تغيير المسؤولين أو مديري الوصول الآخرين أو نفسه أو مفاتيح الشركة.' })}</Text></View> : null}
        </> : null}
      </Card>
    </Page>
  );
}
