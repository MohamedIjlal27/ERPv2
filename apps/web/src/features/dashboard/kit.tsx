import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Link, usePathname, useRouter } from 'expo-router';
import {
  BarChart3, Banknote, BookOpen, Building2, Check, ClipboardList, FileDown, Grid3x3, HandCoins, LayoutDashboard, Link2, LogOut, Monitor, Package, Plug, Scale, Settings, ShieldAlert, Smartphone, Star, Users, UtensilsCrossed, LifeBuoy,
} from 'lucide-react-native';
import { can, PayError, type Action, type Minor } from '@app/core';
import { dashboard, type Range, type StaffSession } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Row, Segmented, Skeleton, StateView, Stack, Text, layout, radius, space, useTheme } from '@app/ui';
import { LangToggle } from '@/components/GuestShell';
import { BrandMark } from '@/components/MarketingShell';

/** Inline bilingual copy for dashboard screens: L({ en, ar }). AR is a draft for review. */
export function useL() {
  const { locale } = useI18n();
  return (s: { en: string; ar: string }) => (locale === 'ar' ? s.ar : s.en);
}

/* ------------------------------------------------------------- session */
interface DashCtx {
  session: StaffSession | null;
  ready: boolean;
  setSession: (s: StaffSession | null) => void;
}
const Ctx = createContext<DashCtx | null>(null);

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setSession(dashboard.session());
    setReady(true);
  }, []);
  return <Ctx.Provider value={{ session, ready, setSession }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside DashboardProvider');
  return v;
}

/* ------------------------------------------------------------ data hook */
export interface AsyncState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Loads data, reloads when the fake/real backend broadcasts a change, maps errors to codes. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  // every page reloads when the active venue changes (data is scoped per venue, like RLS)
  const venueId = useContext(Ctx)?.session?.venueId ?? null;
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fn()
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e: unknown) => alive && setError(e instanceof PayError ? e.code : 'UNKNOWN'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n, venueId]);
  useEffect(() => dashboard.subscribe(reload), [reload]);
  return { data, error, loading, reload };
}

/* ---------------------------------------------------------------- shell */
interface NavItem {
  href: string;
  label: { en: string; ar: string };
  icon: typeof LayoutDashboard;
  action: Action;
}
const NAV: NavItem[] = [
  { href: '/dashboard', label: { en: 'Overview', ar: 'نظرة عامة' }, icon: LayoutDashboard, action: 'overview.view' },
  { href: '/dashboard/payments', label: { en: 'Payments', ar: 'المدفوعات' }, icon: Banknote, action: 'payments.view' },
  { href: '/dashboard/orders', label: { en: 'Orders', ar: 'الطلبات' }, icon: UtensilsCrossed, action: 'payments.view' },
  { href: '/dashboard/cases', label: { en: 'Guest cases', ar: 'بلاغات الضيوف' }, icon: LifeBuoy, action: 'payments.view' },
  { href: '/dashboard/reconciliation', label: { en: 'Reconciliation', ar: 'التسوية' }, icon: Scale, action: 'recon.view' },
  { href: '/dashboard/tips', label: { en: 'Tips', ar: 'الإكراميات' }, icon: HandCoins, action: 'tips.view_own' },
  { href: '/dashboard/reviews', label: { en: 'Reviews', ar: 'التقييمات' }, icon: Star, action: 'overview.view' },
  { href: '/dashboard/tables', label: { en: 'Tables & QR', ar: 'الطاولات ورموز QR' }, icon: Grid3x3, action: 'payments.view' },
  { href: '/dashboard/menu', label: { en: 'Menu', ar: 'القائمة' }, icon: BookOpen, action: 'menu.toggle_availability' },
  { href: '/dashboard/stock', label: { en: 'Stock', ar: 'المخزون' }, icon: Package, action: 'menu.toggle_availability' },
  { href: '/dashboard/links', label: { en: 'Payment links', ar: 'روابط الدفع' }, icon: Link2, action: 'links.manage' },
  { href: '/dashboard/staff', label: { en: 'Staff & roles', ar: 'الموظفون والأدوار' }, icon: Users, action: 'staff.manage' },
  { href: '/dashboard/reports', label: { en: 'Reports', ar: 'التقارير' }, icon: FileDown, action: 'reports.export' },
  { href: '/dashboard/audit', label: { en: 'Audit log', ar: 'سجل التدقيق' }, icon: ClipboardList, action: 'audit.view' },
  { href: '/dashboard/pos', label: { en: 'POS connection', ar: 'ربط نقاط البيع' }, icon: Plug, action: 'pos.manage' },
  { href: '/dashboard/devices', label: { en: 'Devices', ar: 'الأجهزة' }, icon: Smartphone, action: 'pos.manage' },
  { href: '/pos', label: { en: 'Open the register', ar: 'فتح الكاشير' }, icon: Monitor, action: 'payments.view' },
  { href: '/dashboard/settings', label: { en: 'Settings', ar: 'الإعدادات' }, icon: Settings, action: 'settings.manage' },
];

/** Venue switcher (S52 org > venue): shown only to people who work at more than one venue. */
export function VenueSwitcher() {
  const { session, setSession } = useSession();
  const L = useL();
  const { c } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  if (!session || session.venues.length < 2) return null;
  const pick = async (venueId: string) => {
    if (venueId === session.venueId || busy) return;
    setBusy(venueId);
    try {
      setSession(await dashboard.switchVenue(venueId));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Stack gap={1}>
      <Text variant="caption" weight="semibold" tone="text-muted" nativeID="venue-switch-label">{L({ en: 'Venue', ar: 'المنشأة' })}</Text>
      <View role="radiogroup" aria-labelledby="venue-switch-label" style={{ gap: space[1] }}>
        {session.venues.map((v) => {
          const on = v.venueId === session.venueId;
          return (
            <Pressable key={v.venueId} role="radio" aria-checked={on} aria-busy={busy === v.venueId || undefined} onPress={() => void pick(v.venueId)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 40, paddingHorizontal: space[2], paddingVertical: 6, borderRadius: radius.md, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? c['accent-soft'] : c.surface }}>
              <Building2 size={16} color={on ? c['on-accent-soft'] : c['text-muted']} />
              <View style={{ flex: 1 }}>
                <Text variant="label" weight={on ? 'semibold' : 'medium'} tone={on ? 'on-accent-soft' : 'text'} numberOfLines={1}>{v.name}</Text>
                <Text variant="caption" tone={on ? 'on-accent-soft' : 'text-muted'}>{L(ROLE_LABEL[v.role] ?? { en: v.role, ar: v.role })}</Text>
              </View>
              {on ? <Check size={16} color={c['on-accent-soft']} /> : null}
            </Pressable>
          );
        })}
      </View>
    </Stack>
  );
}

export const ROLE_LABEL: Record<string, { en: string; ar: string }> = {
  owner: { en: 'Owner', ar: 'المالك' }, manager: { en: 'Manager', ar: 'المدير' }, cashier: { en: 'Cashier', ar: 'أمين الصندوق' }, waiter: { en: 'Waiter', ar: 'النادل' },
};

export function DashShell({ title, action, children, requires }: { title: { en: string; ar: string }; action?: ReactNode; children: ReactNode; requires: Action }) {
  const { c } = useTheme();
  const L = useL();
  const { session, ready, setSession } = useSession();
  const router = useRouter();
  const path = usePathname();
  const { width } = useWindowDimensions();
  const wide = width >= 1024;

  useEffect(() => {
    if (ready && !session) router.replace('/dashboard/login');
  }, [ready, session, router]);

  if (!ready || !session) {
    return <View style={{ flex: 1, backgroundColor: c.bg, padding: space[6] }}><Skeleton height={32} width={240} /></View>;
  }

  const items = NAV.filter((n) => can(session.role, n.action));
  const allowed = can(session.role, requires);

  const nav = (
    <Stack gap={1}>
      {items.map((n) => {
        const active = n.href === '/dashboard' ? path === '/dashboard' : path.startsWith(n.href);
        const Icon = n.icon;
        return (
          <Link key={n.href} href={n.href as never} asChild>
            <Pressable role="link" aria-current={active ? 'page' : undefined}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 38, paddingHorizontal: space[3], borderRadius: radius.md, backgroundColor: active ? c['accent-soft'] : 'transparent' }}>
              <Icon size={18} color={active ? c['on-accent-soft'] : c['text-muted']} />
              <Text variant="label" weight={active ? 'semibold' : 'medium'} tone={active ? 'on-accent-soft' : 'text'}>{L(n.label)}</Text>
            </Pressable>
          </Link>
        );
      })}
    </Stack>
  );

  const signOut = async () => {
    await dashboard.signOut();
    setSession(null);
  };

  const userBox = (
    <Stack gap={2}>
      <Text variant="label" weight="semibold">{session.name}</Text>
      <Text variant="caption" tone="text-muted">{`${L(ROLE_LABEL[session.role] ?? { en: session.role, ar: session.role })} · ${session.venueName}`}</Text>
      <Row gap={2} style={{ flexWrap: 'wrap' }}>
        <LangToggle />
        <Button size="sm" variant="ghost" label={L({ en: 'Sign out', ar: 'تسجيل الخروج' })} icon={<LogOut size={16} color={c.accent} />} onPress={() => void signOut()} />
      </Row>
    </Stack>
  );

  const body = allowed ? children : (
    <StateView tone="danger" icon={<ShieldAlert size={24} color={c.danger} />} title={L({ en: "You don't have access to this page", ar: 'ليست لديك صلاحية الوصول إلى هذه الصفحة' })}
      body={L({ en: 'Ask an owner or manager to change your role.', ar: 'اطلب من المالك أو المدير تغيير دورك.' })} />
  );

  return (
    <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column', backgroundColor: c.bg, minHeight: '100%' as never }}>
      {wide ? (
        <View style={{ width: layout.sidebar, borderEndWidth: 1, borderColor: c.border, backgroundColor: c.surface, padding: space[4], gap: space[6] }}>
          <Row gap={2}><BrandMark /><Text variant="h3" weight="bold" style={{ letterSpacing: -0.3 }}>Halabill</Text></Row>
          <VenueSwitcher />
          {nav}
          <View style={{ marginTop: 'auto' }}>{userBox}</View>
        </View>
      ) : (
        <View style={{ backgroundColor: c.surface, borderBottomWidth: 1, borderColor: c.border, padding: space[3], gap: space[2] }}>
          {userBox}
          <VenueSwitcher />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}><Row gap={1}>{items.map((n) => {
            const active = n.href === '/dashboard' ? path === '/dashboard' : path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href as never} asChild>
                <Pressable role="link" aria-current={active ? 'page' : undefined} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.pill, backgroundColor: active ? c.accent : c['surface-2'] }}>
                  <Text variant="label" weight="semibold" tone={active ? 'on-accent' : 'text'}>{L(n.label)}</Text>
                </Pressable>
              </Link>
            );
          })}</Row></ScrollView>
        </View>
      )}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: wide ? space[8] : space[4], gap: space[5], maxWidth: layout['content-max'], width: '100%' }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: space[3] }}>
          <Text variant="h1">{L(title)}</Text>
          {allowed ? action : null}
        </Row>
        {body}
      </ScrollView>
    </View>
  );
}

/* --------------------------------------------------------------- pieces */
export function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const L = useL();
  return (
    <View style={{ minWidth: 280 }}>
      <Segmented label={L({ en: 'Date range', ar: 'الفترة' })} value={value} onChange={onChange}
        options={[{ value: 'today', label: L({ en: 'Today', ar: 'اليوم' }) }, { value: '7d', label: L({ en: '7 days', ar: '7 أيام' }) }, { value: '30d', label: L({ en: '30 days', ar: '30 يومًا' }) }]} />
    </View>
  );
}

export function Kpi({ label, minor, value, hint }: { label: string; minor?: Minor; value?: string; hint?: string }) {
  return (
    <Card style={{ flexGrow: 1, flexBasis: 200, minWidth: 190 }}>
      <Stack gap={1}>
        <Text variant="label" tone="text-muted">{label}</Text>
        {/* big figures, not headings; never break a number across lines */}
        {minor !== undefined
          ? <AmountText minor={minor} variant="bodyLg" weight="bold" style={{ fontSize: 24, lineHeight: 32, letterSpacing: -0.4, whiteSpace: 'nowrap' } as never} />
          : <Text variant="bodyLg" weight="bold" style={{ fontSize: 24, lineHeight: 32, letterSpacing: -0.4 }}>{value}</Text>}
        {hint ? <Text variant="caption" tone="text-muted">{hint}</Text> : null}
      </Stack>
    </Card>
  );
}

export interface Column<T> {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  width?: number;
  end?: boolean;
}

/** Accessible table: real <table> semantics via roles; scrolls horizontally on narrow screens. */
export function DataTable<T>({ columns, rows, rowKey, onRowPress, empty, caption }: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; onRowPress?: (r: T) => void; empty: string; caption: string }) {
  const { c } = useTheme();
  const minWidth = columns.reduce((s, col) => s + (col.width ?? 140), 0);
  if (!rows.length) return <Card><Text variant="body" tone="text-muted" align="center">{empty}</Text></Card>;
  return (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      {/* focusable so keyboard users can scroll a wide table (axe scrollable-region-focusable) */}
      <ScrollView horizontal focusable aria-label={caption} {...({ tabIndex: 0 } as object)}>
        <View role="table" aria-label={caption} style={{ minWidth, width: '100%' }}>
          <View role="row" style={{ flexDirection: 'row', backgroundColor: c['surface-2'], borderBottomWidth: 1, borderColor: c.border }}>
            {columns.map((col) => (
              <View key={col.key} role="columnheader" style={{ width: col.width ?? 140, flexGrow: 1, padding: space[3], alignItems: col.end ? 'flex-end' : 'flex-start' }}>
                <Text variant="caption" weight="semibold" tone="text-muted">{col.label}</Text>
              </View>
            ))}
          </View>
          {rows.map((r) => {
            const cells = columns.map((col) => (
              <View key={col.key} role="cell" style={{ width: col.width ?? 140, flexGrow: 1, padding: space[3], alignItems: col.end ? 'flex-end' : 'flex-start', justifyContent: 'center' }}>
                {col.render(r)}
              </View>
            ));
            return onRowPress ? (
              <Pressable key={rowKey(r)} role="row" onPress={() => onRowPress(r)}
                style={(st) => [{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.border, minHeight: 48 }, (st as { hovered?: boolean }).hovered ? { backgroundColor: c['surface-2'] } : null]}>
                {cells}
              </Pressable>
            ) : (
              <View key={rowKey(r)} role="row" style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.border, minHeight: 48 }}>{cells}</View>
            );
          })}
        </View>
      </ScrollView>
    </Card>
  );
}

export function Bars({ data, label }: { data: { label: string; value: number; display: string }[]; label: string }) {
  const { c } = useTheme();
  const max = Math.max(1, ...data.map((d) => d.value));
  const H = 180;
  return (
    <Card>
      <Stack gap={4}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="h3">{label}</Text>
          {data.length ? <Text variant="caption" tone="text-muted">{`${data[data.length - 1]!.label}: ${data[data.length - 1]!.display}`}</Text> : null}
        </Row>
        <View aria-hidden style={{ height: H, justifyContent: 'flex-end' }}>
          {/* gridlines */}
          {[0, 0.5, 1].map((g) => <View key={g} style={{ position: 'absolute', left: 0, right: 0, bottom: g * (H - 1), height: 1, backgroundColor: c.border }} />)}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2], height: '100%' }}>
            {data.map((d, i) => {
              const last = i === data.length - 1;
              return (
                <View key={d.label} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                  <View style={{ width: '100%', maxWidth: 44, height: `${Math.max(2, (d.value / max) * 100)}%`, backgroundColor: c.accent, opacity: last ? 1 : 0.38, borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm }} />
                </View>
              );
            })}
          </View>
        </View>
        <View aria-hidden style={{ flexDirection: 'row', gap: space[2] }}>
          {data.map((d) => <Text key={d.label} variant="caption" tone="text-muted" align="center" numberOfLines={1} style={{ flex: 1 }}>{d.label}</Text>)}
        </View>
        {/* Screen-reader / table fallback for the chart */}
        <View style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}>
          {data.map((d) => <Text key={d.label} variant="caption">{`${d.label}: ${d.display}`}</Text>)}
        </View>
      </Stack>
    </Card>
  );
}

/** Horizontal share bar (payment mix, tips split). */
export function ShareRow({ label, value, pct }: { label: string; value: string; pct: number }) {
  const { c } = useTheme();
  return (
    <Stack gap={1}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="label" weight="medium">{label}</Text>
        <Text variant="label" tone="text-muted">{value}</Text>
      </Row>
      <View aria-hidden style={{ height: 8, borderRadius: 4, backgroundColor: c['surface-2'], overflow: 'hidden' }}>
        <View style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', borderRadius: 4, backgroundColor: c.accent }} />
      </View>
    </Stack>
  );
}

export function LoadState({ state, children, rows = 4 }: { state: AsyncState<unknown>; children: ReactNode; rows?: number }) {
  const L = useL();
  if (state.error) {
    return <Banner tone="danger" title={L({ en: "Couldn't load this", ar: 'تعذّر التحميل' })} body={`${L({ en: 'Reference', ar: 'المرجع' })}: ${state.error}`}
      action={<Button size="sm" variant="secondary" label={L({ en: 'Try again', ar: 'حاول مرة أخرى' })} onPress={state.reload} />} />;
  }
  if (state.data === null) return <Stack gap={2} aria-busy>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} height={44} />)}</Stack>;
  return <>{children}</>;
}

export function downloadText(filename: string, text: string) {
  if (Platform.OS !== 'web') return;
  const blob = new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }); // BOM so Excel reads Arabic
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fmtDateTime = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(`${locale}-AE`, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dubai' }).format(new Date(iso));
export const fmtDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(`${locale}-AE`, { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' }).format(new Date(iso));
