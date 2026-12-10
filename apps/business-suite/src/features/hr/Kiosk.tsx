import { useState } from 'react';
import { hr } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Card, DeniedState, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText } from '../common';
import { useStaff } from './Hr1';

/** A shared screen at the door: a person types their employee number and is checked in, or out if already in. Sign in on it with an account that has the employee edit right. */
export function Kiosk() {
  const { L, locale } = useI18n(); const err = useErrorText(); const staff = useStaff(); const title = L({ en: 'Attendance kiosk', ar: 'شاشة الحضور' });
  const [n, setN] = useState(''); const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  if (staff.loaded && !staff.me?.canEditEmployees) return <Page title={title}><DeniedState /></Page>;
  const go = async () => {
    setBusy(true); setMsg(null);
    try { const r = await hr.kiosk(n); const name = locale === 'ar' && r.name_ar ? r.name_ar : r.name_en; setMsg({ tone: 'success', text: r.action === 'in' ? `${L({ en: 'Welcome', ar: 'أهلًا' })} ${name}. ${L({ en: 'You are checked in.', ar: 'تم تسجيل حضورك.' })}` : `${L({ en: 'Goodbye', ar: 'مع السلامة' })} ${name}. ${L({ en: 'You are checked out.', ar: 'تم تسجيل انصرافك.' })}` }); setN(''); }
    catch (e) { setMsg({ tone: 'danger', text: (e as { code?: string }).code === 'NOT_FOUND' ? L({ en: 'No employee has that number.', ar: 'لا يوجد موظف بهذا الرقم.' }) : err(e) }); }
    finally { setBusy(false); }
  };
  return (
    <Page title={title} narrow>
      <Card><Stack gap={3}>
        {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
        <TextField label={L({ en: 'Employee number', ar: 'الرقم الوظيفي' })} value={n} onChangeText={setN} ltr testID="kiosk-number" />
        <Button label={L({ en: 'Check in or out', ar: 'تسجيل حضور أو انصراف' })} onPress={() => void go()} loading={busy} disabled={!n.trim()} testID="kiosk-go" full />
        <Text tone="text-muted" variant="caption">{L({ en: 'The time and "kiosk" are recorded against the person. No location is collected on this screen.', ar: 'يُسجَّل الوقت وكلمة "شاشة الحضور" للشخص. لا يُجمع أي موقع على هذه الشاشة.' })}</Text>
      </Stack></Card>
    </Page>
  );
}
