import { useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { esign, type EsignView } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Card, Select, Stack, Text, TextField, useTheme } from '@/ui';
import { useErrorText } from '../common';

/** The signer's page: no sign-in. Read the text, type your name as it was sent to you, agree, sign. */
export function Sign() {
  const { L, dateTime } = useI18n(); const { c } = useTheme(); const errText = useErrorText(); const token = String(useLocalSearchParams<{ token: string }>().token ?? '');
  const [v, setV] = useState<EsignView | null>(null); const [missing, setMissing] = useState(false); const [name, setName] = useState(''); const [agree, setAgree] = useState('no'); const [reason, setReason] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [declining, setDeclining] = useState(false);
  const load = () => esign.view(token).then(setV).catch(() => setMissing(true));
  useEffect(() => { void load(); if (Platform.OS === 'web') document.title = L({ en: 'Sign', ar: 'توقيع' }); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async (f: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await f(); await load(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const STATUS: Record<EsignView['status'], string> = { pending: '', signed: L({ en: 'Signed', ar: 'تم التوقيع' }), declined: L({ en: 'You declined this', ar: 'لقد رفضت هذا المستند' }), cancelled: L({ en: 'The sender withdrew this request', ar: 'سحب المرسل هذا الطلب' }), expired: L({ en: 'This request has expired. Ask the sender for a new link.', ar: 'انتهت صلاحية هذا الطلب. اطلب رابطا جديدا من المرسل.' }) };
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c['surface-2'] }} contentContainerStyle={{ alignItems: 'center', padding: 20 }}>
      <View style={{ width: '100%', maxWidth: 680, gap: 16 }}>
        {missing ? <Banner tone="warning" title={L({ en: 'We could not find this document', ar: 'لم نجد هذا المستند' })} body={L({ en: 'Check the link you were sent.', ar: 'تحقق من الرابط الذي وصلك.' })} /> : !v ? null : (
          <Stack gap={3}>
            <Text variant="h1" level={1}>{v.title}</Text><Text tone="text-muted">{v.company}</Text>
            {v.status !== 'pending' ? <Banner tone={v.status === 'signed' ? 'success' : 'warning'} title={STATUS[v.status]} body={v.status === 'signed' ? `${v.signed_name ?? ''} · ${v.signed_at ? dateTime(v.signed_at) : ''}` : undefined} /> : null}
            <Card style={{ gap: 6 }}><Text testID="sign-body">{v.body}</Text><Text variant="caption" tone="text-muted" style={{ writingDirection: 'ltr' }}>SHA-256 {v.sha256}</Text></Card>
            {v.status === 'pending' ? <Card style={{ gap: 10 }}>{err ? <Banner tone="danger" body={err} /> : null}
              <Text>{L({ en: 'Type your full name exactly as it was sent to you to sign:', ar: 'اكتب اسمك الكامل كما وصل إليك للتوقيع:' })} <Text weight="600">{v.signer_name}</Text></Text>
              <TextField label={L({ en: 'Your full name', ar: 'اسمك الكامل' })} value={name} onChangeText={setName} testID="sign-name" />
              <Select label={L({ en: 'I have read the text above and I agree to sign it electronically', ar: 'قرأت النص أعلاه وأوافق على توقيعه إلكترونيا' })} value={agree} onChange={setAgree} options={[{ value: 'no', label: L({ en: 'No', ar: 'لا' }) }, { value: 'yes', label: L({ en: 'Yes, I agree', ar: 'نعم، أوافق' }) }]} />
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}><Button label={L({ en: 'Sign', ar: 'توقيع' })} loading={busy} disabled={!name.trim() || agree !== 'yes'} onPress={() => void go(() => esign.sign(token, name, true))} testID="sign-go" /><Button variant="ghost" label={L({ en: 'Decline', ar: 'رفض' })} onPress={() => setDeclining(!declining)} /></View>
              {declining ? <Stack gap={2}><TextField label={L({ en: 'Reason (optional)', ar: 'السبب (اختياري)' })} value={reason} onChangeText={setReason} /><View style={{ flexDirection: 'row' }}><Button variant="danger" label={L({ en: 'Decline to sign', ar: 'رفض التوقيع' })} loading={busy} onPress={() => void go(() => esign.decline(token, reason))} /></View></Stack> : null}
              <Text variant="caption" tone="text-muted">{L({ en: 'We keep the text, its fingerprint, your typed name and the time you signed.', ar: 'نحتفظ بالنص وبصمته واسمك المكتوب ووقت التوقيع.' })}</Text></Card> : null}
          </Stack>)}
      </View>
    </ScrollView>
  );
}
