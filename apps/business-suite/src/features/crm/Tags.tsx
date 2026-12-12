import { useState } from 'react';
import { View } from 'react-native';
import { api, type ObjectName, type TagObject } from '@/data';
import { useI18n } from '@/i18n';
import { Button, Row as HRow, Select, Text } from '@/ui';
import { useErrorText, useLoad } from '../common';

/** Coloured tag chips on one record, with a picker to add more. */
export function RecordTags({ object, id, canEdit }: { object: ObjectName; id: string; canEdit: boolean }) {
  const { L } = useI18n(); const errText = useErrorText(); const tags = useLoad(() => api.tags(), []); const mine = useLoad(() => api.recordTags(object as TagObject), [object, id]); const [err, setErr] = useState<string | null>(null);
  const ids = mine.data?.[id] ?? []; const all = tags.data ?? []; const free = all.filter((t) => !ids.includes(t.id));
  const go = async (tag: string, add: boolean) => { setErr(null); try { await api.applyTag(tag, object as TagObject, [id], add); mine.reload(); tags.reload(); } catch (e) { setErr(errText(e)); } };
  if (!['lead', 'account', 'contact', 'opportunity'].includes(object)) return null;
  return (
    <HRow gap={2} wrap align="center">
      <Text variant="caption" tone="text-muted">{L({ en: 'Tags', ar: 'الوسوم' })}</Text>
      {ids.map((tid) => { const t = all.find((x) => x.id === tid); return t ? <View key={tid} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, borderWidth: 1, borderColor: t.color }}><Text style={{ color: t.color }}>{t.name}</Text>{canEdit ? <Button size="sm" variant="ghost" label="×" accessibilityLabel={`${L({ en: 'Remove tag', ar: 'إزالة الوسم' })} ${t.name}`} onPress={() => void go(tid, false)} /> : null}</View> : null; })}
      {canEdit && free.length ? <View style={{ minWidth: 150 }}><Select label={L({ en: 'Add tag', ar: 'إضافة وسم' })} value="" onChange={(v) => v && void go(v, true)} options={free.map((t) => ({ value: t.id, label: t.name }))} placeholder={L({ en: 'Add tag', ar: 'إضافة وسم' })} /></View> : null}
      {err ? <Text tone="danger">{err}</Text> : null}
    </HRow>
  );
}
