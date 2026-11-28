import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { I18nManager, Platform } from 'react-native';
import { formatMoney, spokenMoney, type Locale, type Minor } from '@app/core';
import { ar, en, type MessageKey } from './messages';

export { en, ar, type MessageKey };

const tables: Record<Locale, Record<MessageKey, string>> = { en, ar };

export type Vars = Record<string, string | number>;

export function translate(locale: Locale, key: MessageKey, vars?: Vars): string {
  const raw = tables[locale][key] ?? en[key] ?? key;
  return vars ? raw.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`)) : raw;
}

export interface I18n {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  isRTL: boolean;
  t: (key: MessageKey, vars?: Vars) => string;
  money: (minor: Minor) => string;
  spoken: (minor: Minor) => string;
  setLocale: (l: Locale) => void;
}

const Ctx = createContext<I18n | null>(null);

const STORAGE_KEY = 'locale';

function initialLocale(fallback: Locale): Locale {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'ar' || saved === 'en') return saved;
    } catch {
      /* storage blocked: use fallback */
    }
    if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ar')) return 'ar';
  }
  return fallback;
}

export function I18nProvider({ children, defaultLocale = 'en' }: { children: ReactNode; defaultLocale?: Locale }) {
  const [locale, setLocaleState] = useState<Locale>(() => initialLocale(defaultLocale));

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.documentElement.lang = l;
      document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
      try {
        window.localStorage.setItem(STORAGE_KEY, l);
      } catch {
        /* ignore */
      }
    } else {
      // Native: direction change needs a reload; the app shell calls Updates.reloadAsync().
      I18nManager.allowRTL(true);
      I18nManager.forceRTL(l === 'ar');
    }
  }, []);

  const value = useMemo<I18n>(() => {
    const isRTL = locale === 'ar';
    return {
      locale,
      dir: isRTL ? 'rtl' : 'ltr',
      isRTL,
      t: (key, vars) => translate(locale, key, vars),
      money: (minor) => formatMoney(minor, { locale }),
      spoken: (minor) => spokenMoney(minor, locale),
      setLocale,
    };
  }, [locale, setLocale]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n must be used inside <I18nProvider>');
  return v;
}
