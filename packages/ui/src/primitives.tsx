import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Text as RNText,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import type { Minor } from '@app/core';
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
  display: ['3xl', 'semibold'], h1: ['2xl', 'semibold'], h2: ['xl', 'semibold'], h3: ['lg', 'semibold'],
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
  const [s, w] = variants[variant];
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
      style={[type(s, weight ?? w), { color: c[tone], textAlign: align, fontVariant: ['tabular-nums'] }, style]}
    >
      {children}
    </RNText>
  );
}

/* ------------------------------------------------------------ AmountText */
export function AmountText({ minor, variant = 'body', tone, weight, style }: { minor: Minor; variant?: Variant; tone?: ColorRole; weight?: Weight; style?: StyleProp<TextStyle> }) {
  const { money, spoken } = useI18n();
  return (
    <Text variant={variant} tone={tone} weight={weight} style={style} accessibilityLabel={spoken(minor)}>
      {money(minor)}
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
    secondary: { bg: c.surface, fg: c.text, border: c['border-input'], hover: c['surface-2'] },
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
            minHeight: sz.control[size], paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1,
            backgroundColor: hovered && !inactive ? p.hover : p.bg, borderColor: p.border,
            flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2],
            opacity: disabled ? 0.45 : 1, alignSelf: full ? 'stretch' : 'auto',
            transform: [{ scale: pressed && !inactive ? 0.98 : 1 }],
          } as ViewStyle,
          focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2 } as ViewStyle) : null,
          style,
        ];
      }}
    >
      {loading ? <ActivityIndicator size="small" color={p.fg} /> : icon}
      <RNText style={[type(size === 'lg' ? 'md' : 'sm', 'semibold'), { color: p.fg }]}>{label}</RNText>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ Card */
export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const { c, mode } = useTheme();
  return (
    <View
      style={[
        { backgroundColor: mode === 'dark' ? c['surface-2'] : c.surface, borderRadius: radius.lg, borderWidth: mode === 'dark' ? 0 : 1, borderColor: c.border },
        padded && { padding: space[4] },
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
    <View role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'} style={{ backgroundColor: c[bg], borderRadius: radius.md, padding: space[3], gap: space[1] }}>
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
export function Segmented<T extends string>({ options, value, onChange, label }: { options: ChoiceOption<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  const { c } = useTheme();
  return (
    <View role="tablist" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: c['surface-2'], borderRadius: radius.md, padding: space[1], gap: space[1] }}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            role="tab"
            aria-selected={selected}
            onPress={() => onChange(o.value)}
            style={(state) => {
              const { focused } = state as { focused?: boolean };
              return [
                { flexGrow: 1, flexBasis: '45%', minHeight: sz['touch-min'], borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[2], backgroundColor: selected ? c.surface : 'transparent', borderWidth: selected ? 1 : 0, borderColor: c.border } as ViewStyle,
                focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2 } as ViewStyle) : null,
              ];
            }}
          >
            <Text variant="label" weight={selected ? 'semibold' : 'medium'} tone={selected ? 'text' : 'text-muted'} align="center">{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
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
      <Text variant="label" nativeID={`${id}-l`}>{label}</Text>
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
            minHeight: big ? sz.control.lg : sz.control.md, borderRadius: radius.md, borderWidth: focused || error ? 2 : 1,
            borderColor: error ? c.danger : focused ? c.accent : c['border-input'], backgroundColor: c.surface, color: c.text,
            paddingHorizontal: space[3], paddingVertical: multiline ? space[2] : 0,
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
    <View style={{ backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text variant="caption" weight="semibold" style={{ color: fg }}>{label}</Text>
    </View>
  );
}
