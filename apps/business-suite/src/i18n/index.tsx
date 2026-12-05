import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { formatDateTime } from '@kit/dates';
import { formatAed } from '@/core/money';

export type Locale = 'en' | 'ar';
export type Pair = { en: string; ar: string };
interface Ctx { locale: Locale; setLocale: (l: Locale) => void; isRTL: boolean; L: (p: Pair) => string; money: (fils: number) => string; dateTime: (iso: string) => string }
const I18n = createContext<Ctx | null>(null);
const KEY = 'bs:locale';

/** Text sits next to the code that shows it, as { en, ar } pairs: translation is reviewed in context. Western digits in both languages. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');
  useEffect(() => { try { const s = window.localStorage.getItem(KEY); if (s === 'ar' || s === 'en') setLocaleState(s); } catch { /* blocked */ } }, []);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.lang = locale; document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);
  const setLocale = useCallback((l: Locale) => { setLocaleState(l); try { window.localStorage.setItem(KEY, l); } catch { /* blocked */ } }, []);
  const value = useMemo<Ctx>(() => ({ locale, setLocale, isRTL: locale === 'ar', L: (p) => (locale === 'ar' ? p.ar : p.en), money: (f) => formatAed(f, locale), dateTime: (iso) => formatDateTime(iso, locale) }), [locale, setLocale]);
  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}
export function useI18n(): Ctx { const c = useContext(I18n); if (!c) throw new Error('useI18n must be used inside <I18nProvider>'); return c; }
export const useL = () => useI18n().L;
