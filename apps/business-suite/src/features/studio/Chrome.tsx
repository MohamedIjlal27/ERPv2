import type { ReactNode } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';
import { useTheme } from '@/ui';

/** Editor chrome: the dark top bar, the icon rail, floating pills and small icon buttons. Colours are fixed (not themed) so the workspace looks the same in light and dark mode, like a design tool. */
export const BAR = '#14161f'; export const RAIL = '#1d2030'; export const ACCENT = '#5b3de0'; export const WORK = '#e8eaf0';

export function Ib({ icon, label, onPress, disabled, on, testID, dark, text, tone }: { icon: ReactNode; label: string; onPress?: () => void; disabled?: boolean; on?: boolean; testID?: string; dark?: boolean; text?: string; tone?: 'accent' }) {
  return (
    <Pressable role="button" aria-label={label} aria-disabled={disabled || undefined} aria-pressed={on} disabled={disabled} onPress={onPress} testID={testID}
      style={(s) => { const h = (s as { hovered?: boolean }).hovered; return { minWidth: 34, height: 34, paddingHorizontal: text ? 10 : 0, borderRadius: 8, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1, backgroundColor: tone === 'accent' ? ACCENT : on ? (dark ? 'rgba(255,255,255,0.18)' : '#e9e5ff') : h ? (dark ? 'rgba(255,255,255,0.1)' : '#f0f1f5') : 'transparent' }; }}>
      {icon}{text ? <RNText aria-hidden style={{ color: tone === 'accent' ? '#fff' : dark ? '#e5e7ee' : '#374151', fontSize: 13, fontWeight: '600' }}>{text}</RNText> : null}
    </Pressable>
  );
}
export function RailTab({ icon, label, on, onPress, badge }: { icon: ReactNode; label: string; on: boolean; onPress: () => void; badge?: string }) {
  return (
    <Pressable role="button" aria-label={label} aria-pressed={on} onPress={onPress}
      style={(s) => ({ width: 64, paddingVertical: 8, borderRadius: 10, alignItems: 'center', gap: 4, backgroundColor: on ? 'rgba(124,92,255,0.3)' : (s as { hovered?: boolean }).hovered ? 'rgba(255,255,255,0.07)' : 'transparent' })}>
      <View>{icon}{badge ? <View style={{ position: 'absolute', top: -6, right: -12, backgroundColor: '#ef4444', borderRadius: 8, paddingHorizontal: 4, minWidth: 16, alignItems: 'center' }}><RNText aria-hidden style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>{badge}</RNText></View> : null}</View>
      <RNText aria-hidden style={{ color: on ? '#fff' : '#a9aec3', fontSize: 11, fontWeight: '600' }}>{label}</RNText>
    </Pressable>
  );
}
export const Pill = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: '#ffffff', borderRadius: 12, padding: 4, borderWidth: 1, borderColor: '#e2e4ec', shadowColor: '#1e2140', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}>{children}</View>;
export const Sep = () => <View style={{ width: 1, height: 20, backgroundColor: '#e2e4ec', marginHorizontal: 4 }} />;
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  const { c } = useTheme(); void c;
  return <View style={{ flex: 1, backgroundColor: '#ffffff', borderRightWidth: 1, borderColor: '#e2e4ec' }}><View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 }}><RNText aria-hidden style={{ fontSize: 15, fontWeight: '700', color: '#14161f' }}>{title}</RNText></View>{children}</View>;
}
