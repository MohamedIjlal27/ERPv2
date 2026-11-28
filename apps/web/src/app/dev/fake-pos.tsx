import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Link } from 'expo-router';
import type { Bill } from '@app/core';
import { fakePos } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, Pill, Row, Stack, Text, layout, space, useTheme } from '@app/ui';

// subscribe via the store's BroadcastChannel so this panel updates when guests pay in other tabs
import { api } from '@app/api';

/** Fake POS control panel: open bills, add / void items, discount, close. Drives F05/F06 tests. */
export default function FakePosPage() {
  const { t } = useI18n();
  const { c } = useTheme();
  const [bills, setBills] = useState<Bill[]>([]);
  const refresh = () => setBills(fakePos.snapshot());

  useEffect(() => {
    refresh();
    return api.subscribeTable('*', refresh);
  }, []);

  const byTable = new Map(bills.map((b) => [b.tableId, b]));

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ padding: space[4], alignItems: 'center' }}>
      <View style={{ width: '100%', maxWidth: layout['content-max'], gap: space[4] }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <Text variant="h1">{t('fake.pos.title')}</Text>
          <Button variant="secondary" label="Reset demo data" onPress={() => { fakePos.reset(); refresh(); }} />
        </Row>
        <Banner tone="warning" body="Stands in for a real POS integration. Use it in one tab while a guest page is open in another." />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
          {fakePos.tables.map((tb) => {
            const b = byTable.get(tb.id);
            return (
              <Card key={tb.id} style={{ width: 300, flexGrow: 1 }}>
                <Stack gap={2}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text variant="h3">{`Table ${tb.label}`}</Text>
                    {b ? <Pill tone={b.status === 'part_paid' ? 'warning' : b.status === 'needs_attention' ? 'danger' : 'info'} label={`${b.status} · v${b.version}`} /> : <Pill tone="neutral" label="free" />}
                  </Row>
                  {b ? (
                    <Stack gap={1}>
                      <Row style={{ justifyContent: 'space-between' }}><Text variant="label" tone="text-muted">Total</Text><AmountText minor={b.totalMinor} variant="label" /></Row>
                      <Row style={{ justifyContent: 'space-between' }}><Text variant="label" tone="text-muted">Paid</Text><AmountText minor={b.paidMinor} variant="label" /></Row>
                      <Row style={{ justifyContent: 'space-between' }}><Text variant="label" tone="text-muted">Held</Text><AmountText minor={b.reservedMinor} variant="label" /></Row>
                      <Text variant="caption" tone="text-muted">{b.items.filter((i) => !i.voided).map((i) => `${i.qty}× ${i.name}`).join(', ') || 'No items'}</Text>
                    </Stack>
                  ) : null}
                  <Row gap={2} style={{ flexWrap: 'wrap' }}>
                    {fakePos.catalog.map((p, i) => (
                      <Button key={p.name} size="sm" variant="secondary" label={`+ ${p.name}`} testID={`pos-add-${tb.label}-${i}`} onPress={() => void fakePos.addItem(tb.id, i).then(refresh)} />
                    ))}
                  </Row>
                  {b ? (
                    <Row gap={2} style={{ flexWrap: 'wrap' }}>
                      <Button size="sm" variant="secondary" label="Void last item" testID={`pos-void-${tb.label}`} onPress={() => void fakePos.voidLastItem(tb.id).then(refresh)} />
                      <Button size="sm" variant="secondary" label="10% discount" onPress={() => void fakePos.discount(tb.id, 1000).then(refresh)} />
                      <Button size="sm" variant="danger" label="Close bill" onPress={() => void fakePos.closeBill(tb.id).then(refresh)} />
                    </Row>
                  ) : null}
                  <Link href={`/t/${tb.qrToken}` as never} style={{ color: c.accent }}>{`Open guest page /t/${tb.qrToken}`}</Link>
                </Stack>
              </Card>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}
