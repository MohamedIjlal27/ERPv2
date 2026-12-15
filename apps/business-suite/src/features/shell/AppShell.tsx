import { useEffect, useState, type ReactNode } from 'react';
import { OutboxBar } from '../offline';
import { Pressable, ScrollView, View } from 'react-native';
import { Link, usePathname, useRouter } from 'expo-router';
import { BarChart3, BookUser, Building2, CalendarCheck, Gift, Palette, ClipboardList, FileText, Gauge, Home, KeyRound, LayoutDashboard, Menu, Moon, Package, Settings, ShieldCheck, Sun, Target, TrendingUp, Upload, UserRound, Users, Workflow, Briefcase, CalendarDays, Clock, Network, Receipt, ShieldAlert, Wallet, ShoppingBag, Boxes, Tag, Truck, LifeBuoy, Search as SearchIcon, ShoppingCart, BookOpen, ListTree, Landmark, Factory, FolderKanban, Megaphone, ChevronDown, MessageSquare, Send, Phone, Bell, Plug } from 'lucide-react-native';
import { api, hr, shop } from '@/data';
import { BRAND } from '@/brand';
import { useI18n, type Pair } from '@/i18n';
import { Button, Dialog, IconButton, Row, Text, useTheme, useWide } from '@/ui';
import { layout, radius, space } from '@/ui/tokens';
import type { ModuleKey } from '@/data';
import { isDesktopApp, moduleOn } from '../access';
import { useSession } from '../session';

interface Item { href: string; label: Pair; icon: typeof Home; admin?: boolean; access?: boolean; hrRight?: 'recruit' | 'payroll' | 'setup'; shopRight?: 'orders' | 'catalog' | 'inventory' | 'customers' | 'promo' | 'reports' | 'settings'; object?: 'lead' | 'account' | 'contact' | 'opportunity' | 'quote' | 'product' | 'activity' }
const CRM: Item[] = [
  { href: '/crm', label: { en: 'Home', ar: 'الرئيسية' }, icon: Home }, { href: '/crm/today', label: { en: 'Today', ar: 'اليوم' }, icon: CalendarCheck },
  { href: '/crm/scan', label: { en: 'Scan a card', ar: 'مسح بطاقة' }, icon: Target, object: 'lead' },
  { href: '/crm/leads', label: { en: 'Leads', ar: 'العملاء المحتملون' }, icon: Target, object: 'lead' }, { href: '/crm/accounts', label: { en: 'Accounts', ar: 'الحسابات' }, icon: Building2, object: 'account' },
  { href: '/crm/contacts', label: { en: 'Contacts', ar: 'جهات الاتصال' }, icon: BookUser, object: 'contact' }, { href: '/crm/opportunities', label: { en: 'Opportunities', ar: 'الفرص' }, icon: TrendingUp, object: 'opportunity' },
  { href: '/crm/pipeline', label: { en: 'Pipeline', ar: 'مسار المبيعات' }, icon: Workflow, object: 'opportunity' }, { href: '/crm/quotes', label: { en: 'Quotes', ar: 'عروض الأسعار' }, icon: FileText, object: 'quote' }, { href: '/crm/approvals', label: { en: 'Approvals', ar: 'الموافقات' }, icon: ShieldCheck, object: 'quote' },
  { href: '/crm/duplicates', label: { en: 'Duplicates', ar: 'المكررات' }, icon: Users },
  { href: '/crm/segments', label: { en: 'Segments and tags', ar: 'الشرائح والوسوم' }, icon: Users },
  { href: '/crm/studio', label: { en: 'Design studio', ar: 'استوديو التصميم' }, icon: Palette },
  { href: '/crm/outreach', label: { en: 'Follow-ups and forms', ar: 'المتابعات والنماذج' }, icon: Send },
  { href: '/crm/collab', label: { en: 'Calls, meetings, chat', ar: 'المكالمات والاجتماعات' }, icon: Phone },
  { href: '/crm/platform', label: { en: 'Integrations and backups', ar: 'التكاملات والنسخ الاحتياطي' }, icon: Plug },
  { href: '/crm/automation', label: { en: 'Alerts and developer tools', ar: 'التنبيهات وأدوات المطورين' }, icon: Bell },
  { href: '/crm/inbox', label: { en: 'Inbox', ar: 'صندوق الرسائل' }, icon: MessageSquare },
  { href: '/crm/loyalty', label: { en: 'Loyalty', ar: 'الولاء' }, icon: Gift },
  { href: '/crm/booking', label: { en: 'Appointments', ar: 'المواعيد' }, icon: CalendarCheck },
  { href: '/crm/esign', label: { en: 'E-signature', ar: 'التوقيع الإلكتروني' }, icon: FileText },
  { href: '/crm/activities', label: { en: 'Tasks and calls', ar: 'المهام والمكالمات' }, icon: ClipboardList, object: 'activity' }, { href: '/crm/products', label: { en: 'Products', ar: 'المنتجات' }, icon: Package, object: 'product' },
  { href: '/crm/forecast', label: { en: 'Forecast', ar: 'التوقعات' }, icon: Gauge, object: 'opportunity' }, { href: '/crm/reports', label: { en: 'Reports', ar: 'التقارير' }, icon: BarChart3 },
  { href: '/crm/dashboards', label: { en: 'Dashboards', ar: 'لوحات المعلومات' }, icon: LayoutDashboard }, { href: '/crm/import', label: { en: 'Import and export', ar: 'الاستيراد والتصدير' }, icon: Upload },
];
const ADMIN: Item[] = [
  { href: '/admin/setup', label: { en: 'Setup guide', ar: 'دليل الإعداد' }, icon: ClipboardList, admin: true }, { href: '/admin/assignment', label: { en: 'Lead assignment', ar: 'إسناد العملاء المحتملين' }, icon: Users, admin: true }, { href: '/admin/automation', label: { en: 'Automation', ar: 'الأتمتة' }, icon: Workflow, admin: true }, { href: '/admin/email', label: { en: 'Email outbox', ar: 'البريد الصادر' }, icon: FileText, admin: true }, { href: '/admin/stages', label: { en: 'Pipeline stages', ar: 'مراحل المسار' }, icon: Workflow, admin: true },
  { href: '/admin/users', label: { en: 'Users and roles', ar: 'المستخدمون والأدوار' }, icon: Users, access: true }, { href: '/admin/access', label: { en: 'Modules and access', ar: 'الوحدات والوصول' }, icon: KeyRound, access: true }, { href: '/admin/approval-rules', label: { en: 'Approval rules', ar: 'قواعد الموافقة' }, icon: ShieldCheck, admin: true }, { href: '/admin/teams', label: { en: 'Teams', ar: 'الفرق' }, icon: Users, admin: true }, { href: '/admin/permissions', label: { en: 'Permission sets', ar: 'مجموعات الصلاحيات' }, icon: KeyRound, access: true },
  { href: '/admin/fields', label: { en: 'Custom fields', ar: 'الحقول المخصصة' }, icon: ClipboardList, admin: true }, { href: '/admin/layouts', label: { en: 'Page layouts', ar: 'تخطيط الصفحات' }, icon: ClipboardList, admin: true }, { href: '/admin/audit', label: { en: 'Audit log', ar: 'سجل التدقيق' }, icon: ShieldCheck, admin: true },
  { href: '/admin/privacy', label: { en: 'Privacy centre', ar: 'مركز الخصوصية' }, icon: UserRound, admin: true }, { href: '/admin/settings', label: { en: 'Settings', ar: 'الإعدادات' }, icon: Settings, admin: true },
];
const HR: Item[] = [
  { href: '/hr', label: { en: 'My day', ar: 'يومي' }, icon: Home }, { href: '/hr/employees', label: { en: 'People', ar: 'الموظفون' }, icon: Users }, { href: '/hr/org', label: { en: 'Org chart', ar: 'الهيكل التنظيمي' }, icon: Network },
  { href: '/hr/leave', label: { en: 'Time off', ar: 'الإجازات' }, icon: CalendarDays }, { href: '/hr/attendance', label: { en: 'Attendance', ar: 'الحضور' }, icon: Clock },
  { href: '/hr/expenses', label: { en: 'Expenses', ar: 'المصروفات' }, icon: Receipt }, { href: '/hr/recruitment', label: { en: 'Recruitment', ar: 'التوظيف' }, icon: Briefcase, hrRight: 'recruit' },
  { href: '/hr/talent', label: { en: 'Hiring extras', ar: 'أدوات التوظيف' }, icon: Briefcase, hrRight: 'recruit' }, { href: '/hr/expiry', label: { en: 'Documents and expiry', ar: 'المستندات والانتهاء' }, icon: ShieldAlert }, { href: '/hr/reports', label: { en: 'People reports', ar: 'تقارير الموظفين' }, icon: BarChart3 }, { href: '/hr/setup', label: { en: 'HR setup', ar: 'إعداد الموارد' }, icon: Settings, hrRight: 'setup' }, { href: '/hr/kiosk', label: { en: 'Attendance kiosk', ar: 'شاشة الحضور' }, icon: Clock, hrRight: 'setup' }, { href: '/hr/payslips', label: { en: 'Payslips', ar: 'كشوف الرواتب' }, icon: FileText }, { href: '/hr/payroll', label: { en: 'Pay sheet and WPS', ar: 'كشف الرواتب وWPS' }, icon: Wallet, hrRight: 'payroll' },
];
const SHOP: Item[] = [
  { href: '/shop', label: { en: 'Orders', ar: 'الطلبات' }, icon: ShoppingBag, shopRight: 'orders' }, { href: '/shop/products', label: { en: 'Products', ar: 'المنتجات' }, icon: Tag, shopRight: 'catalog' }, { href: '/shop/inventory', label: { en: 'Inventory', ar: 'المخزون' }, icon: Boxes, shopRight: 'inventory' }, { href: '/shop/warehouses', label: { en: 'Warehouses', ar: 'المستودعات' }, icon: Building2, shopRight: 'inventory' },
  { href: '/shop/customers', label: { en: 'Customers', ar: 'العملاء' }, icon: Users, shopRight: 'customers' }, { href: '/shop/price-books', label: { en: 'Price books', ar: 'قوائم الأسعار' }, icon: Tag, shopRight: 'catalog' }, { href: '/shop/reviews', label: { en: 'Reviews', ar: 'المراجعات' }, icon: Users, shopRight: 'catalog' }, { href: '/shop/promotions', label: { en: 'Promotions', ar: 'العروض' }, icon: Target, shopRight: 'promo' }, { href: '/shop/reports', label: { en: 'Reports', ar: 'التقارير' }, icon: BarChart3, shopRight: 'reports' },
  { href: '/shop/settings', label: { en: 'Shop settings', ar: 'إعدادات المتجر' }, icon: Truck, shopRight: 'settings' }, { href: '/store', label: { en: 'View storefront', ar: 'عرض المتجر' }, icon: Home },
];
const DESK: Item[] = [
  { href: '/desk', label: { en: 'Tickets', ar: 'التذاكر' }, icon: LifeBuoy }, { href: '/desk/kb', label: { en: 'Knowledge base', ar: 'قاعدة المعرفة' }, icon: FileText }, { href: '/desk/settings', label: { en: 'Reply times', ar: 'مواعيد الرد' }, icon: Settings, admin: true },
];
const BUY: Item[] = [
  { href: '/buy', label: { en: 'Purchase orders', ar: 'أوامر الشراء' }, icon: ShoppingCart }, { href: '/buy/suppliers', label: { en: 'Suppliers', ar: 'الموردون' }, icon: Truck },
];
const MAKE: Item[] = [
  { href: '/make', label: { en: 'Production orders', ar: 'أوامر الإنتاج' }, icon: Factory }, { href: '/make/boms', label: { en: 'Recipes', ar: 'الوصفات' }, icon: ListTree },
];
const PROJ: Item[] = [
  { href: '/projects', label: { en: 'Projects', ar: 'المشاريع' }, icon: FolderKanban },
];
const MKT: Item[] = [
  { href: '/marketing', label: { en: 'Campaigns', ar: 'الحملات' }, icon: Megaphone },
];
const BOOKS: Item[] = [
  { href: '/books', label: { en: 'Journal', ar: 'دفتر اليومية' }, icon: BookOpen }, { href: '/books/reports', label: { en: 'Reports', ar: 'التقارير' }, icon: Landmark }, { href: '/books/chart', label: { en: 'Chart of accounts', ar: 'دليل الحسابات' }, icon: ListTree }, { href: '/books/assets', label: { en: 'Fixed assets', ar: 'الأصول الثابتة' }, icon: Building2 }, { href: '/books/bank', label: { en: 'Bank reconciliation', ar: 'مطابقة البنك' }, icon: Landmark }, { href: '/books/invoices', label: { en: 'Invoices', ar: 'الفواتير' }, icon: FileText }, { href: '/books/subscriptions', label: { en: 'Subscriptions', ar: 'الاشتراكات' }, icon: FileText },
];
const PHONE_SHOP: Item[] = [SHOP[0]!, SHOP[1]!, SHOP[2]!, SHOP[7]!];
const PHONE: Item[] = [CRM[0]!, CRM[2]!, CRM[6]!, CRM[1]!];
const PHONE_DESK: Item[] = [DESK[0]!];
const PHONE_BUY: Item[] = [BUY[0]!, BUY[1]!];
const PHONE_MAKE: Item[] = [MAKE[0]!, MAKE[1]!];
const PHONE_PROJ: Item[] = [PROJ[0]!];
const PHONE_MKT: Item[] = [MKT[0]!];
const PHONE_BOOKS: Item[] = [BOOKS[0]!, BOOKS[1]!, BOOKS[2]!];
const PHONE_HR: Item[] = [HR[0]!, HR[3]!, HR[4]!, HR[5]!];

function useItems() {
  const { session } = useSession(); const path = usePathname(); const module = path.startsWith('/overview') ? 'overview' as const : path.startsWith('/hr') ? 'hr' as const : path.startsWith('/shop') ? 'shop' as const : path.startsWith('/desk') ? 'desk' as const : path.startsWith('/buy') ? 'buy' as const : path.startsWith('/books') ? 'books' as const : path.startsWith('/make') ? 'make' as const : path.startsWith('/projects') ? 'projects' as const : path.startsWith('/marketing') ? 'marketing' as const : 'crm' as const;
  const [rights, setRights] = useState({ recruit: false, payroll: false, setup: false }); const [sr, setSr] = useState({ orders: false, catalog: false, inventory: false, customers: false, promo: false, reports: false, settings: false });
  useEffect(() => { let alive = true; void hr.me().then((m) => { if (alive) setRights({ recruit: m.canRecruit, payroll: m.canPayroll, setup: m.canEditEmployees }); }).catch(() => undefined); void shop.me().then((m) => { if (alive) setSr({ orders: m.canOrders, catalog: m.canCatalog, inventory: m.canInventory, customers: m.canCustomers, promo: m.canPromo, reports: m.canReports, settings: m.canSettings }); }).catch(() => undefined); return () => { alive = false; }; }, [session?.user.id]);
  const can = (i: Item) => (!i.admin || session?.isAdmin) && (!i.access || session?.canManageAccess) && (!i.object || session?.can[i.object]?.read) && (!i.hrRight || rights[i.hrRight]) && (!i.shopRight || sr[i.shopRight]);
  const nav = module === 'hr' ? HR : module === 'shop' ? SHOP : module === 'desk' ? DESK : module === 'buy' ? BUY : module === 'books' ? BOOKS : module === 'make' ? MAKE : module === 'projects' ? PROJ : module === 'marketing' ? MKT : CRM; const ph = module === 'hr' ? PHONE_HR : module === 'shop' ? PHONE_SHOP : module === 'desk' ? PHONE_DESK : module === 'buy' ? PHONE_BUY : module === 'books' ? PHONE_BOOKS : module === 'make' ? PHONE_MAKE : module === 'projects' ? PHONE_PROJ : module === 'marketing' ? PHONE_MKT : PHONE;
  return { module, crm: nav.filter(can), admin: session?.canManageAccess ? ADMIN.filter(can) : [], phone: ph.filter(can) };
}
const MODS = [['overview', '/overview', { en: 'Overview', ar: 'نظرة' }, LayoutDashboard], ['crm', '/crm', { en: 'CRM', ar: 'العملاء' }, Target], ['hr', '/hr', { en: 'HR', ar: 'الموارد' }, Briefcase], ['shop', '/shop', { en: 'Shop', ar: 'المتجر' }, ShoppingBag], ['desk', '/desk', { en: 'Support', ar: 'الدعم' }, LifeBuoy], ['buy', '/buy', { en: 'Buy', ar: 'المشتريات' }, ShoppingCart], ['make', '/make', { en: 'Make', ar: 'التصنيع' }, Factory], ['projects', '/projects', { en: 'Projects', ar: 'المشاريع' }, FolderKanban], ['marketing', '/marketing', { en: 'Marketing', ar: 'التسويق' }, Megaphone], ['books', '/books', { en: 'Books', ar: 'الحسابات' }, BookOpen]] as const;
// One button showing the current module; the list opens under it and scrolls, so more modules never grow the header.
function ModuleSwitch({ module }: { module: 'crm' | 'hr' | 'shop' | 'desk' | 'buy' | 'make' | 'projects' | 'marketing' | 'books' | 'overview' }) {
  const { L } = useI18n(); const { c } = useTheme(); const { session } = useSession(); const [open, setOpen] = useState(false);
  const mods = MODS.filter(([m]) => m === 'overview' || moduleOn(session, m as ModuleKey)); const cur = MODS.find(([m]) => m === module) ?? MODS[1]; const Cur = cur[3];
  return (
    <View role="group" aria-label={L({ en: 'Module', ar: 'الوحدة' })} style={{ gap: 4 }}>
      <Pressable role="button" aria-expanded={open} aria-haspopup="true" onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44, paddingHorizontal: space[3], borderRadius: radius.md, backgroundColor: c['surface-2'] }}>
        <Cur size={18} color={c.text} /><Text variant="label" weight="600" style={{ flex: 1 }}>{L(cur[2])}</Text><ChevronDown size={16} color={c['text-muted']} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open ? (
        <ScrollView style={{ maxHeight: 280, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, backgroundColor: c.surface }} contentContainerStyle={{ padding: 4, gap: 2 }}>
          {mods.map(([m, href, label, Icon]) => (
            <Link key={m} href={href as never} asChild><Pressable role="link" aria-current={module === m ? 'page' : undefined} onPress={() => setOpen(false)} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 40, paddingHorizontal: space[3], borderRadius: radius.sm + 2, backgroundColor: module === m ? c['accent-soft'] : 'transparent' }}><Icon size={16} color={module === m ? c['on-accent-soft'] : c['text-muted']} /><Text variant="label" weight={module === m ? '600' : '500'} tone={module === m ? 'on-accent-soft' : 'text'}>{L(label)}</Text></Pressable></Link>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

// Chrome and Edge offer installing the web app as a desktop app; the browser tells us when it can.
function useInstall() {
  const [ev, setEv] = useState<{ prompt: () => Promise<void> } | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined' || isDesktopApp()) return;
    const on = (e: Event) => { e.preventDefault(); setEv(e as unknown as { prompt: () => Promise<void> }); }; const done = () => setEv(null);
    window.addEventListener('beforeinstallprompt', on); window.addEventListener('appinstalled', done);
    return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', done); };
  }, []);
  return ev ? () => { void ev.prompt(); } : null;
}
/** Notices for the signed-in person (expiry reminders, leave requests, ticket replies and overdue tickets). Shows nothing when there are none and the person has no access to the source. */
function NotificationBell() {
  const { L, dateTime } = useI18n(); const { c } = useTheme(); const [open, setOpen] = useState(false); const [list, setList] = useState<Awaited<ReturnType<typeof hr.notifications>>>([]); const [v, setV] = useState(0);
  useEffect(() => { let on = true; hr.notifications().then((r) => { if (on) setList(r); }).catch(() => { if (on) setList([]); }); return () => { on = false; }; }, [v, open]);
  const unread = list.filter((n) => !n.read).length;
  const text = (n: (typeof list)[number]) => n.kind === 'hr_expiry' ? `${String(n.payload.name)}: ${L({ en: 'a document is about to expire', ar: 'مستند على وشك الانتهاء' })}` : n.kind === 'hr_leave_request' ? L({ en: 'A leave request is waiting for you.', ar: 'طلب إجازة بانتظارك.' }) : n.kind === 'ticket_reply' ? `${L({ en: 'A customer replied on ticket', ar: 'ردّ عميل على التذكرة' })} #${String(n.payload.number ?? '')}` : n.kind === 'ticket_breach' ? `${L({ en: 'Ticket past its reply-by time', ar: 'تذكرة تجاوزت وقت الرد' })} #${String(n.payload.number ?? '')}` : n.kind;
  if (!list.length) return null;
  return (
    <>
      <IconButton label={`${L({ en: 'Notifications', ar: 'الإشعارات' })}${unread ? `, ${unread} ${L({ en: 'unread', ar: 'غير مقروء' })}` : ''}`} onPress={() => setOpen(true)} icon={<Bell size={18} color={unread ? c.accent : c.text} />} />
      {open ? <Dialog title={L({ en: 'Notifications', ar: 'الإشعارات' })} onClose={() => setOpen(false)} size="sm" footer={<Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={() => setOpen(false)} />}>
        {list.slice(0, 20).map((n) => <Row key={n.id} gap={2}><View style={{ flex: 1 }}><Text weight={n.read ? '400' : '600'}>{text(n)}</Text><Text variant="caption" tone="text-muted">{dateTime(n.at)}</Text></View>{n.read ? null : <Button size="sm" variant="ghost" label={L({ en: 'Mark read', ar: 'تم' })} accessibilityLabel={`${L({ en: 'Mark read', ar: 'تعليم كمقروء' })}: ${text(n)}`} onPress={() => void hr.markRead(n.id).then(() => setV((x) => x + 1))} />}</Row>)}
      </Dialog> : null}
    </>
  );
}

export function Prefs() {
  const { locale, setLocale, L } = useI18n(); const { mode, setMode, c } = useTheme(); const install = useInstall();
  return (
    <Row gap={1}>
      {install ? <Button size="sm" variant="secondary" label={L({ en: 'Install desktop app', ar: 'تثبيت تطبيق سطح المكتب' })} onPress={install} /> : null}
      <Link href={'/search' as never} asChild><Pressable role="link" aria-label={L({ en: 'Search', ar: 'بحث' })} style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}><SearchIcon size={18} color={c.text} /></Pressable></Link>
      <View role="radiogroup" aria-label={L({ en: 'Language', ar: 'اللغة' })} style={{ flexDirection: 'row', backgroundColor: c['surface-2'], borderRadius: radius.md, padding: 2 }}>
        {(['en', 'ar'] as const).map((l) => (
          <Pressable key={l} role="radio" aria-checked={locale === l} aria-label={l === 'en' ? 'English' : 'العربية'} onPress={() => setLocale(l)} style={{ minHeight: 36, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm + 2, backgroundColor: locale === l ? c.surface : 'transparent', paddingHorizontal: 8 }}>
            <Text variant="label" weight={locale === l ? '600' : '500'} tone={locale === l ? 'text' : 'text-muted'}>{l === 'en' ? 'EN' : 'عربي'}</Text>
          </Pressable>
        ))}
      </View>
      <IconButton label={mode === 'dark' ? L({ en: 'Switch to light mode', ar: 'التبديل إلى الوضع الفاتح' }) : L({ en: 'Switch to dark mode', ar: 'التبديل إلى الوضع الداكن' })} onPress={() => setMode(mode === 'dark' ? 'light' : 'dark')} icon={mode === 'dark' ? <Sun size={18} color={c.text} /> : <Moon size={18} color={c.text} />} />
    </Row>
  );
}

function NavList({ items, onNavigate }: { items: Item[]; onNavigate?: () => void }) {
  const path = usePathname(); const { L } = useI18n(); const { c } = useTheme();
  return (
    <View style={{ gap: 2 }}>
      {items.map((i) => {
        const on = ['/crm', '/hr', '/shop', '/desk', '/buy', '/make', '/projects', '/marketing', '/books'].includes(i.href) ? path === i.href : path === i.href || path.startsWith(`${i.href}/`); const Icon = i.icon;
        return (
          <Link key={i.href} href={i.href as never} asChild>
            <Pressable role="link" aria-current={on ? 'page' : undefined} onPress={onNavigate} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 40, paddingHorizontal: space[3], borderRadius: radius.md, backgroundColor: on ? c['accent-soft'] : 'transparent' }}>
              <Icon size={18} color={on ? c['on-accent-soft'] : c['text-muted']} /><Text variant="label" tone={on ? 'on-accent-soft' : 'text'} weight={on ? '600' : '500'}>{L(i.label)}</Text>
            </Pressable>
          </Link>
        );
      })}
    </View>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { session } = useSession(); const { L } = useI18n(); const { c } = useTheme(); const wide = useWide(); const router = useRouter(); const path = usePathname();
  const { crm, admin, phone, module } = useItems(); const [more, setMore] = useState(false);
  const signOut = async () => { await api.signOut(); router.replace('/login'); };
  const user = (
    <Row gap={2} wrap>
      <View style={{ gap: 0 }}><Text variant="label" weight="600">{session?.user.name}</Text><Text variant="caption" tone="text-muted">{session?.roleName}{session?.isAdmin ? ` · ${L({ en: 'Admin', ar: 'مسؤول' })}` : ''}</Text></View>
      <Button size="sm" variant="secondary" label={L({ en: 'Sign out', ar: 'تسجيل الخروج' })} onPress={signOut} />
    </Row>
  );
  const skip = <Pressable role="link" aria-label={L({ en: 'Skip to main content', ar: 'تخطَّ إلى المحتوى الرئيسي' })} onPress={() => { if (typeof document !== 'undefined') document.getElementById('main')?.focus(); }} style={{ position: 'absolute', top: -100, left: 8 }} />;
  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.bg }}>
        {skip}
        <View role="navigation" aria-label={L({ en: 'Main', ar: 'الرئيسية' })} style={{ width: layout.sidebar, borderEndWidth: 1, borderColor: c.border, backgroundColor: c.surface, padding: space[3], gap: space[3] }}>
          <Row gap={2}><View style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}><Text variant="label" tone="on-accent" weight="600">S</Text></View><Text variant="h3">{L(BRAND.name)}</Text></Row>
          <ModuleSwitch module={module} />
          <ScrollView contentContainerStyle={{ gap: space[4] }}>
            <NavList items={crm} />
            {admin.length ? <View style={{ gap: space[1] }}><Text variant="caption" tone="text-muted" style={{ paddingHorizontal: space[3] }}>{L({ en: 'ADMINISTRATION', ar: 'الإدارة' })}</Text><NavList items={admin} /></View> : null}
          </ScrollView>
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ minHeight: layout.header, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space[4], paddingHorizontal: space[5], borderBottomWidth: 1, borderColor: c.border, backgroundColor: c.surface }}><NotificationBell /><Prefs />{user}</View>
          <View role="main" nativeID="main" tabIndex={-1} style={{ flex: 1 }}><OutboxBar />{children}</View>
        </View>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ minHeight: layout.header, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[3], borderBottomWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
        <Row gap={2}><View style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}><Text variant="label" tone="on-accent" weight="600">S</Text></View><Text variant="h3">{L(BRAND.name)}</Text></Row>
        <NotificationBell /><Prefs />
      </View>
      <View role="main" nativeID="main" tabIndex={-1} style={{ flex: 1 }}><OutboxBar />{children}</View>
      <View role="navigation" aria-label={L({ en: 'Main', ar: 'الرئيسية' })} style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
        {phone.map((i) => {
          const on = ['/crm', '/hr', '/shop', '/desk', '/buy', '/books'].includes(i.href) ? path === i.href : path.startsWith(i.href); const Icon = i.icon;
          return <Link key={i.href} href={i.href as never} asChild><Pressable role="link" aria-current={on ? 'page' : undefined} aria-label={L(i.label)} style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 }}><Icon size={20} color={on ? c.accent : c['text-muted']} /><Text variant="caption" tone={on ? 'accent' : 'text-muted'} weight={on ? '600' : '500'} numberOfLines={1}>{L(i.label)}</Text></Pressable></Link>;
        })}
        <Pressable role="button" aria-label={L({ en: 'More', ar: 'المزيد' })} onPress={() => setMore(true)} style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 }}><Menu size={20} color={c['text-muted']} /><Text variant="caption" tone="text-muted">{L({ en: 'More', ar: 'المزيد' })}</Text></Pressable>
      </View>
      {more ? (
        <Dialog title={L({ en: 'Menu', ar: 'القائمة' })} onClose={() => setMore(false)}>
          <ModuleSwitch module={module} />
          <NavList items={crm} onNavigate={() => setMore(false)} />
          {admin.length ? <NavList items={admin} onNavigate={() => setMore(false)} /> : null}
          {user}
        </Dialog>
      ) : null}
    </View>
  );
}
