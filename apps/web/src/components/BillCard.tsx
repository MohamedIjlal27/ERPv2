import { View } from 'react-native';
import { remainingMinor, unpaidMinor, type Bill } from '@app/core';
import { useI18n } from '@app/i18n';
import { AmountText, Card, Divider, Pill, Row, Stack, Text, space, useTheme } from '@app/ui';

export function BillLines({ bill }: { bill: Bill }) {
  const { locale, t } = useI18n();
  const items = bill.items.filter((i) => !i.voided);
  return (
    <Stack gap={2}>
      {items.map((i) => {
        const name = locale === 'ar' && i.nameAr ? i.nameAr : i.name;
        const fullyPaid = i.claimedQty >= i.qty - 1e-9;
        return (
          <Row key={i.id} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="body" lang={locale === 'ar' && !i.nameAr ? 'en' : undefined}>{`${i.qty} × ${name}`}</Text>
              {i.modifiers.length ? <Text variant="caption" tone="text-muted">{i.modifiers.map((m) => m.name).join(', ')}</Text> : null}
              {fullyPaid ? <Pill tone="success" label={t('bill.paidPill')} /> : null}
            </View>
            <AmountText minor={i.lineTotalMinor} />
          </Row>
        );
      })}
    </Stack>
  );
}

export function Totals({ bill, vatRateBp, inclusive }: { bill: Bill; vatRateBp: number; inclusive: boolean }) {
  const { t, locale, isRTL } = useI18n();
  const { c } = useTheme();
  const rate = vatRateBp / 100;
  const unpaid = unpaidMinor(bill);
  const paidPct = bill.totalMinor > 0 ? Math.min(100, (bill.paidMinor / bill.totalMinor) * 100) : 0;
  const line = (label: string, minor: number, muted = true, key?: string) => (
    <Row key={key ?? label} style={{ justifyContent: 'space-between' }}>
      <Text variant="label" weight="regular" tone={muted ? 'text-muted' : 'text'}>{label}</Text>
      <AmountText minor={minor} variant="label" tone={muted ? 'text-muted' : 'text'} weight="regular" />
    </Row>
  );
  return (
    <Stack gap={2}>
      {line(t('bill.subtotal'), bill.subtotalMinor)}
      {bill.discountMinor ? line(t('bill.discount'), -bill.discountMinor) : null}
      {bill.charges.map((ch) => line(locale === 'ar' && ch.label.ar ? ch.label.ar : ch.label.en, ch.amountMinor, true, ch.code))}
      {line(inclusive ? t('bill.vatIncluded', { rate }) : t('bill.vat', { rate }), bill.vatMinor)}
      <Divider />
      {line(t('bill.total'), bill.totalMinor, false)}
      {bill.paidMinor > 0 ? line(t('bill.paidByOthers'), -bill.paidMinor) : null}
      <Row style={{ justifyContent: 'space-between', marginTop: space[1] }}>
        <Text variant="h2">{t('bill.left')}</Text>
        <View aria-live="polite">
          <AmountText minor={unpaid} variant="h2" />
        </View>
      </Row>
      {bill.paidMinor > 0 ? (
        <View aria-hidden style={{ height: 6, borderRadius: 999, backgroundColor: c['surface-2'], overflow: 'hidden', transform: isRTL ? [{ scaleX: -1 }] : undefined }}>
          <View style={{ width: `${paidPct}%`, height: '100%', backgroundColor: c.accent }} />
        </View>
      ) : null}
    </Stack>
  );
}

export function BillCard({ bill, vatRateBp, inclusive }: { bill: Bill; vatRateBp: number; inclusive: boolean }) {
  return (
    <Card>
      <Stack gap={4}>
        <BillLines bill={bill} />
        <Divider />
        <Totals bill={bill} vatRateBp={vatRateBp} inclusive={inclusive} />
      </Stack>
    </Card>
  );
}

export { remainingMinor };
