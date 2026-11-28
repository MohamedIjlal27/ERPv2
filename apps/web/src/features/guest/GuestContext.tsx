import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { PayError, type Bill } from '@app/core';
import { api, type GuestContext } from '@app/api';
import { useOnline } from '../useOnline';

export type SessionPhase = 'loading' | 'ready' | 'invalid' | 'paused' | 'error';
export type BillPhase = 'loading' | 'ready' | 'error';

export interface GuestState {
  token: string;
  phase: SessionPhase;
  errorCode: string | null;
  ctx: GuestContext | null;
  bill: Bill | null;
  billPhase: BillPhase;
  /** true when the last refresh failed and we're showing an older bill */
  stale: boolean;
  lastUpdated: Date | null;
  online: boolean;
  retry: () => void;
  refreshBill: () => Promise<void>;
}

const Ctx = createContext<GuestState | null>(null);

export function GuestProvider({ token, children }: { token: string; children: ReactNode }) {
  const online = useOnline();
  const [phase, setPhase] = useState<SessionPhase>('loading');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [ctx, setCtx] = useState<GuestContext | null>(null);
  const [bill, setBill] = useState<Bill | null>(null);
  const [billPhase, setBillPhase] = useState<BillPhase>('loading');
  const [stale, setStale] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [attempt, setAttempt] = useState(0);
  const hasBill = useRef(false);

  const refreshBill = useCallback(async () => {
    if (!ctx) return;
    try {
      const b = await api.getOpenBill(ctx.table.id);
      setBill(b);
      hasBill.current = true;
      setBillPhase('ready');
      setStale(false);
      setLastUpdated(new Date());
    } catch {
      // keep showing what we had; only error out if we never loaded anything
      if (hasBill.current) setStale(true);
      else setBillPhase('error');
    }
  }, [ctx]);

  // 1) resolve the QR token
  useEffect(() => {
    let alive = true;
    setPhase('loading');
    api
      .guestSession(token)
      .then((c) => {
        if (!alive) return;
        setCtx(c);
        setPhase(c.venue.acceptingPayments ? 'ready' : 'paused');
      })
      .catch((e: unknown) => {
        if (!alive) return;
        const code = e instanceof PayError ? e.code : 'UNKNOWN';
        setErrorCode(code);
        setPhase(code === 'NOT_FOUND' ? 'invalid' : 'error');
      });
    return () => {
      alive = false;
    };
  }, [token, attempt]);

  // 2) load the bill, then keep it live (Realtime in Supabase, BroadcastChannel in the fake)
  useEffect(() => {
    if (!ctx) return;
    void refreshBill();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = api.subscribeTable(ctx.table.id, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refreshBill(), 120);
    });
    const onVisible = () => document.visibilityState === 'visible' && void refreshBill();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ctx, refreshBill]);

  // 3) never trust a missed event: refetch on reconnect
  useEffect(() => {
    if (online && ctx) void refreshBill();
    if (!online && hasBill.current) setStale(true);
  }, [online, ctx, refreshBill]);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
    void refreshBill();
  }, [refreshBill]);

  return (
    <Ctx.Provider value={{ token, phase, errorCode, ctx, bill, billPhase, stale, lastUpdated, online, retry, refreshBill }}>
      {children}
    </Ctx.Provider>
  );
}

export function useGuest(): GuestState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useGuest must be used inside <GuestProvider>');
  return v;
}
