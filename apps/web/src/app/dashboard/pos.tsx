import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { CheckSquare, Square } from 'lucide-react-native';
import { can, PayError } from '@app/core';
import { dashboard, type PosProviderId, type PosSettings } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Card, ChoiceGrid, Pill, Row, Stack, Text, TextField, radius, space, useTheme } from '@app/ui';
import { DashShell, LoadState, useL, useLoad, useSession } from '@/features/dashboard/kit';

type Provider = Exclude<PosProviderId, 'none'>;

/** S65 POS connection for the active venue: provider, location, sync options, sync log. */
export default function PosPage() {
  const L = useL();
  const { locale } = useI18n();
  const { session } = useSession();
  const { c } = useTheme();
  const s = useLoad(() => dashboard.posSettings(), []);
  const providers = dashboard.posProviders();
  const [pick, setPick] = useState<Provider | null>(null);
  const [location, setLocation] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);
  const canConnect = can(session?.role, 'pos.connect');

  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale === 'ar' ? 'ar-AE' : 'en-GB', { timeZone: 'Asia/Dubai', dateStyle: 'medium', timeStyle: 'short' }) : '–');
  const nameOf = (id: PosProviderId) => providers.find((p) => p.id === id)?.name ?? L({ en: 'None', ar: 'لا يوجد' });

  const run = async (key: string, fn: () => Promise<PosSettings>, ok: string) => {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'success', text: ok });
      s.reload();
    } catch (e) {
      const code = e instanceof PayError ? e.code : 'UNKNOWN';
      setMsg({
        tone: code === 'PARTNER_REQUIRED' ? 'warning' : 'danger',
        text: code === 'PARTNER_REQUIRED'
          ? L({ en: `${nameOf(pick ?? 'none')} needs a partner agreement and credentials before it can connect. Nothing was changed. Ask us to start the integration.`, ar: `يتطلب ${nameOf(pick ?? 'none')} اتفاقية شراكة وبيانات اعتماد قبل الربط. لم يتغير شيء. اطلب منا بدء التكامل.` })
          : code === 'INVALID_INPUT' ? L({ en: 'Location ID: 3–64 letters, numbers, dots, dashes or underscores.', ar: 'معرّف الموقع: من 3 إلى 64 حرفًا أو رقمًا أو نقطة أو شرطة.' })
          : code === 'FORBIDDEN' ? L({ en: 'Only an owner can connect or disconnect a POS.', ar: 'يمكن للمالك فقط ربط نظام نقاط البيع أو فصله.' })
          : `${L({ en: 'That did not work', ar: 'لم ينجح ذلك' })} (${code})`,
      });
    } finally {
      setBusy(null);
    }
  };

  const toggle = (p: PosSettings, key: keyof PosSettings['options']) =>
    void run(`opt-${key}`, () => dashboard.posSetOptions({ ...p.options, [key]: !p.options[key] }), L({ en: 'Saved.', ar: 'تم الحفظ.' }));

  return (
    <DashShell title={{ en: 'POS connection', ar: 'ربط نقاط البيع' }} requires="pos.manage">
      <LoadState state={s}>
        {s.data ? (() => {
          const p = s.data;
          const connected = p.status === 'connected';
          const options: { key: keyof PosSettings['options']; label: { en: string; ar: string }; hint: { en: string; ar: string } }[] = [
            { key: 'autoCloseWhenPaid', label: { en: 'Close the bill in the POS when it is fully paid', ar: 'إغلاق الفاتورة في نظام نقاط البيع عند دفعها بالكامل' }, hint: { en: 'Off: staff close it by hand.', ar: 'عند الإيقاف: يغلقها الموظفون يدويًا.' } },
            { key: 'postTipsToPos', label: { en: 'Send tips to the POS', ar: 'إرسال الإكراميات إلى نظام نقاط البيع' }, hint: { en: 'So payroll in the POS sees them per server.', ar: 'ليراها نظام الرواتب لكل نادل.' } },
            { key: 'syncMenu', label: { en: 'Take menu and prices from the POS', ar: 'أخذ القائمة والأسعار من نظام نقاط البيع' }, hint: { en: 'Off: edit the menu here.', ar: 'عند الإيقاف: عدّل القائمة هنا.' } },
          ];
          return (
            <Stack gap={5}>
              {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
              <Card>
                <Stack gap={3}>
                  <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <Text variant="h2">{nameOf(p.provider)}</Text>
                    <Pill tone={connected ? 'success' : p.status === 'error' ? 'danger' : 'neutral'}
                      label={connected ? L({ en: 'Connected', ar: 'متصل' }) : p.status === 'error' ? L({ en: 'Error', ar: 'خطأ' }) : L({ en: 'Not connected', ar: 'غير متصل' })} />
                  </Row>
                  {connected ? (
                    <Stack gap={1}>
                      <Text variant="body">{`${L({ en: 'Location', ar: 'الموقع' })}: ${p.locationRef ?? '–'}`}</Text>
                      <Text variant="body" tone="text-muted">{`${L({ en: 'Last sync', ar: 'آخر مزامنة' })}: ${when(p.lastSyncAt)}`}</Text>
                    </Stack>
                  ) : (
                    <Text variant="body" tone="text-muted">{L({ en: 'Without a POS, staff start bills and add items in the Halabill staff app. Guests pay the same way.', ar: 'بدون نظام نقاط بيع، يبدأ الموظفون الفواتير ويضيفون العناصر من تطبيق Halabill للموظفين. ويدفع الضيوف بالطريقة نفسها.' })}</Text>
                  )}
                  {connected ? (
                    <Row gap={2} style={{ flexWrap: 'wrap' }}>
                      <Button label={L({ en: 'Sync now', ar: 'مزامنة الآن' })} variant="secondary" loading={busy === 'sync'} onPress={() => void run('sync', () => dashboard.posSyncNow(), L({ en: 'Synced.', ar: 'تمت المزامنة.' }))} />
                      {canConnect ? <Button label={L({ en: 'Disconnect', ar: 'فصل' })} variant="danger" loading={busy === 'off'} onPress={() => void run('off', () => dashboard.posDisconnect(), L({ en: 'Disconnected. Bills are now built in the staff app.', ar: 'تم الفصل. تُنشأ الفواتير الآن من تطبيق الموظفين.' }))} /> : null}
                    </Row>
                  ) : null}
                </Stack>
              </Card>

              {!connected ? (
                canConnect ? (
                  <Card>
                    <Stack gap={4}>
                      <Text variant="h3">{L({ en: 'Connect a POS', ar: 'ربط نظام نقاط بيع' })}</Text>
                      <ChoiceGrid label={L({ en: 'POS system', ar: 'نظام نقاط البيع' })} columns={3} value={pick} onChange={setPick}
                        options={providers.map((x) => ({ value: x.id, label: x.name, sublabel: x.availability === 'demo' ? L({ en: 'Works in the demo', ar: 'يعمل في العرض التجريبي' }) : L({ en: 'Partner agreement needed', ar: 'يتطلب اتفاقية شراكة' }) }))} />
                      <TextField label={L({ en: 'POS location ID', ar: 'معرّف الموقع في نظام نقاط البيع' })} value={location} onChangeText={setLocation} ltr
                        hint={L({ en: 'From your POS back office, e.g. the branch or store ID.', ar: 'من لوحة إدارة نظام نقاط البيع، مثل معرّف الفرع.' })} />
                      <View style={{ alignSelf: 'flex-start' }}>
                        <Button label={L({ en: 'Connect', ar: 'ربط' })} disabled={!pick || !location.trim()} loading={busy === 'connect'}
                          onPress={() => pick && void run('connect', () => dashboard.posConnect(pick, location), L({ en: 'Connected.', ar: 'تم الربط.' }))} />
                      </View>
                    </Stack>
                  </Card>
                ) : (
                  <Banner tone="info" body={L({ en: 'Only an owner can connect a POS.', ar: 'يمكن للمالك فقط ربط نظام نقاط البيع.' })} />
                )
              ) : null}

              <Card>
                <Stack gap={3}>
                  <Text variant="h3">{L({ en: 'What syncs', ar: 'ما تتم مزامنته' })}</Text>
                  {options.map((o) => {
                    const on = p.options[o.key];
                    const Icon = on ? CheckSquare : Square;
                    return (
                      <Pressable key={o.key} role="checkbox" aria-checked={on} aria-busy={busy === `opt-${o.key}` || undefined} onPress={() => toggle(p, o.key)}
                        style={{ flexDirection: 'row', gap: space[3], alignItems: 'flex-start', minHeight: 44, padding: space[2], borderRadius: radius.md }}>
                        <Icon size={22} color={on ? c.accent : c['text-muted']} />
                        <View style={{ flex: 1 }}>
                          <Text variant="body" weight="medium">{L(o.label)}</Text>
                          <Text variant="caption" tone="text-muted">{L(o.hint)}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </Stack>
              </Card>

              <Card>
                <Stack gap={2}>
                  <Text variant="h3">{L({ en: 'Sync log', ar: 'سجل المزامنة' })}</Text>
                  {p.log.length ? p.log.slice(0, 10).map((l, i) => (
                    <Row key={i} gap={3} style={{ alignItems: 'flex-start' }}>
                      <Text variant="caption" tone="text-muted" style={{ width: 150 }}>{when(l.at)}</Text>
                      <Text variant="body" tone={l.level === 'error' ? 'danger' : 'text'} style={{ flex: 1 }}>{l.text}</Text>
                    </Row>
                  )) : <Text variant="body" tone="text-muted">{L({ en: 'Nothing yet.', ar: 'لا شيء بعد.' })}</Text>}
                </Stack>
              </Card>
            </Stack>
          );
        })() : null}
      </LoadState>
    </DashShell>
  );
}
