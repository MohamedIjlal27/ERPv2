import { Link } from 'expo-router';
import { shop } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, Badge, Card, Row as HRow, Text } from '@/ui';
import { useLoad } from '../common';
import { OSTATUS } from './Back1';

/** Shop orders of a contact: shown only when the company switched the link on, and only to people allowed to see shop orders. */
export function ContactOrders({ contactId }: { contactId: string }) {
  const { L, dateTime } = useI18n(); const list = useLoad(() => shop.contactOrders(contactId).catch(() => null), [contactId]);
  if (!list.data || !list.data.length) return null;
  return (
    <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Shop orders', ar: 'طلبات المتجر' })}</Text>
      {list.data.map((o) => <HRow key={o.id} gap={3} wrap><Link href={`/shop/orders/${o.id}` as never}><Text tone="accent" weight="600" style={{ writingDirection: 'ltr' }}>{o.number}</Text></Link><Badge tone={OSTATUS[o.status].tone} label={L(OSTATUS[o.status].l)} /><Amount fils={o.total_fils} /><Text tone="text-muted">{dateTime(o.placed_at)}</Text></HRow>)}
      <Text variant="caption" tone="text-muted">{L({ en: 'Linked by a person in the shop (never automatically).', ar: 'ربطها شخص في المتجر (وليس تلقائيًا).' })}</Text></Card>
  );
}
