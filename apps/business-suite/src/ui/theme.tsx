import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { color, type ColorMode, type ColorRole } from './tokens';

export type Palette = Record<ColorRole, string>;
interface Theme { mode: ColorMode; c: Palette; setMode: (m: ColorMode | 'system') => void; preference: ColorMode | 'system' }
const Ctx = createContext<Theme | null>(null);
const KEY = 'bs:theme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [pref, setPref] = useState<ColorMode | 'system'>('system');
  useEffect(() => { try { const s = window.localStorage.getItem(KEY); if (s === 'light' || s === 'dark' || s === 'system') setPref(s); } catch { /* blocked */ } }, []);
  const mode: ColorMode = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  useEffect(() => { if (Platform.OS === 'web' && typeof document !== 'undefined') { document.documentElement.dataset.theme = mode; document.body.style.backgroundColor = color[mode].bg; } }, [mode]);
  const value = useMemo<Theme>(() => ({ mode, c: color[mode] as Palette, preference: pref, setMode: (m) => { setPref(m); try { window.localStorage.setItem(KEY, m); } catch { /* blocked */ } } }), [mode, pref]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useTheme(): Theme { const t = useContext(Ctx); if (!t) throw new Error('useTheme must be used inside <ThemeProvider>'); return t; }
