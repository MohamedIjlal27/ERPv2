import { createElement, useState, type ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { isHex } from '@/core/studio';
import { Button, Row as HRow, Stack, Text, TextField } from '@/ui';

/** A colour control: brand swatches first, then common colours, a hex box and (on the web) the system colour picker. */
export function ColorField({ label, value, onChange, palette, free, none }: { label: string; value: string | undefined; onChange: (v: string) => void; palette: string[]; free: boolean; none?: boolean }) {
  const common = ['#ffffff', '#000000', '#f3f4f6', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899']; const sw = [...new Set([...palette.map((c) => c.toLowerCase()), ...(free ? common : ['#ffffff', '#000000'])])]; const [draft, setDraft] = useState<string | null>(null);
  return (
    <Stack gap={1}><Text variant="caption" tone="text-muted">{label}</Text>
      <HRow gap={1} wrap>{none ? <Swatch label={`${label} none`} color="#ffffff" on={value === 'none'} onPress={() => onChange('none')} slash /> : null}{sw.map((c) => <Swatch key={c} label={`${label} ${c}`} color={c} on={value?.toLowerCase() === c} onPress={() => { setDraft(null); onChange(c); }} />)}
        {free && Platform.OS === 'web' ? createElement('input', { type: 'color', value: isHex(value) ? value : '#000000', 'aria-label': `${label} custom colour`, onChange: (e: { target: { value: string } }) => onChange(e.target.value), style: { width: 28, height: 28, padding: 0, border: '1px solid #d4d4d8', borderRadius: 14, background: 'none', cursor: 'pointer' } }) : null}</HRow>
      {free ? <TextField label={`${label} hex`} value={draft ?? (value === 'none' ? '' : value ?? '')} onChangeText={(v) => { setDraft(v); if (isHex(v)) onChange(v); }} ltr placeholder="#2f6fb3" /> : null}
    </Stack>
  );
}
function Swatch({ label, color, on, onPress, slash }: { label: string; color: string; on: boolean; onPress: () => void; slash?: boolean }) {
  return <Button variant="ghost" size="sm" label="" accessibilityLabel={label} onPress={onPress} icon={<View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: color, borderWidth: on ? 3 : 1, borderColor: on ? '#2f6fb3' : '#9ca3af', overflow: 'hidden' }}>{slash ? <View style={{ position: 'absolute', left: -4, top: 9, width: 30, height: 2, backgroundColor: '#ef4444', transform: [{ rotate: '-45deg' }] }} /> : null}</View>} />;
}

export function Section({ title, children, open: o = true }: { title: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(o);
  return <Stack gap={2}><Button variant="ghost" size="sm" label={`${open ? '▾' : '▸'} ${title}`} accessibilityLabel={title} onPress={() => setOpen(!open)} />{open ? <Stack gap={2}>{children}</Stack> : null}</Stack>;
}
export function Num({ label, value, onChange, min = -9999, max = 9999, w = 86 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; w?: number }) {
  const [draft, setDraft] = useState<string | null>(null); const r = Math.round(value * 100) / 100; const shown = draft !== null && Number(draft) === r ? draft : String(r);
  return <View style={{ width: w }}><TextField label={label} value={shown} onChangeText={(t) => { setDraft(t); const n = Number(t); if (t.trim() !== '' && Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))); }} ltr inputMode="decimal" /></View>;
}
export const Chip = ({ label, on, onPress, a11y }: { label: string; on?: boolean; onPress: () => void; a11y?: string }) => (
  <Pressable role="button" aria-label={a11y ?? label} aria-pressed={on} onPress={onPress} style={(s) => ({ paddingHorizontal: 12, height: 30, borderRadius: 15, justifyContent: 'center', backgroundColor: on ? '#5b3de0' : (s as { hovered?: boolean }).hovered ? '#e4e6ee' : '#f0f1f6' })}>
    <Text aria-hidden variant="caption" weight="600" style={{ color: on ? '#ffffff' : '#374151' }}>{label}</Text>
  </Pressable>
);
