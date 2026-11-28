import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PayError } from '@app/core';
import { rewards, type DinerProfile, type I18nText } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Skeleton, Stack, Text, radius, space, useTheme } from '@app/ui';

/** Where the guest pay pages live (opened after scanning a table QR). */
export const GUEST_URL = process.env.EXPO_PUBLIC_GUEST_URL ?? 'http://localhost:8081';

export function useL() {
  const { locale } = useI18n();
  return (s: { en: string; ar: string }) => (locale === 'ar' ? s.ar : s.en);
}
export function useTx() {
  const { locale } = useI18n();
  return (x: I18nText | null | undefined) => (x ? (locale === 'ar' && x.ar ? x.ar : x.en) : '');
}

interface Ctx { me: DinerProfile | null; ready: boolean; refresh: () => void }
const MeCtx = createContext<Ctx | null>(null);

export function MeProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<DinerProfile | null>(null);
  const [ready, setReady] = useState(false);
  const refresh = useCallback(() => { setMe(rewards.session()); setReady(true); }, []);
  useEffect(() => { refresh(); return rewards.subscribe(refresh); }, [refresh]);
  return <MeCtx.Provider value={{ me, ready, refresh }}>{children}</MeCtx.Provider>;
}
export function useMe() {
  const v = useContext(MeCtx);
  if (!v) throw new Error('useMe outside MeProvider');
  return v;
}

export interface Loaded<T> { data: T | null; error: string | null; refreshing: boolean; reload: () => void }
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    let alive = true;
    setRefreshing(true);
    fn().then((d) => alive && (setData(d), setError(null)))
      .catch((e: unknown) => alive && setError(e instanceof PayError ? e.code : 'UNKNOWN'))
      .finally(() => alive && setRefreshing(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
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
      <ScrollView contentContainerStyle={{ padding: space[4], paddingTop: 0, gap: space[3], paddingBottom: footer ? 140 : space[8] }}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
        {children}
      </ScrollView>
      {footer ? <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: space[4], backgroundColor: c.bg, borderTopWidth: 1, borderTopColor: c.border }}>{footer}</View> : null}
    </SafeAreaView>
  );
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return <Stack gap={2} aria-busy>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} height={72} />)}</Stack>;
}
export function ErrorBox({ code, onRetry }: { code: string; onRetry: () => void }) {
  const L = useL();
  return <Banner tone="danger" title={L({ en: "Couldn't load this", ar: 'تعذّر التحميل' })} body={`${L({ en: 'Reference', ar: 'المرجع' })}: ${code}`}
    action={<Button size="sm" variant="secondary" label={L({ en: 'Try again', ar: 'حاول مرة أخرى' })} onPress={onRetry} />} />;
}
export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable role="tab" aria-selected={selected} onPress={onPress} style={{ minHeight: 44, paddingHorizontal: space[4], justifyContent: 'center', borderRadius: radius.pill, backgroundColor: selected ? c.accent : c['surface-2'] }}>
      <Text variant="label" weight="semibold" tone={selected ? 'on-accent' : 'text'}>{label}</Text>
    </Pressable>
  );
}
export const fmtDate = (iso: string, locale: string) => new Intl.DateTimeFormat(`${locale}-AE`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' }).format(new Date(iso));
