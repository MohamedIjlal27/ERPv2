import { useState } from 'react';
import { Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, Shield } from 'lucide-react-native';
import { rewards } from '@app/api';
import { useI18n } from '@app/i18n';
import { Banner, Button, Card, Pill, Row, Stack, Text, radius, useTheme } from '@app/ui';
import { Screen, fmtDate, useL, useMe } from '@/features/kit';

/** S87 profile + subscription management (cancel keeps benefits to period end, resume). */
export default function Profile() {
  const L = useL();
  const { c } = useTheme();
  const { locale, setLocale, money, isRTL } = useI18n();
  const router = useRouter();
  const { me, refresh } = useMe();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const sub = me?.subscription;

  const act = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); refresh(); setConfirm(false); } finally { setBusy(false); } };

  return (
    <Screen title={L({ en: 'Profile', ar: 'الملف الشخصي' })}>
      <Card>
        <Stack gap={1}>
          <Text variant="h3">{me?.name}</Text>
          <Text variant="caption" tone="text-muted">{me?.phone}</Text>
        </Stack>
      </Card>
      <Card>
        <Stack gap={2}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="h3">{L({ en: 'Membership', ar: 'العضوية' })}</Text>
            <Pill tone={me?.isMember ? 'success' : 'neutral'} label={!sub ? L({ en: 'Not a member', ar: 'غير عضو' }) : sub.status === 'trialing' ? L({ en: 'Free month', ar: 'الشهر المجاني' }) : sub.status === 'active' ? L({ en: 'Active', ar: 'نشطة' }) : L({ en: 'Ended', ar: 'منتهية' })} />
          </Row>
          {sub?.lastRefundAt && !me?.isMember ? <Banner tone="success" body={L({ en: 'Cancelled within 48 hours of the charge, so it was refunded in full.', ar: 'تم الإلغاء خلال 48 ساعة من الخصم، لذلك تم رد المبلغ بالكامل.' })} /> : null}
          {sub && me?.isMember && sub.status === 'trialing' && !sub.cancelAtPeriodEnd && sub.trialEnd && Date.parse(sub.trialEnd) - Date.now() < 3 * 86_400_000 ? (
            <Banner tone="warning" body={L({ en: `Your free month ends on ${fmtDate(sub.trialEnd, locale)}. You'll be charged ${money(sub.priceMinor)} unless you cancel.`, ar: `ينتهي شهرك المجاني في ${fmtDate(sub.trialEnd, locale)}. سيتم خصم ${money(sub.priceMinor)} ما لم تلغِ.` })} />
          ) : null}
          {sub && me?.isMember ? (
            <>
              <Text variant="body">{sub.cancelAtPeriodEnd
                ? L({ en: `Cancelled. Your benefits last until ${fmtDate(sub.periodEnd, locale)}. You won't be charged again.`, ar: `تم الإلغاء. تبقى مزاياك حتى ${fmtDate(sub.periodEnd, locale)}. لن يتم خصم أي مبلغ مرة أخرى.` })
                : sub.status === 'trialing'
                  ? L({ en: `Free until ${fmtDate(sub.trialEnd ?? sub.periodEnd, locale)}, then ${money(sub.priceMinor)} a month.`, ar: `مجانًا حتى ${fmtDate(sub.trialEnd ?? sub.periodEnd, locale)}، ثم ${money(sub.priceMinor)} شهريًا.` })
                  : L({ en: `Renews ${fmtDate(sub.periodEnd, locale)} for ${money(sub.priceMinor)}.`, ar: `يتجدد في ${fmtDate(sub.periodEnd, locale)} مقابل ${money(sub.priceMinor)}.` })}</Text>
              {sub.cancelAtPeriodEnd ? (
                <Button variant="secondary" loading={busy} label={L({ en: 'Keep my membership', ar: 'الإبقاء على عضويتي' })} onPress={() => void act(() => rewards.resumeSubscription())} />
              ) : confirm ? (
                <Stack gap={2}>
                  <Banner tone="warning" body={L({ en: "Cancel your membership? You keep it until the end of this period, then discounts stop.", ar: 'إلغاء عضويتك؟ تبقى حتى نهاية هذه الفترة ثم تتوقف الخصومات.' })} />
                  <Row gap={2}>
                    <Button variant="danger" testID="confirm-cancel" loading={busy} label={L({ en: 'Cancel membership', ar: 'إلغاء العضوية' })} onPress={() => void act(() => rewards.cancelSubscription())} />
                    <Button variant="ghost" label={L({ en: 'Keep it', ar: 'الإبقاء' })} onPress={() => setConfirm(false)} />
                  </Row>
                </Stack>
              ) : (
                <Button variant="ghost" testID="cancel-sub" label={L({ en: 'Cancel membership', ar: 'إلغاء العضوية' })} onPress={() => setConfirm(true)} />
              )}
            </>
          ) : (
            <Button variant="highlight" label={me?.trialUsed ? L({ en: 'See membership', ar: 'عرض العضوية' }) : L({ en: 'Start free month', ar: 'ابدأ الشهر المجاني' })} onPress={() => router.push('/trial')} />
          )}
        </Stack>
      </Card>
      <Pressable role="link" onPress={() => router.push('/privacy')} style={{ borderRadius: radius.lg }}>
        <Card>
          <Row>
            <Shield size={20} color={c.accent} />
            <Text variant="body" weight="semibold" style={{ flex: 1 }}>{L({ en: 'Privacy and your data', ar: 'الخصوصية وبياناتك' })}</Text>
            <ChevronRight size={20} color={c['text-muted']} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} />
          </Row>
        </Card>
      </Pressable>
      <Card>
        <Row gap={2}>
          {(['en', 'ar'] as const).map((l) => (
            <Pressable key={l} role="radio" aria-checked={locale === l} onPress={() => setLocale(l)}
              style={{ flex: 1, minHeight: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: locale === l ? 2 : 1, borderColor: locale === l ? c.accent : c['border-input'] }}>
              <Text variant="label" weight="semibold" lang={l}>{l === 'en' ? 'English' : 'العربية'}</Text>
            </Pressable>
          ))}
        </Row>
      </Card>
      <Button variant="ghost" label={L({ en: 'Sign out', ar: 'تسجيل الخروج' })} onPress={() => void rewards.signOut().then(refresh)} />
    </Screen>
  );
}
