import type { ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, View } from 'react-native';
import { useI18n } from '@app/i18n';
import { Banner, Text, layout, radius, space, useTheme } from '@app/ui';
import { api } from '@app/api';
import { useOnline } from '@/features/useOnline';

/** Mobile column (max 480) with header, demo banner, offline banner and a sticky footer slot. */
export function GuestShell({ title, subtitle, children, footer, showLang = true, hero }: { title?: string; subtitle?: string; children: ReactNode; footer?: ReactNode; showLang?: boolean; hero?: { name: string; tagline: string | null; coverUrl: string | null; logoUrl: string | null } }) {
  const { c } = useTheme();
  const { t } = useI18n();
  const online = useOnline();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center' }}>
      {api.mode === 'fake' ? (
        <View role="status" style={{ width: '100%', backgroundColor: c['surface-inverse'], paddingVertical: 6, paddingHorizontal: space[4], alignItems: 'center' }}>
          <Text variant="caption" weight="medium" tone="text-inverse" align="center">{t('app.demoBanner')}</Text>
        </View>
      ) : null}
      <View style={{ width: '100%', maxWidth: layout['guest-max'], flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: space[5], gap: space[4], paddingBottom: footer ? 128 : space[8] }}>
          {hero ? (
            <View style={{ gap: space[3] }}>
              {hero.coverUrl ? <Image source={{ uri: hero.coverUrl }} accessibilityLabel={hero.name} resizeMode="cover" style={{ width: '100%', height: 120, borderRadius: radius.lg, backgroundColor: c['surface-2'] }} /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
                {hero.logoUrl ? <Image source={{ uri: hero.logoUrl }} accessibilityLabel="" resizeMode="contain" style={{ width: 44, height: 44, borderRadius: radius.md }} /> : null}
                {hero.tagline ? <Text variant="label" tone="text-muted" style={{ flex: 1 }}>{hero.tagline}</Text> : null}
              </View>
            </View>
          ) : null}
          {title || showLang ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space[3] }}>
              <View style={{ flex: 1, gap: space[1] }}>
                {title ? <Text variant="h1">{title}</Text> : null}
                {subtitle ? <Text variant="label" tone="text-muted">{subtitle}</Text> : null}
              </View>
              {showLang ? <LangToggle /> : null}
            </View>
          ) : null}
          {!online ? <Banner tone="offline" body={t('offline.banner')} /> : null}
          {children}
        </ScrollView>
        {footer ? (
          <View style={{ position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as 'absolute', bottom: 0, left: 0, right: 0, maxWidth: layout['guest-max'], marginHorizontal: 'auto', width: '100%', paddingHorizontal: space[4], paddingTop: space[3], paddingBottom: space[4], backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, boxShadow: '0 -4px 24px rgba(15,23,42,0.08)' } as never}>
            {footer}
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function LangToggle() {
  const { locale, setLocale, t } = useI18n();
  const { c } = useTheme();
  const opt = (l: 'en' | 'ar', label: string) => (
    <Pressable
      role="radio"
      aria-checked={locale === l}
      onPress={() => setLocale(l)}
      style={{ minHeight: 36, minWidth: 48, paddingHorizontal: space[3], alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm + 2, backgroundColor: locale === l ? c.surface : 'transparent', boxShadow: locale === l ? '0 1px 2px rgba(15,23,42,0.1)' : 'none' } as never}
    >
      <Text variant="label" weight={locale === l ? 'semibold' : 'medium'} lang={l} tone={locale === l ? 'text' : 'text-muted'}>{label}</Text>
    </Pressable>
  );
  return (
    <View role="radiogroup" aria-label={t('common.language')} style={{ flexDirection: 'row', backgroundColor: c['surface-2'], borderRadius: radius.md, padding: 3, gap: 2, alignSelf: 'flex-start' }}>
      {opt('en', 'EN')}
      {opt('ar', 'عربي')}
    </View>
  );
}
