import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PayError } from '@app/core';
import { dashboard, type StaffSession } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Skeleton, Stack, Text, radius, space, useTheme } from '@app/ui';

/** Inline bilingual copy (AR drafts for review). */
export function useL() {
  const { locale } = useI18n();
  return (s: { en: string; ar: string }) => (locale === 'ar' ? s.ar : s.en);
}

interface Ctx { session: StaffSession | null; ready: boolean; setSession: (s: StaffSession | null) => void }
const SessionCtx = createContext<Ctx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { setSession(dashboard.session()); setReady(true); }, []);
  return <SessionCtx.Provider value={{ session, ready, setSession }}>{children}</SessionCtx.Provider>;
}
export function useSession() {
  const v = useContext(SessionCtx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

export interface Loaded<T> { data: T | null; error: string | null; refreshing: boolean; reload: () => void }

/** Load + live reload on backend broadcast + pull-to-refresh state. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  const venueId = useContext(SessionCtx)?.session?.venueId ?? null; // reload when the venue changes
  useEffect(() => {
    let alive = true;
    setRefreshing(true);
    fn().then((d) => alive && (setData(d), setError(null)))
      .catch((e: unknown) => alive && setError(e instanceof PayError ? e.code : 'UNKNOWN'))
      .finally(() => alive && setRefreshing(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n, venueId]);
  useEffect(() => dashboard.subscribe(reload), [reload]);
  return { data, error, refreshing, reload };
}

export function Screen({ title, children, right, onRefresh, refreshing, footer }: { title: string; children: ReactNode; right?: ReactNode; onRefresh?: () => void; refreshing?: boolean; footer?: ReactNode }) {
  const { c } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['top']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[4], paddingVertical: space[3], gap: space[2] }}>
        <Text variant="h1" style={{ flex: 1 }}>{title}</Text>
        {right}
      </View>
      <ScrollView
        contentContainerStyle={{ padding: space[4], paddingTop: 0, gap: space[3], paddingBottom: footer ? 120 : space[8] }}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
      >
        {children}
      </ScrollView>
      {footer ? <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: space[4], backgroundColor: c.bg, borderTopWidth: 1, borderTopColor: c.border }}>{footer}</View> : null}
    </SafeAreaView>
  );
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return <Stack gap={2} aria-busy>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} height={64} />)}</Stack>;
}

export function ErrorBox({ code, onRetry }: { code: string; onRetry: () => void }) {
  const L = useL();
  return <Banner tone="danger" title={L({ en: "Couldn't load this", ar: 'تعذّر التحميل' })} body={`${L({ en: 'Reference', ar: 'المرجع' })}: ${code}`}
    action={<Button size="sm" variant="secondary" label={L({ en: 'Try again', ar: 'حاول مرة أخرى' })} onPress={onRetry} />} />;
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable role="tab" aria-selected={selected} onPress={onPress}
      style={{ minHeight: 44, paddingHorizontal: space[4], justifyContent: 'center', borderRadius: radius.pill, backgroundColor: selected ? c.accent : c['surface-2'] }}>
      <Text variant="label" weight="semibold" tone={selected ? 'on-accent' : 'text'}>{label}</Text>
    </Pressable>
  );
}

export const ROLE: Record<string, { en: string; ar: string }> = {
  owner: { en: 'Owner', ar: 'المالك' }, manager: { en: 'Manager', ar: 'المدير' }, cashier: { en: 'Cashier', ar: 'أمين الصندوق' }, waiter: { en: 'Waiter', ar: 'النادل' },
};

export const ago = (iso: string, locale: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (m < 60) return rtf.format(-m, 'minute');
  if (m < 60 * 24) return rtf.format(-Math.round(m / 60), 'hour');
  return rtf.format(-Math.round(m / 1440), 'day');
};

/** Venue switcher for staff who work at more than one venue (S31). */
export function VenueSwitcher({ compact = false }: { compact?: boolean }) {
  const { session, setSession } = useSession();
  const L = useL();
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  if (!session || session.venues.length < 2) return null;
  const go = async (venueId: string) => {
    if (venueId === session.venueId || busy) return;
    setBusy(true);
    try { setSession(await dashboard.switchVenue(venueId)); } finally { setBusy(false); }
  };
  if (compact) {
    const next = session.venues.find((v) => v.venueId !== session.venueId)!;
    return (
      <Pressable role="button" aria-label={L({ en: `Venue: ${session.venueName}. Switch to ${next.name}`, ar: `المنشأة: ${session.venueName}. التبديل إلى ${next.name}` })}
        onPress={() => void go(next.venueId)} disabled={busy}
        style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.pill, borderWidth: 1, borderColor: c['border-input'], maxWidth: 180 }}>
        <Text variant="caption" weight="semibold" numberOfLines={1}>{session.venueName}</Text>
      </Pressable>
    );
  }
  return (
    <Stack gap={2}>
      <Text variant="label" weight="semibold" nativeID="staff-venue-label">{L({ en: 'Venue', ar: 'المنشأة' })}</Text>
      <View role="radiogroup" aria-labelledby="staff-venue-label" style={{ gap: space[2] }}>
        {session.venues.map((v) => {
          const on = v.venueId === session.venueId;
          return (
            <Pressable key={v.venueId} role="radio" aria-checked={on} onPress={() => void go(v.venueId)}
              style={{ minHeight: 48, padding: space[3], borderRadius: radius.md, borderWidth: on ? 2 : 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? c['accent-soft'] : c.surface }}>
              <Text variant="body" weight={on ? 'semibold' : 'medium'} tone={on ? 'on-accent-soft' : 'text'}>{v.name}</Text>
              <Text variant="caption" tone={on ? 'on-accent-soft' : 'text-muted'}>{L(ROLE[v.role] ?? { en: v.role, ar: v.role })}</Text>
            </Pressable>
          );
        })}
      </View>
    </Stack>
  );
}
