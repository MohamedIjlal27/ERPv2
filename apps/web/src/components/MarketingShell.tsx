import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Link } from 'expo-router';
import { useI18n } from '@app/i18n';
import { Button, Row, Stack, Text, layout, radius, space, useTheme } from '@app/ui';
import { LangToggle } from '@/components/GuestShell';

export const BRAND = 'Halabill'; // replica/brand.md: screening done, trademark clearance still to run

export function useM() {
  const { locale } = useI18n();
  return (s: { en: string; ar: string }) => (locale === 'ar' ? s.ar : s.en);
}

const NAV = [
  { href: '/products/pay-at-table', label: { en: 'Products', ar: 'المنتجات' } },
  { href: '/use-cases', label: { en: 'Who it’s for', ar: 'لمن هو' } },
  { href: '/integrations', label: { en: 'Integrations', ar: 'التكاملات' } },
  { href: '/pricing', label: { en: 'Pricing', ar: 'الأسعار' } },
];

/** Marketing pages (S90-S99): static, bilingual, max 1200 px. */
export function MarketingShell({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const M = useM();
  const { width } = useWindowDimensions();
  // Static HTML is rendered without a window: start narrow, widen after hydration (avoids React #418)
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const wide = hydrated && width >= 900;
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ alignItems: 'center' }}>
      <View style={{ width: '100%', borderBottomWidth: 1, borderColor: c.border, backgroundColor: c.surface, alignItems: 'center' }}>
        <View style={{ width: '100%', maxWidth: layout['content-max'], padding: space[4], flexDirection: 'row', alignItems: 'center', gap: space[4], flexWrap: 'wrap' }}>
          <Link href="/" asChild><Pressable role="link"><Text variant="h3" tone="accent">{BRAND}</Text></Pressable></Link>
          {wide ? (
            <Row gap={4} style={{ flex: 1 }}>
              {NAV.map((n) => <Link key={n.href} href={n.href as never}><Text variant="label">{M(n.label)}</Text></Link>)}
            </Row>
          ) : <View style={{ flex: 1 }} />}
          <LangToggle />
          <Link href="/book-demo" asChild><Pressable role="link" style={{ backgroundColor: c.accent, borderRadius: radius.md, paddingHorizontal: space[4], minHeight: 44, justifyContent: 'center' }}><Text variant="label" weight="semibold" tone="on-accent">{M({ en: 'Book a demo', ar: 'احجز عرضًا' })}</Text></Pressable></Link>
        </View>
        {!wide ? (
          <ScrollView horizontal contentContainerStyle={{ gap: space[4], paddingHorizontal: space[4], paddingBottom: space[3] }}>
            {NAV.map((n) => <Link key={n.href} href={n.href as never}><Text variant="label">{M(n.label)}</Text></Link>)}
          </ScrollView>
        ) : null}
      </View>
      <View style={{ width: '100%', maxWidth: layout['content-max'], padding: wide ? space[8] : space[4], gap: space[12] }}>
        {children}
      </View>
      <View style={{ width: '100%', backgroundColor: c['surface-inverse'], alignItems: 'center', marginTop: space[8] }}>
        <View style={{ width: '100%', maxWidth: layout['content-max'], padding: space[8], gap: space[4] }}>
          <Text variant="h3" tone="text-inverse">{BRAND}</Text>
          <Row gap={4} style={{ flexWrap: 'wrap' }}>
            {[...NAV, { href: '/products/rewards', label: { en: 'For diners', ar: 'للزبائن' } }, { href: '/demo', label: { en: 'Try the demo', ar: 'جرّب العرض' } }, { href: '/legal/privacy', label: { en: 'Privacy', ar: 'الخصوصية' } }, { href: '/legal/terms', label: { en: 'Terms', ar: 'الشروط' } }].map((n) => (
              <Link key={n.href} href={n.href as never}><Text variant="label" weight="regular" tone="text-inverse">{M(n.label)}</Text></Link>
            ))}
          </Row>
          <Text variant="caption" tone="text-inverse">{M({ en: 'Payments are processed by a licensed payment partner. Demo pages use fake payments.', ar: 'تتم معالجة المدفوعات عبر شريك دفع مرخّص. صفحات العرض تستخدم مدفوعات وهمية.' })}</Text>
        </View>
      </View>
    </ScrollView>
  );
}

/** `hero` makes the title the page's single h1; other sections are h2 with the same look. */
export function Section({ eyebrow, title, body, children, hero }: { eyebrow?: string; title: string; body?: string; children?: ReactNode; hero?: boolean }) {
  return (
    <Stack gap={4}>
      {eyebrow ? <Text variant="label" tone="accent" weight="semibold">{eyebrow}</Text> : null}
      <Text variant="h1" level={hero ? 1 : 2}>{title}</Text>
      {body ? <Text variant="bodyLg" tone="text-muted" style={{ maxWidth: 720 }}>{body}</Text> : null}
      {children}
    </Stack>
  );
}

export function Tile({ title, body, footer }: { title: string; body: string; footer?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flexBasis: 280, flexGrow: 1, backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: space[5], gap: space[2] }}>
      <Text variant="h3">{title}</Text>
      <Text variant="body" tone="text-muted">{body}</Text>
      {footer}
    </View>
  );
}

export function CtaBand() {
  const { c } = useTheme();
  const M = useM();
  return (
    <View style={{ backgroundColor: c['accent-soft'], borderRadius: radius.xl, padding: space[8], gap: space[4], alignItems: 'flex-start' }}>
      <Text variant="h1" level={2} tone="on-accent-soft">{M({ en: 'See it on your own menu', ar: 'شاهده على قائمتك' })}</Text>
      <Text variant="bodyLg" tone="on-accent-soft">{M({ en: 'A 20-minute call. We set up a sample table with your dishes and you pay it from your phone.', ar: 'مكالمة مدتها 20 دقيقة. نجهّز طاولة تجريبية بأطباقك وتدفعها من هاتفك.' })}</Text>
      <Row gap={3} style={{ flexWrap: 'wrap' }}>
        <Link href="/book-demo" asChild><Button label={M({ en: 'Book a demo', ar: 'احجز عرضًا' })} /></Link>
        <Link href="/demo" asChild><Button variant="secondary" label={M({ en: 'Try the live demo', ar: 'جرّب العرض المباشر' })} /></Link>
      </Row>
    </View>
  );
}
