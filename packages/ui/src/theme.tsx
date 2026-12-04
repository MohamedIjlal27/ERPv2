import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, useColorScheme, type TextStyle } from 'react-native';
import { color, font, type ColorMode, type ColorRole } from './tokens';
import { useI18n } from '@app/i18n';

export type Palette = Record<ColorRole, string>;

interface Theme {
  mode: ColorMode;
  c: Palette;
}

const ThemeCtx = createContext<Theme | null>(null);

export function ThemeProvider({ children, mode: forced }: { children: ReactNode; mode?: ColorMode }) {
  const system = useColorScheme();
  // Web pages are pre-rendered in light mode; apply the system scheme after hydration so React re-renders
  // every style (a hydration-time mismatch would leave the static light styles on screen).
  const [hydrated, setHydrated] = useState(Platform.OS !== 'web');
  useEffect(() => setHydrated(true), []);
  const mode: ColorMode = forced ?? (hydrated && system === 'dark' ? 'dark' : 'light');
  const value = useMemo(() => ({ mode, c: color[mode] as Palette }), [mode]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): Theme {
  const t = useContext(ThemeCtx);
  if (!t) throw new Error('useTheme must be used inside <ThemeProvider>');
  return t;
}

export type Weight = 'regular' | 'medium' | 'semibold' | 'bold';
export type Size = keyof typeof font.size;

const weightNum: Record<Weight, '400' | '500' | '600' | '700'> = { regular: '400', medium: '500', semibold: '600', bold: '700' };

/** Font family + weight + line height for the current script. Web uses CSS stacks, native uses loaded font names. */
export function useType() {
  const { locale } = useI18n();
  const script = locale === 'ar' ? 'arabic' : 'latin';
  return (size: Size, weight: Weight = 'regular'): TextStyle => {
    const w = weightNum[weight];
    const family =
      Platform.OS === 'web'
        ? locale === 'ar' ? font.family.arabic : font.family.sans
        : font.native[locale === 'ar' ? 'arabic' : 'sans'][w];
    return {
      fontFamily: family,
      fontWeight: Platform.OS === 'web' ? w : undefined,
      fontSize: font.size[size],
      lineHeight: font.lineHeight[script][size],
    };
  };
}

const mix = (hex: string, withHex: string, t: number) => {
  const a = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(a(hex, i) * (1 - t) + a(withHex, i) * t).toString(16).padStart(2, '0')).join('')}`;
};

/**
 * A venue's own accent colour for its guest pages. The caller has checked it keeps white text at WCAG AA.
 * Light mode only: dark mode keeps its tuned accent so contrast on dark surfaces is never at risk.
 */
export function BrandScope({ accent, children }: { accent: string | null | undefined; children: ReactNode }) {
  const parent = useTheme();
  const value = useMemo(() => {
    if (!accent || !/^#[0-9a-f]{6}$/i.test(accent) || parent.mode !== 'light') return parent;
    return { mode: parent.mode, c: { ...parent.c, accent, 'accent-hover': mix(accent, '#000000', 0.15), 'accent-soft': mix(accent, '#ffffff', 0.9), 'on-accent-soft': mix(accent, '#000000', 0.25), 'on-accent': '#FFFFFF' } as Palette };
  }, [accent, parent]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}
