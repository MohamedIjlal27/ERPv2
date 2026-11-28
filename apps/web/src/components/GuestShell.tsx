import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { useI18n } from '@app/i18n';
import { Banner, Text, layout, radius, space, useTheme } from '@app/ui';
import { api } from '@app/api';
import { useOnline } from '@/features/useOnline';

/** Mobile column (max 480) with header, demo banner, offline banner and a sticky footer slot. */
export function GuestShell({ title, subtitle, children, footer, showLang = true }: { title?: string; subtitle?: string; children: ReactNode; footer?: ReactNode; showLang?: boolean }) {
  const { c } = useTheme();
  const { t } = useI18n();
  const online = useOnline();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center' }}>
      <View style={{ width: '100%', maxWidth: layout['guest-max'], flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space[4], gap: space[4], paddingBottom: footer ? 120 : space[8] }}>
          {api.mode === 'fake' ? <Banner tone="info" body={t('app.demoBanner')} /> : null}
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
          <View style={{ position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as 'absolute', bottom: 0, left: 0, right: 0, maxWidth: layout['guest-max'], marginHorizontal: 'auto', width: '100%', padding: space[4], backgroundColor: c.bg, borderTopWidth: 1, borderTopColor: c.border }}>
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
      style={{ minHeight: 44, minWidth: 52, paddingHorizontal: space[3], alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: locale === l ? c.surface : 'transparent' }}
    >
      <Text variant="label" weight={locale === l ? 'semibold' : 'medium'} lang={l} tone={locale === l ? 'text' : 'text-muted'}>{label}</Text>
    </Pressable>
  );
  return (
    <View role="radiogroup" aria-label={t('common.language')} style={{ flexDirection: 'row', backgroundColor: c['surface-2'], borderRadius: radius.md, padding: 2 }}>
      {opt('en', 'EN')}
      {opt('ar', 'عربي')}
    </View>
  );
}
