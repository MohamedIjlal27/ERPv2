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

/** Width check that is safe for static pre-rendering: false on the server and first paint, real after hydration. */
export function useWide(min = 900) {
  const { width } = useWindowDimensions();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated && width >= min;
}

/** The interim mark (replica/brand/mark.svg): an empty plate holding a lowercase h. */
export function BrandMark({ size = 28 }: { size?: number }) {
  const { c } = useTheme();
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.68, height: size * 0.68, borderRadius: size, backgroundColor: '#FAF8F4', alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="label" weight="bold" style={{ color: '#047857', fontSize: size * 0.42, lineHeight: size * 0.5 }}>h</Text>
      </View>
    </View>
  );
}

/** Marketing pages (S90-S99): static, bilingual, max 1200 px. */
export function MarketingShell({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const M = useM();
  const wide = useWide(900);
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ alignItems: 'center' }}>
      <View style={{ width: '100%', borderBottomWidth: 1, borderColor: c.border, backgroundColor: c.surface, alignItems: 'center', position: 'sticky' as 'relative', top: 0, zIndex: 20 }}>
        <View style={{ width: '100%', maxWidth: layout['content-max'], paddingHorizontal: wide ? space[8] : space[4], paddingVertical: space[3], flexDirection: 'row', alignItems: 'center', gap: space[6], flexWrap: 'wrap' }}>
          <Link href="/" asChild><Pressable role="link" style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}><BrandMark /><Text variant="h3" weight="bold" style={{ letterSpacing: -0.3 }}>{BRAND}</Text></Pressable></Link>
          {wide ? (
            <Row gap={6} style={{ flex: 1 }}>
              {NAV.map((n) => <Link key={n.href} href={n.href as never}><Text variant="label" weight="medium" tone="text-muted">{M(n.label)}</Text></Link>)}
            </Row>
          ) : <View style={{ flex: 1 }} />}
          <LangToggle />
          {wide ? <Link href="/book-demo" asChild><Pressable role="link" style={{ backgroundColor: c.accent, borderRadius: radius.md, paddingHorizontal: space[4], minHeight: 40, justifyContent: 'center', boxShadow: '0 1px 2px rgba(15,23,42,0.12)' } as never}><Text variant="label" weight="semibold" tone="on-accent">{M({ en: 'Book a demo', ar: 'احجز عرضًا' })}</Text></Pressable></Link> : null}
        </View>
        {!wide ? (
          <ScrollView horizontal contentContainerStyle={{ gap: space[4], paddingHorizontal: space[4], paddingBottom: space[3] }}>
            {NAV.map((n) => <Link key={n.href} href={n.href as never}><Text variant="label">{M(n.label)}</Text></Link>)}
          </ScrollView>
        ) : null}
      </View>
      <View style={{ width: '100%', maxWidth: layout['content-max'], paddingHorizontal: wide ? space[8] : space[4], paddingVertical: wide ? space[12] : space[6], gap: wide ? space[16] : space[12] }}>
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
      {eyebrow ? <Text variant="caption" tone="accent" weight="semibold" style={{ textTransform: 'uppercase', letterSpacing: 1 }}>{eyebrow}</Text> : null}
      <Text variant={hero ? 'display' : 'h1'} level={hero ? 1 : 2} style={hero ? { fontSize: 40, lineHeight: 48 } : { fontSize: 30, lineHeight: 38 }}>{title}</Text>
      {body ? <Text variant="bodyLg" tone="text-muted" style={{ maxWidth: 720 }}>{body}</Text> : null}
      {children}
    </Stack>
  );
}

export function Tile({ title, body, footer, icon }: { title: string; body: string; footer?: ReactNode; icon?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flexBasis: 280, flexGrow: 1, backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: space[6], gap: space[3], boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 1px 3px rgba(15,23,42,0.06)' } as never}>
      {icon ? <View style={{ width: 40, height: 40, borderRadius: radius.md, backgroundColor: c['accent-soft'], alignItems: 'center', justifyContent: 'center' }}>{icon}</View> : null}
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
    <View style={{ backgroundColor: c.accent, borderRadius: radius.xl, padding: space[10], gap: space[4], alignItems: 'flex-start' }}>
      <Text variant="h1" level={2} tone="on-accent" style={{ fontSize: 30, lineHeight: 38 }}>{M({ en: 'See it on your own menu', ar: 'شاهده على قائمتك' })}</Text>
      <Text variant="bodyLg" tone="on-accent" style={{ opacity: 0.92, maxWidth: 640 }}>{M({ en: 'A 20-minute call. We set up a sample table with your dishes and you pay it from your phone.', ar: 'مكالمة مدتها 20 دقيقة. نجهّز طاولة تجريبية بأطباقك وتدفعها من هاتفك.' })}</Text>
      <Row gap={3} style={{ flexWrap: 'wrap' }}>
        <Link href="/book-demo" asChild><Button variant="secondary" label={M({ en: 'Book a demo', ar: 'احجز عرضًا' })} /></Link>
        <Link href="/demo" asChild><Button variant="highlight" label={M({ en: 'Try the live demo', ar: 'جرّب العرض المباشر' })} /></Link>
      </Row>
    </View>
  );
}
