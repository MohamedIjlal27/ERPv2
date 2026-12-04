import { Link } from 'expo-router';
import { Pressable, View } from 'react-native';
import { BookOpen, ChevronRight, QrCode, Receipt, UtensilsCrossed } from 'lucide-react-native';
import { useI18n } from '@app/i18n';
import { Button, Card, Skeleton, StateView, Stack, Text, radius, space, useTheme } from '@app/ui';
import { GuestShell } from '@/components/GuestShell';
import { useGuest } from '@/features/guest/GuestContext';

/** S01 Table landing */
export default function TableLanding() {
  const g = useGuest();
  const { t, locale, isRTL } = useI18n();
  const { c } = useTheme();

  if (g.phase === 'loading') {
    return (
      <GuestShell>
        <Stack gap={3} aria-busy>
          <Skeleton height={32} width="70%" />
          <Skeleton height={18} width="40%" />
          <Skeleton height={72} />
          <Skeleton height={72} />
        </Stack>
      </GuestShell>
    );
  }
  if (g.phase === 'invalid') {
    return (
      <GuestShell>
        <StateView tone="danger" icon={<QrCode color={c.danger} size={24} />} title={t('landing.invalid.title')} body={t('landing.invalid.body')} code={g.errorCode ?? undefined} />
      </GuestShell>
    );
  }
  if (g.phase === 'error' || !g.ctx) {
    return (
      <GuestShell>
        <StateView tone="danger" icon={<QrCode color={c.danger} size={24} />} title={t('error.generic.title')} body={t('bill.error.body')} code={g.errorCode ?? undefined}
          action={<Button label={t('common.retry')} variant="secondary" onPress={g.retry} />} />
      </GuestShell>
    );
  }

  const venueName = locale === 'ar' && g.ctx.venue.name.ar ? g.ctx.venue.name.ar : g.ctx.venue.name.en;
  const Chevron = () => <ChevronRight color={c['text-muted']} size={20} style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined} />;

  const action = (href: string, icon: React.ReactNode, label: string, primary = false) => (
    <Link href={href as never} asChild>
      <Pressable role="link" style={{ borderRadius: radius.lg }}>
        <Card style={primary ? { borderColor: c.accent, borderWidth: 2 } : undefined}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c['accent-soft'], alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
            <Text variant="h3" style={{ flex: 1 }}>{label}</Text>
            <Chevron />
          </View>
        </Card>
      </Pressable>
    </Link>
  );

  return (
    <GuestShell title={venueName} subtitle={(g.ctx.table.kind === 'counter' ? t('landing.counter', { label: g.ctx.table.label }) : t('landing.table', { label: g.ctx.table.label }))}>
      {g.phase === 'paused' ? (
        <StateView icon={<Receipt color={c.accent} size={24} />} title={t('landing.paused.title')} body={t('landing.paused.body')} />
      ) : (
        <Stack gap={3}>
          {action(`/t/${g.token}/bill`, <Receipt color={c.accent} size={22} />, t('landing.viewBill'), true)}
          {action(`/t/${g.token}/menu`, <BookOpen color={c.accent} size={22} />, t('landing.viewMenu'))}
          {action(`/t/${g.token}/menu`, <UtensilsCrossed color={c.accent} size={22} />, t('landing.order'))}
        </Stack>
      )}
      <Text variant="caption" tone="text-muted" align="center">{t('common.callStaff')}</Text>
    </GuestShell>
  );
}
