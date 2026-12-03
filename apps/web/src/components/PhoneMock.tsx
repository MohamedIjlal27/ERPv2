import { View } from 'react-native';
import { useI18n } from '@app/i18n';
import { Text, radius, space, useTheme } from '@app/ui';

/**
 * Decorative product preview for the marketing hero: the guest bill as it looks on a phone,
 * drawn with the real design tokens (no screenshots, no third-party imagery).
 */
export function PhoneMock() {
  const { c } = useTheme();
  const { locale } = useI18n();
  const ar = locale === 'ar';
  const T = (en: string, a: string) => (ar ? a : en);
  const line = (q: string, name: string, amt: string) => (
    <View key={name} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
      <Text variant="label" weight="medium">{`${q} × ${name}`}</Text>
      <Text variant="label" weight="medium">{amt}</Text>
    </View>
  );
  return (
    <View aria-hidden style={{ alignItems: 'center' }}>
      {/* soft glow behind the phone */}
      <View style={{ position: 'absolute', top: 40, left: -30, width: 360, height: 420, borderRadius: 200, backgroundColor: c['accent-soft'], opacity: 0.9, filter: 'blur(40px)' } as never} />
      <View style={{ width: 300, borderRadius: 44, backgroundColor: '#0F172A', padding: 10, boxShadow: '0 30px 60px -20px rgba(15,23,42,0.45), 0 18px 36px -18px rgba(15,23,42,0.35)' } as never}>
        <View style={{ borderRadius: 34, backgroundColor: c.bg, overflow: 'hidden', paddingBottom: space[4] }}>
          <View style={{ alignItems: 'center', paddingTop: 10 }}><View style={{ width: 90, height: 22, borderRadius: 12, backgroundColor: '#0F172A' }} /></View>
          <View style={{ paddingHorizontal: space[4], paddingTop: space[4], gap: space[3] }}>
            <View>
              <Text variant="h3" weight="bold">{T('Your bill', 'فاتورتك')}</Text>
              <Text variant="caption" tone="text-muted">{T('Harbour Lane Kitchen · Table 12', 'مطبخ حارة الميناء · طاولة 12')}</Text>
            </View>
            <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, padding: space[4], borderWidth: 1, borderColor: c.border }}>
              {line('2', T('Grilled halloumi', 'حلومي مشوي'), 'AED 84.00')}
              {line('1', T('Lamb with rice', 'لحم مع الأرز'), 'AED 145.00')}
              {line('3', T('Lemon & mint', 'ليمون بالنعناع'), 'AED 66.00')}
              <View style={{ height: 1, backgroundColor: c.border, marginVertical: space[2] }} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text variant="caption" tone="text-muted">{T('Includes VAT 5%', 'شامل الضريبة 5%')}</Text>
                <Text variant="caption" tone="text-muted">AED 15.48</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space[2] }}>
                <Text variant="label" weight="bold">{T('Left to pay', 'المتبقي')}</Text>
                <Text variant="label" weight="bold">AED 324.50</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {[T('Pay it all', 'الكل'), T('Split evenly', 'بالتساوي')].map((x, i) => (
                <View key={x} style={{ flex: 1, minHeight: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: i === 1 ? 2 : 1, borderColor: i === 1 ? c.accent : c.border, backgroundColor: i === 1 ? c['accent-soft'] : c.surface }}>
                  <Text variant="caption" weight="semibold" tone={i === 1 ? 'on-accent-soft' : 'text'}>{x}</Text>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center' }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.success }} />
              <Text variant="caption" tone="text-muted">{T('Nothing added for paying by phone', 'لا إضافات على الدفع عبر الهاتف')}</Text>
            </View>
            <View style={{ minHeight: 48, borderRadius: radius.lg, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Text variant="label" weight="semibold" tone="on-accent">{T('Pay · AED 162.25', 'ادفع · AED 162.25')}</Text>
            </View>
          </View>
        </View>
      </View>
      {/* floating "paid" toast */}
      <View style={{ position: 'absolute', bottom: -26, left: -24, flexDirection: 'row', alignItems: 'center', gap: space[2], backgroundColor: c.surface, borderRadius: radius.lg, paddingVertical: space[3], paddingHorizontal: space[4], borderWidth: 1, borderColor: c.border, boxShadow: '0 12px 30px -12px rgba(15,23,42,0.3)' } as never}>
        <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c['success-soft'], alignItems: 'center', justifyContent: 'center' }}><Text variant="label" weight="bold" tone="success">✓</Text></View>
        <View>
          <Text variant="caption" weight="semibold">{T('Table 12 paid', 'تم دفع الطاولة 12')}</Text>
          <Text variant="caption" tone="text-muted">{T('AED 162.25 · Apple Pay', 'AED 162.25 · Apple Pay')}</Text>
        </View>
      </View>
    </View>
  );
}
