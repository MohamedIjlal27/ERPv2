import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type SessionInfo } from '@/data';

const Ctx = createContext<{ session: SessionInfo | null; ready: boolean } | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const read = () => setSession(api.session());
    // with a real database the sign-in is restored from the browser before the app decides whether to show the sign-in page
    void (api.auth ? api.auth.restore().catch(() => null) : Promise.resolve(null)).then(() => { read(); setReady(true); });
    return api.subscribe(read);
  }, []);
  return <Ctx.Provider value={{ session, ready }}>{children}</Ctx.Provider>;
}
export function useSession() { const c = useContext(Ctx); if (!c) throw new Error('useSession must be used inside <SessionProvider>'); return c; }
