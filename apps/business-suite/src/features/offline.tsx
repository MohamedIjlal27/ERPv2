import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Outbox } from '@/core/outbox';
import { api } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Row as HRow } from '@/ui';

/** One queue for the whole app: notes and activities written with no connection wait here and are sent when the connection returns. */
export const outbox = new Outbox(undefined, () => api);

/** A bar that shows how many items are waiting, sends them when the phone is back online, and lets the person send now. */
export function OutboxBar() {
  const { L } = useI18n(); const [n, setN] = useState(outbox.list().length); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { const r = await outbox.flush(); setMsg(r.sent ? `${r.sent} ${L({ en: 'item(s) sent.', ar: 'عنصر تم إرساله.' })}${r.dropped.length ? ` ${r.dropped.length} ${L({ en: 'could not be saved and were dropped.', ar: 'تعذر حفظها فأُسقطت.' })}` : ''}` : null); } finally { setBusy(false); } };
  useEffect(() => outbox.subscribe(() => setN(outbox.list().length)), []);
  useEffect(() => { if (Platform.OS !== 'web') return; const on = () => void send(); window.addEventListener('online', on); void send(); return () => window.removeEventListener('online', on); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!n && !msg) return null;
  return <Banner tone={n ? 'warning' : 'success'} title={n ? `${n} ${L({ en: 'item(s) waiting to be sent', ar: 'عنصر بانتظار الإرسال' })}` : msg ?? ''} body={n ? L({ en: 'Saved on this device. They are sent automatically when you are back online.', ar: 'محفوظة على هذا الجهاز. تُرسل تلقائيًا عند عودة الاتصال.' }) : ''} action={n ? <HRow><Button size="sm" variant="secondary" label={L({ en: 'Send now', ar: 'أرسل الآن' })} onPress={() => void send()} loading={busy} /></HRow> : undefined} />;
}
