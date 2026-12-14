import { createElement, useState } from 'react';
import { Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { api, extras, type ScannedCard } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Card, Row as HRow, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText } from '../common';

const SAMPLE = 'Layla Al Mansoori\nSales Director\nDesert Trading LLC\nlayla@desert-trading.ae\n+971 50 123 4567\nwww.desert-trading.ae';
/** Business-card scan: a photo goes to the reading service (the server's OCR adapter), or you paste the card's text. The fields can be corrected before a lead is made. */
export function ScanScreen() {
  const { L } = useI18n(); const errText = useErrorText(); const router = useRouter();
  const [text, setText] = useState(''); const [card, setCard] = useState<ScannedCard | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const read = async (input: { text?: string; image_base64?: string; mime?: string }) => { setBusy(true); setErr(null); try { setCard(await extras.scanCard(input)); } catch (e) { setCard(null); setErr(errText(e)); } finally { setBusy(false); } };
  const onFile = (f: File | undefined) => { if (!f) return; const r = new FileReader(); r.onload = () => { const s = String(r.result); void read({ image_base64: s.slice(s.indexOf(',') + 1), mime: f.type || 'image/jpeg' }); }; r.readAsDataURL(f); };
  const make = async () => { if (!card) return; setErr(null); try { const id = await api.create('lead', { first_name: card.first_name, last_name: card.last_name || card.company_name || card.email, company_name: card.company_name, title: card.title, email: card.email, mobile: card.mobile, source: 'other' }); router.push(`/crm/leads/${id}` as never); } catch (e) { setErr(errText(e)); } };
  const set = (k: keyof ScannedCard) => (v: string) => setCard((c) => (c ? { ...c, [k]: v } : c));
  return (
    <Page title={L({ en: 'Scan a business card', ar: 'مسح بطاقة عمل' })}>
      {err ? <Banner tone={err === 'NO_TEXT' ? 'warning' : 'danger'} body={err === 'NO_TEXT' ? L({ en: 'No text could be read from that. Paste the card text below instead.', ar: 'تعذرت قراءة نص. الصق نص البطاقة أدناه.' }) : err} /> : null}
      <Card style={{ gap: 10 }}>
        {Platform.OS === 'web' ? <label style={{ display: 'grid', gap: 4 }}><Text variant="label">{L({ en: 'Photo of the card', ar: 'صورة البطاقة' })}</Text>{createElement('input', { type: 'file', accept: 'image/*', capture: 'environment', 'aria-label': L({ en: 'Photo of the card', ar: 'صورة البطاقة' }), onChange: (e: { target: { files?: File[] } }) => onFile(e.target.files?.[0]) })}</label> : null}
        <TextField label={L({ en: 'Or paste the card text', ar: 'أو الصق نص البطاقة' })} value={text} onChangeText={setText} multiline testID="scan-text" />
        <HRow gap={2} wrap><Button label={L({ en: 'Read the card', ar: 'اقرأ البطاقة' })} onPress={() => read({ text })} disabled={!text.trim()} loading={busy} testID="scan-read" /><Button variant="ghost" label={L({ en: 'Use an example', ar: 'استخدم مثالًا' })} onPress={() => setText(SAMPLE)} /></HRow>
      </Card>
      {card ? <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Check the details', ar: 'راجع التفاصيل' })}</Text>
        <Stack gap={2}>
          <TextField label={L({ en: 'First name', ar: 'الاسم الأول' })} value={card.first_name} onChangeText={set('first_name')} /><TextField label={L({ en: 'Last name', ar: 'اسم العائلة' })} value={card.last_name} onChangeText={set('last_name')} testID="scan-last" />
          <TextField label={L({ en: 'Company', ar: 'الشركة' })} value={card.company_name} onChangeText={set('company_name')} /><TextField label={L({ en: 'Job title', ar: 'المسمى الوظيفي' })} value={card.title} onChangeText={set('title')} />
          <TextField label={L({ en: 'Email', ar: 'البريد الإلكتروني' })} value={card.email} onChangeText={set('email')} ltr /><TextField label={L({ en: 'Mobile', ar: 'الجوال' })} value={card.mobile} onChangeText={set('mobile')} ltr />
        </Stack>
        <HRow><Button label={L({ en: 'Create lead', ar: 'إنشاء عميل محتمل' })} onPress={make} testID="scan-create" /></HRow></Card> : null}
    </Page>
  );
}
