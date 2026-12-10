import { useRef, useState } from 'react';
import { Platform } from 'react-native';
import { api, ATTACH_TYPES, type AttachParent } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Card, Row as HRow, Text } from '@/ui';
import { useErrorText, useLoad } from './common';

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1_048_576 ? `${Math.round(n / 1024)} KB` : `${(n / 1_048_576).toFixed(1)} MB`);

/** Files on a record: add (PDF, images, text, CSV, Word, Excel; up to 10 MB), download, remove. Shows nothing when the data layer has no file storage. */
export function Attachments({ parent, id, canAdd = true }: { parent: AttachParent; id: string; canAdd?: boolean }) {
  const { L, dateTime } = useI18n(); const errText = useErrorText(); const input = useRef<HTMLInputElement | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const files = api.files; const list = useLoad(() => (files ? files.list(parent, id) : Promise.resolve([])), [parent, id]);
  if (!files || Platform.OS !== 'web') return null;
  const add = async (f: File | undefined) => {
    if (!f) return; setErr(null); setBusy(true);
    try { await files.add(parent, id, { name: f.name, type: f.type, data: await f.arrayBuffer() }); list.reload(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  const get = async (fid: string) => { setErr(null); try { const { name, blob } = await files.download(fid); const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); } catch (e) { setErr(errText(e)); } };
  const del = async (fid: string) => { setErr(null); try { await files.remove(fid); list.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Card style={{ gap: 8 }}>
      <HRow justify="space-between" wrap gap={2}>
        <Text variant="h3" level={2}>{L({ en: 'Files', ar: 'الملفات' })}</Text>
        {canAdd ? <><Button size="sm" variant="secondary" label={busy ? L({ en: 'Uploading…', ar: 'جارٍ الرفع…' }) : L({ en: 'Add a file', ar: 'إضافة ملف' })} disabled={busy} onPress={() => input.current?.click()} testID="add-file" />
          <input ref={input} type="file" accept={ATTACH_TYPES.join(',')} onChange={(e) => void add(e.target.files?.[0])} aria-label={L({ en: 'Choose a file', ar: 'اختر ملفًا' })} data-testid="file-input" style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} tabIndex={-1} /></> : null}
      </HRow>
      {err ? <Banner tone="danger" body={err} /> : null}
      {(list.data ?? []).length ? (list.data ?? []).map((f) => (
        <HRow key={f.id} justify="space-between" gap={2} wrap>
          <Text style={{ flexShrink: 1 }}>{f.name} <Text tone="text-muted" variant="caption">{size(f.size_bytes)} · {dateTime(f.created_at)}</Text></Text>
          <HRow gap={1}><Button size="sm" variant="ghost" label={L({ en: 'Download', ar: 'تنزيل' })} accessibilityLabel={`${L({ en: 'Download', ar: 'تنزيل' })} ${f.name}`} onPress={() => void get(f.id)} /><Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'إزالة' })} accessibilityLabel={`${L({ en: 'Remove', ar: 'إزالة' })} ${f.name}`} onPress={() => void del(f.id)} /></HRow>
        </HRow>
      )) : <Text tone="text-muted">{L({ en: 'No files yet. PDF, images, text, CSV, Word and Excel, up to 10 MB.', ar: 'لا توجد ملفات. PDF وصور ونص وCSV وWord وExcel حتى 10 ميغابايت.' })}</Text>}
    </Card>
  );
}
