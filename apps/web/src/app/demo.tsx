import { Link } from 'expo-router';
import { View } from 'react-native';
import { useI18n } from '@app/i18n';
import { Card, Stack, Text, layout, space, useTheme } from '@app/ui';

/** S96 live demo hub: links every working demo page. */
export default function DemoHub() {
  const { c } = useTheme();
  const { t } = useI18n();
  const link = (href: string, label: string) => (
    <Link href={href as never} style={{ color: c.accent, fontSize: 16, paddingVertical: 8 }}>{label}</Link>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', padding: space[4] }}>
      <View style={{ width: '100%', maxWidth: layout['guest-max'], gap: space[4] }}>
        <Text variant="h1">Halabill live demo</Text>
        <Text variant="body" tone="text-muted">{t('app.demoBanner')}</Text>
        <Card>
          <Stack gap={1}>
            <Text variant="h3">Guest pages</Text>
            {link('/pos', 'Halabill POS: register, kitchen display, cash (PIN 2222 manager, 4444 waiter)')}
            {link('/t/demo-12', 'Table 12: full bill, try every split')}
            {link('/t/demo-3', 'Table 3: small bill')}
            {link('/t/demo-7', 'Table 7: bill opened, no items yet')}
            {link('/t/demo-5', 'Table 5: no open bill')}
            {link('/t/not-a-real-code', 'Bad QR code')}
            {link('/t/demo-12/menu', 'Digital menu')}
            {link('/l/cater-0412', 'Payment link: catering, fixed amount')}
            {link('/l/deposit-terrace', 'Payment link: deposit, you choose')}
            {link('/l/event-old', 'Payment link: expired')}
          </Stack>
        </Card>
        <Card>
          <Stack gap={1}>
            <Text variant="h3">Demo tools</Text>
            {link('/dev/fake-pos', 'Fake POS: add, void, discount, close bills')}
          </Stack>
        </Card>
      </View>
    </View>
  );
}
