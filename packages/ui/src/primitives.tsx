import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Text as RNText,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { formatMoney, spokenMoney, type Minor } from '@app/core';
import { useI18n } from '@app/i18n';
import { useTheme, useType, type Size, type Weight } from './theme';
import { radius, size as sz, space } from './tokens';
import type { ColorRole } from './tokens';

export type SpaceKey = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12 | 16;
/** Spacing scale lookup with numeric keys. */
export const sp = (k: SpaceKey): number => (space as Record<string, number>)[String(k)] ?? 0;

/* ------------------------------------------------------------------ Text */
type Variant = 'display' | 'h1' | 'h2' | 'h3' | 'bodyLg' | 'body' | 'label' | 'caption';
const variants: Record<Variant, [Size, Weight]> = {
  display: ['display', 'bold'], h1: ['2xl', 'bold'], h2: ['xl', 'semibold'], h3: ['lg', 'semibold'],
  bodyLg: ['lg', 'regular'], body: ['md', 'regular'], label: ['sm', 'medium'], caption: ['xs', 'regular'],
};

export interface TextProps {
  children: ReactNode;
  variant?: Variant;
  tone?: ColorRole;
  weight?: Weight;
  align?: 'auto' | 'center';
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  accessibilityLabel?: string;
  live?: boolean;
  lang?: string;
  nativeID?: string;
  /** heading level override, e.g. h1 styling on a section heading that must be an h2 */
  level?: 1 | 2 | 3 | 4;
}

export function Text({ children, variant = 'body', tone = 'text', weight, align = 'auto', style, numberOfLines, accessibilityLabel, live, lang, nativeID, level }: TextProps) {
  const { c } = useTheme();
  const type = useType();
  const { locale } = useI18n();
  const [s, w] = variants[variant];
  // tighter tracking on Latin headings reads more crafted; Arabic keeps default spacing
  const tracking = locale === 'ar' ? 0 : variant === 'display' ? -1.1 : variant === 'h1' ? -0.5 : variant === 'h2' ? -0.25 : 0;
  const heading = level ?? (variant === 'display' || variant === 'h1' ? 1 : variant === 'h2' ? 2 : variant === 'h3' ? 3 : undefined);
  return (
    <RNText
      nativeID={nativeID}
      role={heading ? 'heading' : undefined}
      aria-level={heading}
      aria-live={live ? 'polite' : undefined}
      accessibilityLabel={accessibilityLabel}
      numberOfLines={numberOfLines}
      // @ts-expect-error lang is forwarded to the DOM by react-native-web
      lang={lang}
      style={[type(s, weight ?? w), { color: c[tone], textAlign: align, letterSpacing: tracking }, style]}
    >
      {children}
    </RNText>
  );
}

/* ------------------------------------------------------------ AmountText */
export function AmountText({ minor, variant = 'body', tone, weight, style, currency }: { minor: Minor; variant?: Variant; tone?: ColorRole; weight?: Weight; style?: StyleProp<TextStyle>; currency?: string }) {
  const { money, spoken, locale } = useI18n();
  return (
    <Text variant={variant} tone={tone} weight={weight} style={[{ fontVariant: ['tabular-nums'] }, style]} accessibilityLabel={currency ? spokenMoney(minor, locale, currency) : spoken(minor)}>
      {currency ? formatMoney(minor, { locale, currency }) : money(minor)}
    </Text>
  );
}

/* ---------------------------------------------------------------- Button */
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'highlight';
export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  icon?: ReactNode;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function Button({ label, onPress, variant = 'primary', size = 'md', disabled, loading, full, icon, accessibilityLabel, testID, style }: ButtonProps) {
  const { c } = useTheme();
  const type = useType();
  // double-tap guard: ignore a repeat of the SAME action within 600 ms. Keyed by label so a reused
  // button whose action changed (e.g. a footer that moves Tip -> Checkout) accepts the next tap at once.
  const lastPress = useRef<{ at: number; label: string }>({ at: 0, label: '' });
  // once the previous action has finished (loading true -> false), the next tap is deliberate: let it through
  const wasLoading = useRef(!!loading);
  useEffect(() => {
    if (wasLoading.current && !loading) lastPress.current = { at: 0, label: '' };
    wasLoading.current = !!loading;
  }, [loading]);
  const palette: Record<ButtonVariant, { bg: string; fg: string; border: string; hover: string }> = {
    primary: { bg: c.accent, fg: c['on-accent'], border: c.accent, hover: c['accent-hover'] },
    secondary: { bg: c.surface, fg: c.text, border: c.border, hover: c['surface-2'] },
    ghost: { bg: 'transparent', fg: c.accent, border: 'transparent', hover: c['accent-soft'] },
    danger: { bg: c.danger, fg: c['on-danger'], border: c.danger, hover: c.danger },
    highlight: { bg: c.highlight, fg: c['on-highlight'], border: c.highlight, hover: c.highlight },
  };
  const p = palette[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      role="button"
      aria-label={accessibilityLabel ?? label}
      aria-disabled={inactive || undefined}
      aria-busy={loading || undefined}
      disabled={inactive}
      onPress={() => {
        const t = Date.now();
        if (t - lastPress.current.at < 600 && lastPress.current.label === label) return;
        lastPress.current = { at: t, label };
        onPress?.();
      }}
      style={(state) => {
        const { pressed, hovered, focused } = state as { pressed: boolean; hovered?: boolean; focused?: boolean };
        return [
          {
            minHeight: sz.control[size], paddingHorizontal: size === 'sm' ? space[3] : size === 'lg' ? space[5] : space[4], borderRadius: size === 'lg' ? radius.lg : radius.md, borderWidth: 1,
            backgroundColor: hovered && !inactive ? p.hover : p.bg, borderColor: hovered && !inactive && variant === 'secondary' ? c['border-input'] : p.border,
            flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2],
            opacity: disabled ? 0.45 : 1, alignSelf: full ? 'stretch' : 'auto',
            transform: [{ scale: pressed && !inactive ? 0.98 : 1 }],
            ...(variant === 'primary' || variant === 'secondary' || variant === 'danger'
              ? { boxShadow: variant === 'secondary' ? '0 1px 2px rgba(15,23,42,0.06)' : '0 1px 2px rgba(15,23,42,0.12), inset 0 1px 0 rgba(255,255,255,0.12)' }
              : null),
          } as ViewStyle,
          focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2 } as ViewStyle) : null,
          style,
        ];
      }}
    >
      {loading ? <ActivityIndicator size="small" color={p.fg} /> : icon}
      <RNText numberOfLines={1} style={[type(size === 'lg' ? 'md' : 'sm', 'semibold'), { color: p.fg, letterSpacing: 0.1 }]}>{label}</RNText>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ Card */
export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const { c, mode } = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: mode === 'dark' ? c['surface-2'] : c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: mode === 'dark' ? c['surface-2'] : c.border,
          boxShadow: mode === 'dark' ? 'none' : '0 1px 2px rgba(15,23,42,0.04), 0 1px 3px rgba(15,23,42,0.06)',
        } as ViewStyle,
        padded && { padding: space[5] },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Divider() {
  const { c } = useTheme();
  return <View style={{ height: 1, backgroundColor: c.border, marginVertical: space[2] }} />;
}

export function Row({ children, style, gap = 3 }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: SpaceKey }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: sp(gap) }, style]}>{children}</View>;
}

export function Stack({ children, style, gap = 3 }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: SpaceKey }) {
  return <View style={[{ gap: sp(gap) }, style]}>{children}</View>;
}

/* ---------------------------------------------------------------- Banner */
type Tone = 'info' | 'success' | 'warning' | 'danger' | 'offline';
export function Banner({ tone = 'info', title, body, action }: { tone?: Tone; title?: string; body?: string; action?: ReactNode }) {
  const { c } = useTheme();
  const map: Record<Tone, [ColorRole, ColorRole]> = {
    info: ['info-soft', 'info'], success: ['success-soft', 'success'], warning: ['warning-soft', 'warning'],
    danger: ['danger-soft', 'danger'], offline: ['surface-inverse', 'text-inverse'],
  };
  const [bg, fg] = map[tone];
  return (
    <View role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'} style={{ backgroundColor: c[bg], borderRadius: radius.md, paddingVertical: space[3], paddingHorizontal: space[4], gap: space[1], borderStartWidth: 3, borderStartColor: c[fg] }}>
      {title ? <Text variant="label" weight="semibold" tone={fg}>{title}</Text> : null}
      {body ? <Text variant="label" weight="regular" tone={fg}>{body}</Text> : null}
      {action}
    </View>
  );
}

/* ------------------------------------------------------- Choice chips */
export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  sublabel?: string;
}

export function ChoiceGrid<T extends string>({ options, value, onChange, columns = 3, label }: { options: ChoiceOption<T>[]; value: T | null; onChange: (v: T) => void; columns?: number; label: string }) {
  const { c } = useTheme();
  return (
    <View role="radiogroup" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            role="radio"
            aria-checked={selected}
            aria-label={o.sublabel ? `${o.label}, ${o.sublabel}` : o.label}
            onPress={() => onChange(o.value)}
            style={(state) => {
              const { focused } = state as { focused?: boolean };
              return [
                {
                  flexBasis: `${100 / columns - 3}%`, flexGrow: 1, minHeight: 52, borderRadius: radius.md, borderWidth: selected ? 2 : 1,
                  borderColor: selected ? c.accent : c['border-input'], backgroundColor: selected ? c['accent-soft'] : c.surface,
                  alignItems: 'center', justifyContent: 'center', paddingVertical: space[2], paddingHorizontal: space[2],
                } as ViewStyle,
                focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2 } as ViewStyle) : null,
              ];
            }}
          >
            <Text variant="label" weight={selected ? 'semibold' : 'medium'} tone={selected ? 'on-accent-soft' : 'text'} align="center">{o.label}</Text>
            {o.sublabel ? <Text variant="caption" tone={selected ? 'on-accent-soft' : 'text-muted'} align="center">{o.sublabel}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/* --------------------------------------------------- Segmented control */
export function Segmented<T extends string>({ options, value, onChange, label, columns }: { options: ChoiceOption<T>[]; value: T; onChange: (v: T) => void; label: string; columns?: 2 }) {
  const { c, mode } = useTheme();
  const tab = (o: ChoiceOption<T>, grid: boolean) => {
    const selected = o.value === value;
    return (
      <Pressable
        key={o.value}
        role="tab"
        aria-selected={selected}
        onPress={() => onChange(o.value)}
        style={(state) => {
          const { focused, hovered } = state as { focused?: boolean; hovered?: boolean };
          return [
            grid
              ? ({
                  flexBasis: '47%', flexGrow: 1, minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[3],
                  backgroundColor: selected ? c['accent-soft'] : c.surface, borderWidth: selected ? 2 : 1, borderColor: selected ? c.accent : c.border,
                } as ViewStyle)
              : ({
                  flexGrow: 1, flexShrink: 0, minHeight: 40, borderRadius: radius.sm + 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[4],
                  backgroundColor: selected ? (mode === 'dark' ? c.surface : c.surface) : hovered ? c.border : 'transparent',
                  boxShadow: selected && mode !== 'dark' ? '0 1px 2px rgba(15,23,42,0.08), 0 1px 1px rgba(15,23,42,0.04)' : 'none',
                } as ViewStyle),
            focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 1 } as ViewStyle) : null,
          ];
        }}
      >
        <Text variant="label" weight="semibold" tone={grid ? (selected ? 'on-accent-soft' : 'text') : selected ? 'text' : 'text-muted'} align="center" numberOfLines={1}>{o.label}</Text>
      </Pressable>
    );
  };
  if (columns === 2) {
    return <View role="tablist" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>{options.map((o) => tab(o, true))}</View>;
  }
  // one row, never wraps; scrolls sideways only if the labels can't fit
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}
      style={{ flexGrow: 0, backgroundColor: c['surface-2'], borderRadius: radius.md }}>
      <View role="tablist" aria-label={label} style={{ flexDirection: 'row', flexGrow: 1, padding: 3, gap: 2 }}>{options.map((o) => tab(o, false))}</View>
    </ScrollView>
  );
}

/* --------------------------------------------------------------- Stepper */
export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const { c } = useTheme();
  const btn = (txt: string, next: number, disabled: boolean, a11y: string) => (
    <Pressable
      role="button"
      aria-label={a11y}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onPress={() => onChange(next)}
      style={{ width: sz['touch-min'], height: sz['touch-min'], borderRadius: radius.md, borderWidth: 1, borderColor: c['border-input'], alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1, backgroundColor: c.surface }}
    >
      <Text variant="h3">{txt}</Text>
    </Pressable>
  );
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant="body">{label}</Text>
      <Row gap={3}>
        {btn('−', value - 1, value <= min, `${label}: −1`)}
        <View role="spinbutton" aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} aria-label={label} style={{ minWidth: 32, alignItems: 'center' }}>
          <Text variant="h3">{value}</Text>
        </View>
        {btn('+', value + 1, value >= max, `${label}: +1`)}
      </Row>
    </Row>
  );
}

/* ------------------------------------------------------------- TextField */
export interface FieldProps {
  label: string;
  value: string;
  onChangeText: (s: string) => void;
  error?: string | null;
  hint?: string;
  inputMode?: 'text' | 'decimal' | 'email' | 'tel';
  autoComplete?: 'email' | 'tel' | 'name' | 'off';
  ltr?: boolean;
  big?: boolean;
  testID?: string;
  multiline?: boolean;
}

export function TextField({ label, value, onChangeText, error, hint, inputMode = 'text', autoComplete = 'off', ltr, big, testID, multiline }: FieldProps) {
  const { c } = useTheme();
  const type = useType();
  const [focused, setFocused] = useState(false);
  const id = `f${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <Stack gap={1}>
      <Text variant="label" weight="medium" nativeID={`${id}-l`}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        inputMode={inputMode}
        autoComplete={autoComplete}
        multiline={multiline}
        aria-labelledby={`${id}-l`}
        aria-invalid={!!error || undefined}
        aria-describedby={error || hint ? `${id}-d` : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          type(big ? 'xl' : 'md', big ? 'semibold' : 'regular'),
          {
            minHeight: big ? sz.control.lg : sz.control.md, borderRadius: radius.md, borderWidth: 1,
            borderColor: error ? c.danger : focused ? c.accent : c['border-input'], backgroundColor: c.surface, color: c.text,
            paddingHorizontal: space[3], paddingVertical: multiline ? space[2] : 0,
            boxShadow: focused ? `0 0 0 3px ${error ? c['danger-soft'] : c['accent-soft']}` : '0 1px 2px rgba(15,23,42,0.04)',
            writingDirection: ltr ? 'ltr' : undefined, textAlign: ltr ? 'left' : undefined,
          },
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null,
        ]}
      />
      {error ? <Text variant="caption" tone="danger" nativeID={`${id}-d`}>{error}</Text> : hint ? <Text variant="caption" tone="text-muted" nativeID={`${id}-d`}>{hint}</Text> : null}
    </Stack>
  );
}

/* --------------------------------------------------------------- Skeleton */
export function Skeleton({ height = 16, width = '100%', style }: { height?: number; width?: ViewStyle['width']; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View aria-hidden style={[{ height, width, borderRadius: radius.sm, backgroundColor: c.skeleton }, style]} />;
}

/* ----------------------------------------------------- Empty / Error state */
export function StateView({ tone = 'neutral', icon, title, body, action, code }: { tone?: 'neutral' | 'danger' | 'success'; icon?: ReactNode; title: string; body?: string; action?: ReactNode; code?: string }) {
  const { c } = useTheme();
  const { t } = useI18n();
  const bg = tone === 'danger' ? c['danger-soft'] : tone === 'success' ? c['success-soft'] : c['accent-soft'];
  return (
    <Stack gap={3} style={{ alignItems: 'center', paddingVertical: space[8], paddingHorizontal: space[4] }}>
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
      <Text variant="h2" align="center">{title}</Text>
      {body ? <Text variant="body" tone="text-muted" align="center">{body}</Text> : null}
      {code ? <Text variant="caption" tone="text-muted" align="center">{t('common.errorCode', { code })}</Text> : null}
      {action}
    </Stack>
  );
}

/* ------------------------------------------------------------ StatusPill */
export function Pill({ label, tone = 'info' }: { label: string; tone?: 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'highlight' }) {
  const { c } = useTheme();
  const map: Record<string, [string, string]> = {
    info: [c['info-soft'], c.info], success: [c['success-soft'], c.success], warning: [c['warning-soft'], c.warning],
    danger: [c['danger-soft'], c.danger], neutral: [c['surface-2'], c['text-muted']], highlight: [c.highlight, c['on-highlight']],
  };
  const [bg, fg] = map[tone] ?? map.info!;
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: space[2] + 2, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <Text variant="caption" weight="semibold" style={{ color: fg }}>{label}</Text>
    </View>
  );
}
