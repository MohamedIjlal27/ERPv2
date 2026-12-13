import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Text as RNText, TextInput, View, useWindowDimensions, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react-native';
import { useI18n } from '@/i18n';
import { font, layout, radius, shadow, space, type ColorRole } from './tokens';
import { useTheme } from './theme';

// ------------------------------------------------------------------ text
export type Variant = 'display' | 'h1' | 'h2' | 'h3' | 'body' | 'label' | 'caption';
const V: Record<Variant, { size: number; line: number; weight: '400' | '500' | '600' }> = {
  display: { size: 32, line: 40, weight: '600' }, h1: { size: 24, line: 32, weight: '600' }, h2: { size: 20, line: 28, weight: '600' }, h3: { size: 16, line: 24, weight: '600' },
  body: { size: 14, line: 20, weight: '400' }, label: { size: 14, line: 20, weight: '500' }, caption: { size: 12, line: 16, weight: '400' },
};
export function Text({ children, variant = 'body', tone = 'text', weight, level, style, numberOfLines, align, selectable, nativeID, testID }: {
  children?: ReactNode; variant?: Variant; tone?: ColorRole; weight?: '400' | '500' | '600'; level?: 1 | 2 | 3 | 4; style?: StyleProp<TextStyle>; numberOfLines?: number; align?: 'auto' | 'left' | 'center' | 'right'; selectable?: boolean; nativeID?: string; testID?: string;
}) {
  const { c } = useTheme(); const { isRTL } = useI18n(); const v = V[variant];
  const heading = level ?? (variant === 'h1' ? 1 : variant === 'h2' ? 2 : variant === 'display' ? 1 : undefined);
  return (
    <RNText selectable={selectable} numberOfLines={numberOfLines} nativeID={nativeID} testID={testID} role={heading ? 'heading' : undefined} aria-level={heading}
      style={[{ color: c[tone], fontSize: v.size, lineHeight: v.line, fontWeight: weight ?? v.weight, fontFamily: isRTL ? font.family.arabic : font.family.latin, textAlign: align ?? 'auto' }, style]}>
      {children}
    </RNText>
  );
}
/** Amounts keep left-to-right order inside Arabic text. */
export const Amount = ({ fils, variant = 'body', tone, weight }: { fils: number | null | undefined; variant?: Variant; tone?: ColorRole; weight?: '400' | '500' | '600' }) => {
  const { money, L } = useI18n();
  return fils === null || fils === undefined ? <Text variant={variant} tone="text-muted"><Text variant={variant} tone="text-muted" style={{ fontStyle: 'italic' }}>{L({ en: 'No access', ar: 'لا صلاحية' })}</Text></Text> : <Text variant={variant} tone={tone} weight={weight}>{money(fils)}</Text>;
};

// ------------------------------------------------------------------ layout
export type Gap = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12 | 16;
const sp = (g: Gap): number => space[String(g) as keyof typeof space];
export function Row({ children, gap = 3, style, wrap, align = 'center', justify }: { children?: ReactNode; gap?: Gap; style?: StyleProp<ViewStyle>; wrap?: boolean; align?: ViewStyle['alignItems']; justify?: ViewStyle['justifyContent'] }) {
  return <View style={[{ flexDirection: 'row', alignItems: align, justifyContent: justify, gap: sp(gap), flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>;
}
export const Stack = ({ children, gap = 3, style }: { children?: ReactNode; gap?: Gap; style?: StyleProp<ViewStyle> }) => <View style={[{ gap: sp(gap) }, style]}>{children}</View>;
export function Divider() { const { c } = useTheme(); return <View style={{ height: 1, backgroundColor: c.border }} />; }
export function Card({ children, style, padded = true, tone }: { children?: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean; tone?: 'plain' | 'muted' }) {
  const { c } = useTheme();
  return <View style={[{ backgroundColor: tone === 'muted' ? c['surface-2'] : c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: padded ? space[4] : 0 }, style]}>{children}</View>;
}
export function useWide(min = 768) { const { width } = useWindowDimensions(); return width >= min; }

// ------------------------------------------------------------------ buttons
export function Button({ label, onPress, variant = 'primary', size = 'md', disabled, loading, icon, accessibilityLabel, full, testID, style }: {
  label: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' | 'lg'; disabled?: boolean; loading?: boolean; icon?: ReactNode; accessibilityLabel?: string; full?: boolean; testID?: string; style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  // a second press of the same button within 600 ms is a double tap, not a second action
  const last = useRef({ at: 0, label: '' });
  const wasLoading = useRef(!!loading);
  useEffect(() => { if (wasLoading.current && !loading) last.current = { at: 0, label: '' }; wasLoading.current = !!loading; }, [loading]);
  const p = { primary: { bg: c.accent, fg: c['on-accent'], bd: c.accent }, secondary: { bg: c.surface, fg: c.text, bd: c['border-input'] }, ghost: { bg: 'transparent', fg: c.accent, bd: 'transparent' }, danger: { bg: c.danger, fg: c['on-danger'], bd: c.danger } }[variant];
  const h = { sm: 32, md: 40, lg: 48 }[size]; const off = disabled || loading;
  return (
    <Pressable testID={testID} role="button" aria-label={accessibilityLabel ?? label} aria-disabled={off || undefined} aria-busy={loading || undefined} disabled={off}
      onPress={() => { const t = Date.now(); if (t - last.current.at < 600 && last.current.label === label) return; last.current = { at: t, label }; onPress?.(); }}
      style={(s) => { const st = s as { hovered?: boolean; pressed?: boolean; focused?: boolean }; return [{ minHeight: Platform.OS === 'web' ? h : Math.max(h, 44), paddingHorizontal: size === 'sm' ? space[3] : space[4], borderRadius: radius.md, borderWidth: 1, backgroundColor: st.hovered && !off && variant === 'primary' ? c['accent-hover'] : st.hovered && !off && variant !== 'primary' ? c['surface-2'] : p.bg, borderColor: p.bd, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2], opacity: disabled ? 0.5 : 1, alignSelf: full ? 'stretch' : 'flex-start', boxShadow: variant === 'primary' ? shadow.sm : 'none' } as ViewStyle, st.focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2 } as ViewStyle) : null, style]; }}>
      {loading ? <ActivityIndicator size="small" color={p.fg} /> : icon}
      <RNText numberOfLines={1} style={{ color: p.fg, fontSize: size === 'lg' ? 16 : 14, fontWeight: '600', fontFamily: font.family.latin }}>{label}</RNText>
    </Pressable>
  );
}
export function IconButton({ icon, label, onPress, size = 40 }: { icon: ReactNode; label: string; onPress?: () => void; size?: number }) {
  const { c } = useTheme();
  return (
    <Pressable role="button" aria-label={label} onPress={onPress}
      style={(s) => { const st = s as { hovered?: boolean; focused?: boolean }; return [{ width: Math.max(size, 44), height: Math.max(size, 44), alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: st.hovered ? c['surface-2'] : 'transparent' } as ViewStyle, st.focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2 } as ViewStyle) : null]; }}>
      {icon}
    </Pressable>
  );
}

// ------------------------------------------------------------------ form controls
export function TextField({ label, value, onChangeText, error, hint, multiline, inputMode = 'text', ltr, placeholder, testID, required, readOnly, secure, maxLength }: {
  label: string; value: string; onChangeText?: (v: string) => void; error?: string | null; hint?: string; multiline?: boolean; inputMode?: 'text' | 'email' | 'tel' | 'decimal' | 'numeric' | 'url'; ltr?: boolean; placeholder?: string; testID?: string; required?: boolean; readOnly?: boolean; secure?: boolean; maxLength?: number;
}) {
  const { c } = useTheme(); const { isRTL } = useI18n(); const [focus, setFocus] = useState(false);
  const hid = useMemo(() => `h-${Math.random().toString(36).slice(2, 8)}`, []);
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="label">{label}{required ? ' *' : ''}</Text>
      <TextInput testID={testID} value={value} onChangeText={onChangeText} editable={!readOnly} multiline={multiline} inputMode={inputMode} secureTextEntry={secure} maxLength={maxLength} placeholder={placeholder} placeholderTextColor={c['text-muted']}
        aria-label={label} aria-invalid={!!error || undefined} aria-required={required || undefined} aria-describedby={error || hint ? hid : undefined} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={{ minHeight: multiline ? 88 : 40, paddingHorizontal: space[3], paddingVertical: multiline ? space[2] : 0, borderRadius: radius.md, borderWidth: focus ? 2 : 1, borderColor: error ? c.danger : focus ? c.focus : c['border-input'], backgroundColor: readOnly ? c['surface-2'] : c.surface, color: c.text, fontSize: 14, fontFamily: ltr ? font.family.latin : isRTL ? font.family.arabic : font.family.latin, textAlign: ltr ? 'left' : 'auto', writingDirection: ltr ? 'ltr' : undefined, textAlignVertical: multiline ? 'top' : 'center' } as TextStyle} />
      {error ? <Text variant="caption" tone="danger" nativeID={hid}>{error}</Text> : hint ? <Text variant="caption" tone="text-muted" nativeID={hid}>{hint}</Text> : null}
    </View>
  );
}
export interface Option { value: string; label: string }
/** A native <select> on the web (best keyboard and screen reader behaviour); a simple cycling picker elsewhere. */
export function Select({ label, value, onChange, options, error, placeholder, testID, hideLabel, disabled, hint }: { hint?: string; label: string; value: string; onChange: (v: string) => void; options: Option[]; error?: string | null; placeholder?: string; testID?: string; hideLabel?: boolean; disabled?: boolean }) {
  const { c } = useTheme();
  const style = { minHeight: 40, padding: '0 12px', borderRadius: radius.md, border: `1px solid ${error ? c.danger : c['border-input']}`, background: c.surface, color: c.text, fontSize: 14, fontFamily: font.family.latin, width: '100%' };
  return (
    <View style={{ gap: space[1] }}>
      {hideLabel ? null : <Text variant="label">{label}</Text>}
      {Platform.OS === 'web'
        ? createElement('select', { 'aria-label': label, 'data-testid': testID, value, disabled, onChange: (e: { target: { value: string } }) => onChange(e.target.value), style },
          placeholder !== undefined ? createElement('option', { value: '' }, placeholder) : null, ...options.map((o) => createElement('option', { key: o.value, value: o.value }, o.label)))
        : <Pressable role="button" aria-label={label} onPress={() => { const i = options.findIndex((o) => o.value === value); onChange(options[(i + 1) % options.length]?.value ?? value); }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: c['border-input'], backgroundColor: c.surface }}><Text>{options.find((o) => o.value === value)?.label ?? placeholder ?? ''}</Text></Pressable>}
      {hint && !error ? <Text variant="caption" tone="text-muted">{hint}</Text> : null}
      {error ? <Text variant="caption" tone="danger">{error}</Text> : null}
    </View>
  );
}
export function Checkbox({ label, checked, onChange, disabled, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  const { c } = useTheme();
  return (
    <Pressable role="checkbox" aria-checked={checked} aria-label={label} aria-disabled={disabled || undefined} disabled={disabled} onPress={() => onChange(!checked)} style={(s) => [{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: space[3], opacity: disabled ? 0.5 : 1 } as ViewStyle, (s as { focused?: boolean }).focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2 } as ViewStyle) : null]}>
      <View style={{ width: 22, height: 22, borderRadius: radius.sm, borderWidth: 2, borderColor: checked ? c.accent : c['border-input'], backgroundColor: checked ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{checked ? <Check size={14} color={c['on-accent']} /> : null}</View>
      <View style={{ flex: 1 }}><Text>{label}</Text>{hint ? <Text variant="caption" tone="text-muted">{hint}</Text> : null}</View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ feedback
export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent' }) {
  const { c } = useTheme();
  const m = { neutral: [c['surface-2'], c.text], info: [c['info-soft'], c.info], success: [c['success-soft'], c.success], warning: [c['warning-soft'], c.warning], danger: [c['danger-soft'], c.danger], accent: [c['accent-soft'], c['on-accent-soft']] }[tone];
  return <View style={{ alignSelf: 'flex-start', backgroundColor: m[0], borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 }}><RNText style={{ color: m[1], fontSize: 12, fontWeight: '600', lineHeight: 16, fontFamily: font.family.latin }}>{label}</RNText></View>;
}
export function Banner({ tone = 'info', title, body, action }: { tone?: 'info' | 'success' | 'warning' | 'danger'; title?: string; body?: string; action?: ReactNode }) {
  const { c } = useTheme();
  const m = { info: [c['info-soft'], c.info], success: [c['success-soft'], c.success], warning: [c['warning-soft'], c.warning], danger: [c['danger-soft'], c.danger] }[tone];
  return (
    <View role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'} style={{ backgroundColor: m[0], borderRadius: radius.md, borderLeftWidth: 4, borderLeftColor: m[1], padding: space[3], gap: space[1] }}>
      {title ? <Text variant="label" weight="600" style={{ color: m[1] }}>{title}</Text> : null}
      {body ? <Text variant="body" tone="text">{body}</Text> : null}
      {action}
    </View>
  );
}
export function Skeleton({ height = 16, width = '100%' }: { height?: number; width?: number | `${number}%` }) { const { c } = useTheme(); return <View aria-hidden style={{ height, width, borderRadius: radius.md, backgroundColor: c['surface-2'] }} />; }
export function EmptyState({ title, body, action, icon }: { title: string; body?: string; action?: ReactNode; icon?: ReactNode }) {
  return <View style={{ alignItems: 'center', padding: space[8], gap: space[2] }}>{icon}<Text variant="h3" align="center">{title}</Text>{body ? <Text tone="text-muted" align="center">{body}</Text> : null}{action}</View>;
}
export function DeniedState() { const { L } = useI18n(); return <EmptyState title={L({ en: 'You do not have access to this', ar: 'ليس لديك صلاحية الوصول إلى هذا' })} body={L({ en: 'Ask an administrator to add the permission you need.', ar: 'اطلب من المسؤول إضافة الصلاحية المطلوبة.' })} />; }

// toasts
interface ToastItem { id: number; tone: 'success' | 'danger' | 'info'; text: string; actionLabel?: string; onAction?: () => void }
const ToastCtx = createContext<{ show: (t: Omit<ToastItem, 'id'>) => void } | null>(null);
export const useToast = () => { const t = useContext(ToastCtx); if (!t) throw new Error('useToast must be used inside <ToastProvider>'); return t; };
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]); const { c } = useTheme();
  const show = useCallback((t: Omit<ToastItem, 'id'>) => { const id = Date.now() + Math.random(); setItems((x) => [...x.slice(-2), { ...t, id }]); setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 6000); }, []);
  return (
    <ToastCtx.Provider value={{ show }}>
      {children}
      <View pointerEvents="box-none" style={{ position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as 'absolute', bottom: space[4], insetInlineEnd: space[4], insetInlineStart: space[4], alignItems: 'flex-end', gap: space[2], zIndex: 100 }}>
        {items.map((t) => (
          <View key={t.id} role="status" style={{ maxWidth: 420, backgroundColor: t.tone === 'danger' ? c.danger : c['surface-2'], borderRadius: radius.md, padding: space[3], flexDirection: 'row', gap: space[3], alignItems: 'center', boxShadow: shadow.md, borderWidth: 1, borderColor: c.border }}>
            <Text style={{ flexShrink: 1 }} tone={t.tone === 'danger' ? 'on-danger' : 'text'}>{t.text}</Text>
            {t.actionLabel ? <Button size="sm" variant="secondary" label={t.actionLabel} onPress={t.onAction} /> : null}
          </View>
        ))}
      </View>
    </ToastCtx.Provider>
  );
}

// ------------------------------------------------------------------ dialog
export function Dialog({ title, onClose, children, footer, size = 'md' }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' }) {
  const { c } = useTheme(); const { L } = useI18n(); const wide = useWide(); const box = useRef<unknown>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const prev = document.activeElement as HTMLElement | null;
    const el = box.current as HTMLElement | null; el?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !el) return;
      const f = Array.from(el.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [role="button"], [role="checkbox"], [tabindex]:not([tabindex="-1"])')).filter((x) => !x.hasAttribute('disabled') && x.getAttribute('aria-hidden') !== 'true');
      if (!f.length) return;
      const first = f[0]!; const last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const max = { sm: 440, md: 640, lg: 880 }[size];
  const sheet = (
    <View style={{ position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.overlay, alignItems: 'center', justifyContent: wide ? 'center' : 'flex-end', padding: wide ? space[4] : 0, zIndex: 50 }}>
      <View ref={box as never} tabIndex={-1} role="dialog" aria-modal aria-label={title} style={{ width: '100%', maxWidth: wide ? max : undefined, maxHeight: '92%' as never, backgroundColor: c.surface, borderRadius: wide ? radius.lg : 0, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space[5], gap: space[4], boxShadow: shadow.lg } as ViewStyle}>
        <Row justify="space-between"><Text variant="h2" style={{ flex: 1 }}>{title}</Text><Button size="sm" variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /></Row>
        <ScrollView contentContainerStyle={{ gap: space[3], paddingBottom: space[1] }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        {footer ? <Row justify="flex-end" wrap gap={2}>{footer}</Row> : null}
      </View>
    </View>
  );
  return Platform.OS === 'web' && typeof document !== 'undefined' ? createPortal(sheet, document.body) : sheet;
}

// ------------------------------------------------------------------ tabs and path
export function Tabs<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal tabIndex={0} showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
      <View role="tablist" aria-label={label} style={{ flexDirection: 'row', gap: space[1], borderBottomWidth: 1, borderBottomColor: c.border }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable key={o.value} role="tab" aria-selected={on} onPress={() => onChange(o.value)} style={(s) => [{ minHeight: 44, paddingHorizontal: space[3], justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: on ? c.accent : 'transparent', marginBottom: -1 } as ViewStyle, (s as { focused?: boolean }).focused && Platform.OS === 'web' ? ({ outlineColor: c.focus, outlineStyle: 'solid', outlineWidth: 2 } as ViewStyle) : null]}>
              <Text variant="label" tone={on ? 'accent' : 'text-muted'} weight={on ? '600' : '500'}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}
/** Status or stage path. Each step is a button when `onSelect` is given. */
export function Path({ steps, current, onSelect, label }: { steps: { id: string; label: string; tone?: 'success' | 'danger' }[]; current: string; onSelect?: (id: string) => void; label: string }) {
  const { c } = useTheme(); const idx = steps.findIndex((s) => s.id === current);
  return (
    <ScrollView horizontal tabIndex={0} showsHorizontalScrollIndicator={false} aria-label={label}>
      <View role="list" style={{ flexDirection: 'row', gap: space[1] }}>
        {steps.map((s, i) => {
          const on = s.id === current; const done = i < idx;
          const bg = on ? (s.tone === 'danger' ? c.danger : s.tone === 'success' ? c.success : c.accent) : done ? c['accent-soft'] : c['surface-2'];
          const fg = on ? c['on-accent'] : done ? c['on-accent-soft'] : c['text-muted'];
          const inner = <RNText style={{ color: fg, fontSize: 13, fontWeight: on ? '700' : '500', fontFamily: font.family.latin }}>{s.label}</RNText>;
          return (
            <View key={s.id} role="listitem" aria-current={on ? 'step' : undefined}>
              {onSelect ? <Pressable role="button" aria-label={s.label} onPress={() => onSelect(s.id)} style={{ minHeight: 36, paddingHorizontal: space[3], justifyContent: 'center', backgroundColor: bg, borderRadius: radius.md }}>{inner}</Pressable>
                : <View style={{ minHeight: 36, paddingHorizontal: space[3], justifyContent: 'center', backgroundColor: bg, borderRadius: radius.md }}>{inner}</View>}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

// ------------------------------------------------------------------ data table (a real <table> on wide screens, cards on phones)
export interface Column<T> { key: string; label: string; render: (row: T) => ReactNode; sort?: (row: T) => string | number | null; align?: 'start' | 'end'; primary?: boolean; hideOnPhone?: boolean }
export function DataTable<T>({ columns, rows, rowKey, onRowPress, caption, empty, loading, rowLabel }: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; onRowPress?: (r: T) => void; caption: string; empty?: ReactNode; loading?: boolean; rowLabel?: (r: T) => string }) {
  const { c } = useTheme(); const { L } = useI18n(); const wide = useWide();
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    const col = columns.find((x) => x.key === sort?.key);
    if (!col?.sort || !sort) return rows;
    const f = col.sort;
    return [...rows].sort((a, b) => { const x = f(a); const y = f(b); if (x === null && y === null) return 0; if (x === null) return 1; if (y === null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  }, [rows, sort, columns]);
  if (loading) return <View aria-busy style={{ gap: space[2] }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={44} />)}</View>;
  if (!rows.length) return <Card>{empty ?? <EmptyState title={L({ en: 'Nothing here yet', ar: 'لا يوجد شيء هنا بعد' })} />}</Card>;
  if (Platform.OS === 'web' && wide) {
    const th = { padding: '10px 12px', textAlign: 'start', fontSize: 12, fontWeight: 600, color: c['text-muted'], borderBottom: `1px solid ${c.border}`, whiteSpace: 'nowrap', background: c['surface-2'], position: 'sticky', top: 0 } as const;
    const td = { padding: '10px 12px', borderBottom: `1px solid ${c.border}`, fontSize: 14, color: c.text, verticalAlign: 'middle' } as const;
    return (
      <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.surface }}>
        <ScrollView horizontal tabIndex={0} aria-label={caption} contentContainerStyle={{ minWidth: '100%' }}>
          {createElement('table', { style: { width: '100%', borderCollapse: 'collapse', minWidth: 640 } },
            createElement('caption', { style: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' } }, caption),
            createElement('thead', null, createElement('tr', null, ...columns.map((col) => createElement('th', { key: col.key, scope: 'col', 'aria-sort': sort?.key === col.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined, style: { ...th, textAlign: col.align === 'end' ? 'end' : 'start' } },
              col.sort ? createElement('button', { type: 'button', onClick: () => setSort((s) => (s?.key === col.key ? { key: col.key, dir: (s.dir === 1 ? -1 : 1) as 1 | -1 } : { key: col.key, dir: 1 })), style: { all: 'unset', cursor: 'pointer', font: 'inherit', fontWeight: 600, color: c['text-muted'] } as never }, `${col.label}${sort?.key === col.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}`) : col.label)))),
            createElement('tbody', null, ...sorted.map((r) => createElement('tr', { key: rowKey(r), style: { cursor: onRowPress ? 'pointer' : 'default' }, onClick: onRowPress ? () => onRowPress(r) : undefined, 'data-testid': 'row' },
              ...columns.map((col, i) => createElement('td', { key: col.key, style: { ...td, textAlign: col.align === 'end' ? 'end' : 'start' } },
                i === 0 && onRowPress ? createElement('button', { type: 'button', onClick: (e: { stopPropagation: () => void }) => { e.stopPropagation(); onRowPress(r); }, style: { all: 'unset', cursor: 'pointer', color: c.accent, fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3, borderRadius: 4 } as never }, col.render(r) as never) : col.render(r) as never))))) )}
        </ScrollView>
      </View>
    );
  }
  const phoneCols = columns.filter((x) => !x.hideOnPhone);
  return (
    <View style={{ gap: space[2] }} role="list" aria-label={caption}>
      {sorted.map((r) => (
        <Pressable key={rowKey(r)} role="listitem" onPress={onRowPress ? () => onRowPress(r) : undefined} aria-label={rowLabel?.(r)} style={{ backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, padding: space[3], gap: space[1], minHeight: 44 }}>
          {phoneCols.map((col, i) => (<View key={col.key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[3], alignItems: 'center' }}>{i === 0 ? <View style={{ flex: 1 }}>{col.render(r)}</View> : <><Text variant="caption" tone="text-muted">{col.label}</Text><View style={{ flexShrink: 1, alignItems: 'flex-end' }}>{col.render(r)}</View></>}</View>))}
        </Pressable>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ charts (with a data table alternative)
export function BarChart({ data, title, display }: { data: { label: string; value: number }[]; title: string; display?: (v: number) => string }) {
  const { c } = useTheme(); const { L } = useI18n(); const [table, setTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.value)); const fmt = display ?? ((v: number) => String(v));
  return (
    <View style={{ gap: space[2] }}>
      {table ? (
        <View role="table" aria-label={title}>{data.map((d) => <Row key={d.label} justify="space-between"><Text>{d.label}</Text><Text weight="600">{fmt(d.value)}</Text></Row>)}</View>
      ) : (
        <View role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ${fmt(d.value)}`).join(', ')}`} style={{ gap: space[2] }}>
          {data.map((d, i) => (
            <View key={d.label} style={{ gap: 2 }}>
              <Row justify="space-between"><Text variant="caption" tone="text-muted">{d.label}</Text><Text variant="caption" weight="600">{fmt(d.value)}</Text></Row>
              <View style={{ height: 10, backgroundColor: c['surface-2'], borderRadius: radius.pill }}><View style={{ height: 10, width: `${Math.max(2, (d.value / max) * 100)}%`, backgroundColor: c[`chart-${(i % 6) + 1}` as ColorRole], borderRadius: radius.pill }} /></View>
            </View>
          ))}
        </View>
      )}
      {data.length ? <Button size="sm" variant="ghost" label={table ? L({ en: 'Show chart', ar: 'عرض الرسم' }) : L({ en: 'Show as table', ar: 'عرض كجدول' })} onPress={() => setTable((x) => !x)} /> : <Text tone="text-muted">{L({ en: 'No data', ar: 'لا توجد بيانات' })}</Text>}
    </View>
  );
}
export const PAGE_MAX = layout['content-max'];
