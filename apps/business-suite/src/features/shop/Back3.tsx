import { useState } from 'react';
import { View } from 'react-native';
import { extras, shop, warehouses, type ProductReviewRow } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, DataTable, DeniedState, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

/** Back office: approve or reject product reviews, and send the abandoned-cart reminders now (they also run on their own schedule). */
export function ReviewsScreen() {
  const { L, dateTime } = useI18n(); const errText = useErrorText(); const title = L({ en: 'Reviews and reminders', ar: 'المراجعات والتذكيرات' });
  const list = useLoad(() => extras.reviews(), []); const prods = useLoad(() => shop.products().catch(() => []), []); const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null); const [filter, setFilter] = useState('pending');
  if (list.error === 'FORBIDDEN') return <Page title={title}><DeniedState /></Page>;
  const pname = (id: string) => prods.data?.find((p) => p.id === id)?.name_en ?? id.slice(0, 8);
  const act = async (f: () => Promise<unknown>, ok: string) => { setMsg(null); try { await f(); setMsg({ tone: 'success', text: ok }); list.reload(); } catch (e) { setMsg({ tone: 'danger', text: errText(e) }); } };
  const rows = (list.data ?? []).filter((r) => !filter || r.status === filter);
  const tone = (s: ProductReviewRow['status']) => (s === 'approved' ? 'success' : s === 'rejected' ? 'danger' : 'warning');
  return (
    <Page title={title}>
      {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
      <Card style={{ gap: 8 }}>
        <Text variant="h3" level={2}>{L({ en: 'Abandoned carts', ar: 'السلات المتروكة' })}</Text>
        <Text tone="text-muted">{L({ en: 'One reminder email goes to a shopper who left items in their cart for two hours, agreed to marketing email, and has not ordered since. It never goes twice for the same cart.', ar: 'يُرسل تذكير واحد بالبريد لمن ترك منتجات في سلته ساعتين ووافق على البريد التسويقي ولم يطلب بعدها. لا يتكرر لنفس السلة.' })}</Text>
        <HRow><Button variant="secondary" label={L({ en: 'Send reminders now', ar: 'أرسل التذكيرات الآن' })} onPress={() => act(async () => { const n = (await extras.runAbandonedCarts()) as number; setMsg({ tone: 'success', text: `${n} ${L({ en: 'reminder(s) queued.', ar: 'تذكير في قائمة الإرسال.' })}` }); }, '')} testID="abandoned-run" /></HRow>
      </Card>
      <View style={{ flexBasis: 220, maxWidth: 260 }}><Select label={L({ en: 'Show', ar: 'عرض' })} value={filter} onChange={setFilter} placeholder={L({ en: 'All', ar: 'الكل' })} options={[{ value: 'pending', label: L({ en: 'Waiting for approval', ar: 'بانتظار الموافقة' }) }, { value: 'approved', label: L({ en: 'Approved', ar: 'موافق عليها' }) }, { value: 'rejected', label: L({ en: 'Rejected', ar: 'مرفوضة' }) }]} /></View>
      <DataTable caption={L({ en: 'Product reviews', ar: 'مراجعات المنتجات' })} rows={rows} rowKey={(r) => r.id} loading={list.loading} empty={<EmptyState title={L({ en: 'No reviews here', ar: 'لا مراجعات هنا' })} />}
        columns={[{ key: 'p', label: L({ en: 'Product', ar: 'المنتج' }), primary: true, render: (r) => <Text weight="600">{pname(r.product_id)}</Text> },
          { key: 'r', label: L({ en: 'Review', ar: 'المراجعة' }), render: (r) => <Stack gap={1}><Text>{stars(r.rating)} {r.title}</Text><Text tone="text-muted">{r.body}</Text><Text variant="caption" tone="text-muted">{r.author} · {dateTime(r.created_at)}{r.verified ? ` · ${L({ en: 'verified buyer', ar: 'مشترٍ موثّق' })}` : ''}</Text></Stack> },
          { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (r) => <Badge tone={tone(r.status)} label={r.status === 'pending' ? L({ en: 'Waiting', ar: 'بانتظار' }) : r.status === 'approved' ? L({ en: 'Approved', ar: 'موافق' }) : L({ en: 'Rejected', ar: 'مرفوضة' })} /> },
          { key: 'a', label: '', render: (r) => <HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Approve', ar: 'موافقة' })} disabled={r.status === 'approved'} onPress={() => act(() => extras.moderateReview(r.id, 'approved'), L({ en: 'Approved.', ar: 'تمت الموافقة.' }))} accessibilityLabel={`${L({ en: 'Approve review', ar: 'الموافقة على المراجعة' })}: ${r.title || r.author}`} /><Button size="sm" variant="ghost" label={L({ en: 'Reject', ar: 'رفض' })} disabled={r.status === 'rejected'} onPress={() => act(() => extras.moderateReview(r.id, 'rejected'), L({ en: 'Rejected.', ar: 'تم الرفض.' }))} accessibilityLabel={`${L({ en: 'Reject review', ar: 'رفض المراجعة' })}: ${r.title || r.author}`} /></HRow> }]} />
    </Page>
  );
}

/** Reorder levels per extra warehouse, the list of what is below its level, and where to pick an order from. Shown on the warehouses page. */
export function ReorderPanel() {
  const { L } = useI18n(); const errText = useErrorText(); const whs = useLoad(() => warehouses.warehouses(), []); const vars = useLoad(() => warehouses.variants(), []); const low = useLoad(() => extras.reorderList().catch(() => []), []);
  const orders = useLoad(() => shop.orders().catch(() => []), []); const [w, setW] = useState(''); const [v, setV] = useState(''); const [n, setN] = useState('5'); const [o, setO] = useState(''); const [pick, setPick] = useState<{ sku: string; name: string; warehouse: string; qty: number }[] | null>(null); const [err, setErr] = useState<string | null>(null);
  const extra = (whs.data ?? []).filter((x) => x.active && !x.is_main);
  const save = async () => { setErr(null); try { await extras.setReorder(w, v, Math.floor(Number(n))); low.reload(); } catch (e) { setErr(errText(e)); } };
  const show = async () => { setErr(null); try { setPick(await extras.pickList(o)); } catch (e) { setErr(errText(e)); } };
  if (!extra.length) return null;
  return (
    <Card style={{ gap: 10 }}>
      <Text variant="h3" level={2}>{L({ en: 'Reorder levels and picking', ar: 'حدود إعادة الطلب والتجهيز' })}</Text>
      {err ? <Banner tone="danger" body={err} /> : null}
      <HRow gap={3} wrap align="flex-end">
        <View style={{ flexBasis: 180 }}><Select label={L({ en: 'Warehouse', ar: 'المستودع' })} value={w} onChange={setW} options={extra.map((x) => ({ value: x.id, label: x.name_en }))} placeholder="" /></View>
        <View style={{ flexGrow: 1, flexBasis: 220 }}><Select label={L({ en: 'Item', ar: 'المنتج' })} value={v} onChange={setV} options={(vars.data ?? []).map((x) => ({ value: x.id, label: `${x.sku} · ${x.product}` }))} placeholder="" /></View>
        <View style={{ flexBasis: 110 }}><TextField label={L({ en: 'Reorder at', ar: 'أعد الطلب عند' })} value={n} onChangeText={setN} inputMode="numeric" ltr /></View>
        <Button variant="secondary" label={L({ en: 'Save level', ar: 'حفظ الحد' })} onPress={save} disabled={!w || !v} testID="reorder-save" />
      </HRow>
      {(low.data ?? []).length ? <Stack gap={1}><Text weight="600">{L({ en: 'Below their level', ar: 'تحت الحد' })}</Text>{low.data!.map((r) => <Text key={r.warehouse_id + r.variant_id}>{whs.data?.find((x) => x.id === r.warehouse_id)?.name_en} · {vars.data?.find((x) => x.id === r.variant_id)?.sku ?? r.sku}: {r.qty} / {r.reorder_at}</Text>)}</Stack> : <Text tone="text-muted">{L({ en: 'Nothing is below its level.', ar: 'لا شيء تحت الحد.' })}</Text>}
      <HRow gap={3} wrap align="flex-end">
        <View style={{ flexGrow: 1, flexBasis: 220 }}><Select label={L({ en: 'Pick list for order', ar: 'قائمة التجهيز للطلب' })} value={o} onChange={(x) => { setO(x); setPick(null); }} options={(orders.data ?? []).slice(0, 50).map((x) => ({ value: x.id, label: x.number }))} placeholder="" /></View>
        <Button variant="secondary" label={L({ en: 'Show pick list', ar: 'عرض القائمة' })} onPress={show} disabled={!o} testID="pick-show" />
      </HRow>
      {pick ? (pick.length ? <Stack gap={1}>{pick.map((p, i) => <Text key={i}>{p.sku} · {p.name} — {p.qty} × {L({ en: 'from', ar: 'من' })} {p.warehouse}</Text>)}</Stack> : <Text tone="text-muted">{L({ en: 'No lines.', ar: 'لا أصناف.' })}</Text>) : null}
    </Card>
  );
}
