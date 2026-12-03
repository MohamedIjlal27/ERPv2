import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Platform, Pressable, ScrollView, View, type ViewStyle } from 'react-native';
import { Link, usePathname, useRouter } from 'expo-router';
import { ChefHat, Delete, LayoutGrid, Lock, Printer, Wallet } from 'lucide-react-native';
import { PayError, type PosAction } from '@app/core';
import { pos, type PosSession } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Row, Stack, Text, radius, space, useTheme } from '@app/ui';
import { LangToggle } from '@/components/GuestShell';
import { outbox, setWorkOffline, sync, useConnectivity } from './offline';

/** Inline bilingual copy (AR drafts for review). */
export function useL() {
  const { locale } = useI18n();
  return (s: { en: string; ar: string }) => (locale === 'ar' ? s.ar : s.en);
}

/* ------------------------------------------------------------- session */
interface Ctx { session: PosSession | null; ready: boolean; setSession: (s: PosSession | null) => void }
const SessionCtx = createContext<Ctx | null>(null);

export function PosProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<PosSession | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { setSession(pos.session()); setReady(true); }, []);
  return <SessionCtx.Provider value={{ session, ready, setSession }}>{children}</SessionCtx.Provider>;
}
export function usePosSession() {
  const v = useContext(SessionCtx);
  if (!v) throw new Error('usePosSession outside PosProvider');
  return v;
}

export interface Loaded<T> { data: T | null; error: string | null; reload: () => void }
/** Load + live reload whenever any tab (another register, a guest paying by QR, the kitchen) changes data. */
export function usePosLoad<T>(fn: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    let alive = true;
    fn().then((d) => alive && (setData(d), setError(null))).catch((e: unknown) => alive && setError(e instanceof PayError ? e.code : 'UNKNOWN'));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  useEffect(() => pos.subscribe(reload), [reload]);
  return { data, error, reload };
}

/* ------------------------------------------------------------- overlay */
export function Overlay({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { c } = useTheme();
  const L = useL();
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const sheet = (
    <View style={{ position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center', padding: space[4], zIndex: 50 }}>
      <View role="dialog" aria-modal aria-label={title} style={{ width: '100%', maxWidth: wide ? 720 : 440, maxHeight: '92%' as never, backgroundColor: c.surface, borderRadius: radius.xl, padding: space[5], gap: space[4] }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="h2" level={2} style={{ flex: 1 }}>{title}</Text>
          <Button size="sm" variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
        </Row>
        <ScrollView contentContainerStyle={{ gap: space[4] }}>{children}</ScrollView>
      </View>
    </View>
  );
  // every RN-web view is its own stacking context, so a dialog opened from a header would sit under
  // the page: render it at the end of <body> instead
  return Platform.OS === 'web' && typeof document !== 'undefined' ? createPortal(sheet, document.body) : sheet;
}

/* ------------------------------------------------------------- PIN pad */
export function PinPad({ label, onSubmit, busy, error }: { label: string; onSubmit: (pin: string) => void; busy?: boolean; error?: string | null }) {
  const { c } = useTheme();
  const L = useL();
  const [pin, setPin] = useState('');
  const press = (d: string) => setPin((p) => (p.length < 6 ? p + d : p));
  const submit = useCallback(() => { if (pin.length >= 4) { onSubmit(pin); setPin(''); } }, [pin, onSubmit]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
      else if (e.key === 'Enter') submit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [submit]);
  const key = (k: string, a11y: string, onPress: () => void, content?: ReactNode) => (
    <Pressable key={k} role="button" aria-label={a11y} onPress={onPress} disabled={busy}
      style={{ flexBasis: '30%', flexGrow: 1, height: 64, borderRadius: radius.lg, backgroundColor: c['surface-2'], alignItems: 'center', justifyContent: 'center' }}>
      {content ?? <Text variant="bodyLg" weight="semibold" style={{ fontSize: 26 }}>{k}</Text>}
    </Pressable>
  );
  return (
    <Stack gap={3}>
      <Text variant="label" weight="semibold" nativeID="pin-label">{label}</Text>
      <Row gap={2} style={{ justifyContent: 'center' }} >
        <View role="status" aria-live="polite" aria-label={L({ en: `${pin.length} digits entered`, ar: `تم إدخال ${pin.length} أرقام` })} style={{ flexDirection: 'row', gap: space[2] }}>
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
            <View key={i} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: i < pin.length ? c.accent : c.border }} />
          ))}
        </View>
      </Row>
      {error ? <Banner tone="danger" body={error} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => key(d, d, () => press(d)))}
        {key('clear', L({ en: 'Delete digit', ar: 'حذف رقم' }), () => setPin((p) => p.slice(0, -1)), <Delete size={24} color={c.text} />)}
        {key('0', '0', () => press('0'))}
        <Pressable role="button" aria-label={L({ en: 'Enter PIN', ar: 'إدخال الرمز' })} onPress={submit} disabled={busy || pin.length < 4}
          style={{ flexBasis: '30%', flexGrow: 1, height: 64, borderRadius: radius.lg, backgroundColor: pin.length >= 4 ? c.accent : c['surface-2'], alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="label" weight="semibold" tone={pin.length >= 4 ? 'on-accent' : 'text-muted'}>{L({ en: 'Enter', ar: 'دخول' })}</Text>
        </Pressable>
      </View>
    </Stack>
  );
}

/* ---------------------------------------------- manager approval prompt */
type Pending = { action: PosAction; title: string; run: (pin: string) => Promise<unknown>; resolve: (ok: boolean) => void };

/**
 * `guarded(title, action, fn)` runs fn(); if the server answers "needs approval", it asks for a
 * manager PIN and runs fn(pin) once more. The PIN goes to the server with the action, never stored.
 */
export function useApproval() {
  const L = useL();
  const [pending, setPending] = useState<Pending | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef<Pending | null>(null);
  pendingRef.current = pending;

  const guarded = useCallback(async (title: string, action: PosAction, fn: (pin?: string) => Promise<unknown>): Promise<boolean> => {
    try {
      await fn();
      return true;
    } catch (e) {
      if (!(e instanceof PayError && e.code === 'FORBIDDEN' && (e.detail as { needsApproval?: boolean } | undefined)?.needsApproval)) throw e;
      setErr(null);
      return new Promise<boolean>((resolve) => setPending({ action, title, run: (pin) => fn(pin), resolve }));
    }
  }, []);

  const prompt = pending ? (
    <Overlay title={L({ en: 'Manager approval', ar: 'موافقة المدير' })} onClose={() => { pending.resolve(false); setPending(null); }}>
      <Text variant="body">{pending.title}</Text>
      <PinPad label={L({ en: 'Manager PIN', ar: 'رمز المدير' })} busy={busy} error={err}
        onSubmit={async (pin) => {
          const p = pendingRef.current;
          if (!p) return;
          setBusy(true);
          try {
            await p.run(pin);
            p.resolve(true);
            setPending(null);
          } catch (e) {
            setErr(e instanceof PayError && e.code === 'FORBIDDEN' ? L({ en: 'That PIN can’t approve this.', ar: 'هذا الرمز لا يمكنه الموافقة على ذلك.' }) : L({ en: 'That did not work. Try again.', ar: 'لم ينجح ذلك. حاول مرة أخرى.' }));
          } finally {
            setBusy(false);
          }
        }} />
    </Overlay>
  ) : null;
  return { guarded, prompt };
}

/* ---------------------------------------------------------------- shell */
export function PosShell({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  const { session, ready, setSession } = usePosSession();
  const { c } = useTheme();
  const L = useL();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => { if (ready && !session) router.replace('/pos'); }, [ready, session, router]);
  if (!ready || !session) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  const tabs: [string, string, typeof LayoutGrid][] = [
    ['/pos/register', L({ en: 'Register', ar: 'الكاشير' }), LayoutGrid],
    ['/pos/kitchen', L({ en: 'Kitchen', ar: 'المطبخ' }), ChefHat],
    ['/pos/shift', L({ en: 'Shift & cash', ar: 'الوردية والنقد' }), Wallet],
    ['/pos/printers', L({ en: 'Printers', ar: 'الطابعات' }), Printer],
  ];
  return (
    <View style={{ flex: 1, minHeight: '100%' as never, backgroundColor: c.bg }}>
      <View style={{ backgroundColor: c['surface-inverse'], paddingHorizontal: space[4], paddingVertical: space[2], gap: space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Text variant="h3" tone="text-inverse">Halabill POS</Text>
          <Text variant="caption" tone="text-inverse" numberOfLines={1} style={{ flex: 1 }}>{`${session.name} · ${session.venueName}`}</Text>
          <ConnectionBadge />
          <LangToggle />
          <Pressable role="button" aria-label={L({ en: 'Lock the register', ar: 'قفل نقطة البيع' })} onPress={() => { pos.signOut(); setSession(null); }}
            style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Lock size={20} color={c['text-inverse']} />
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View role="tablist" aria-label={L({ en: 'POS sections', ar: 'أقسام نقطة البيع' })} style={{ flexDirection: 'row', gap: space[1] }}>
            {tabs.map(([href, label, Icon]) => {
              const on = path.startsWith(href);
              return (
                <Link key={href} href={href as never} asChild>
                  <Pressable role="tab" aria-selected={on} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44, paddingHorizontal: space[3], borderRadius: radius.md, backgroundColor: on ? c.accent : 'transparent' }}>
                    <Icon size={18} color={on ? c['on-accent'] : c['text-inverse']} />
                    <Text variant="label" weight="semibold" tone={on ? 'on-accent' : 'text-inverse'}>{label}</Text>
                  </Pressable>
                </Link>
              );
            })}
          </View>
        </ScrollView>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[4], paddingTop: space[3], gap: space[3], flexWrap: 'wrap' }}>
        <Text variant="h1">{title}</Text>
        {right}
      </View>
      <View style={{ flex: 1, padding: space[4] } as ViewStyle}>{children}</View>
    </View>
  );
}

export const errText = (L: (s: { en: string; ar: string }) => string, code: string | null) =>
  !code ? null
  : code === 'BILL_CHANGED' ? L({ en: 'The bill changed (a guest may be paying). Check and try again.', ar: 'تغيّرت الفاتورة (قد يكون ضيف يدفع). تحقق وحاول مرة أخرى.' })
  : code === 'EXCEEDS_REMAINING' ? L({ en: 'That is more than what is left to pay.', ar: 'هذا أكثر من المبلغ المتبقي.' })
  : code === 'ITEM_UNAVAILABLE' ? L({ en: 'That item is sold out or a guest is paying for it.', ar: 'هذا العنصر نافد أو يدفع ثمنه ضيف.' })
  : code === 'INVALID_INPUT' ? L({ en: 'Check the details and try again.', ar: 'تحقق من التفاصيل وحاول مرة أخرى.' })
  : code === 'FORBIDDEN' ? L({ en: 'Not allowed for your role.', ar: 'غير مسموح لدورك.' })
  : `${L({ en: 'Something went wrong', ar: 'حدث خطأ' })} (${code})`;

/** Online/offline state, waiting actions, "Work offline" switch and anything the server refused on sync. */
function ConnectionBadge() {
  const net = useConnectivity();
  const { c } = useTheme();
  const L = useL();
  const [open, setOpen] = useState(false);
  const n = net.pending.length;
  const label = net.offline
    ? L({ en: n ? `Offline · ${n} waiting` : 'Offline', ar: n ? `دون اتصال · ${n} بانتظار` : 'دون اتصال' })
    : net.syncing ? L({ en: 'Syncing…', ar: 'جارٍ المزامنة…' })
    : n ? L({ en: `${n} waiting`, ar: `${n} بانتظار` }) : L({ en: 'Online', ar: 'متصل' });
  const dot = net.offline ? c.warning : net.failed.length ? c.danger : '#4ADE80';
  return (
    <View>
      <Pressable role="button" aria-label={L({ en: `Connection: ${label}${net.failed.length ? `, ${net.failed.length} need attention` : ''}`, ar: `الاتصال: ${label}` })} onPress={() => setOpen((o) => !o)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: space[3], borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.12)' }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
        <Text variant="caption" weight="semibold" tone="text-inverse">{label}</Text>
        {net.failed.length ? <Text variant="caption" weight="bold" style={{ color: '#FCA5A5' }}>{`· ${net.failed.length} !`}</Text> : null}
      </Pressable>
      {open ? (
        <Overlay title={L({ en: 'Connection', ar: 'الاتصال' })} onClose={() => setOpen(false)}>
          <Text variant="body">{net.offline
            ? L({ en: 'Working offline. Ringing in, sending to the kitchen and cash keep working; they sync when the connection is back.', ar: 'تعمل دون اتصال. الإدخال والإرسال للمطبخ والنقد مستمرة وتتم مزامنتها عند عودة الاتصال.' })
            : L({ en: 'Online. Everything is saved on the server as you go.', ar: 'متصل. يُحفظ كل شيء على الخادم أولًا بأول.' })}</Text>
          {net.lastSync ? <Text variant="caption" tone="text-muted">{L({ en: `Last sync: ${net.lastSync.done} sent, ${net.lastSync.failed} refused.`, ar: `آخر مزامنة: أُرسل ${net.lastSync.done}، ورُفض ${net.lastSync.failed}.` })}</Text> : null}
          <Button variant={net.simulated ? 'primary' : 'secondary'} label={net.simulated ? L({ en: 'Go back online', ar: 'العودة للاتصال' }) : L({ en: 'Work offline (try it)', ar: 'العمل دون اتصال (للتجربة)' })} onPress={() => setWorkOffline(!net.simulated)} />
          {!net.offline && net.pending.length ? <Button variant="secondary" label={L({ en: 'Sync now', ar: 'زامن الآن' })} onPress={() => void sync()} /> : null}
          {net.failed.length ? (
            <Stack gap={2}>
              <Text variant="h3">{L({ en: 'Needs attention', ar: 'تحتاج إلى مراجعة' })}</Text>
              {net.failed.map((o) => (
                <Row key={o.id} style={{ justifyContent: 'space-between' }}>
                  <Text variant="label" style={{ flex: 1 }}>{`${o.kind} · ${o.failed?.code}`}</Text>
                  <Button size="sm" variant="ghost" label={L({ en: 'Dismiss', ar: 'تجاهل' })} onPress={() => outbox.discard(o.id)} />
                </Row>
              ))}
              <Text variant="caption" tone="text-muted">{L({ en: 'These were refused by the server (for example an item sold out meanwhile). Ring them in again if they still apply.', ar: 'رفضها الخادم (مثل صنف نفد خلال ذلك). أدخلها من جديد إن كانت لا تزال مطلوبة.' })}</Text>
            </Stack>
          ) : null}
        </Overlay>
      ) : null}
    </View>
  );
}
