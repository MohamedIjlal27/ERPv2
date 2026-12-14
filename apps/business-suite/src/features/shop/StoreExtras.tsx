import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import { Star } from 'lucide-react-native';
import { extras } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, Row as HRow, Select, Stack, Text, TextField, useTheme } from '@/ui';
import { useErrorText, useLoad } from '../common';

const SHOP = 'gulf-trading';
const stars = (n: number) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));

/** Save for later and reviews on a product page. Saving and reviewing need a signed-in shopper (the demo lets anyone try it). */
export function ProductExtras({ productId }: { productId: string }) {
  const { L, dateTime } = useI18n(); const { c } = useTheme(); const errText = useErrorText();
  const rev = useLoad(() => extras.publicReviews(SHOP, productId), [productId]); const wish = useLoad(() => extras.wishlist().catch(() => []), [productId]);
  const [rating, setRating] = useState('5'); const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  useEffect(() => { void extras.addRecent(productId).catch(() => undefined); }, [productId]);
  const saved = (wish.data ?? []).some((w) => w.product_id === productId);
  const toggle = async () => { setMsg(null); try { await extras.toggleWishlist(productId); wish.reload(); } catch (e) { setMsg({ tone: 'danger', text: errText(e) }); } };
  const send = async () => { setMsg(null); try { await extras.addReview(productId, Number(rating), title, body); setTitle(''); setBody(''); setMsg({ tone: 'success', text: L({ en: 'Thank you. Your review will show once the shop approves it.', ar: 'شكرًا لك. ستظهر مراجعتك بعد موافقة المتجر.' }) }); } catch (e) { setMsg({ tone: 'danger', text: errText(e) }); } };
  const r = rev.data;
  return (
    <Stack gap={3}>
      <HRow gap={2} wrap><Button variant="secondary" label={saved ? L({ en: 'Saved for later', ar: 'محفوظ لاحقًا' }) : L({ en: 'Save for later', ar: 'احفظ لوقت لاحق' })} onPress={toggle} testID="wish-toggle" />
        <Link href={'/store/saved' as never} asChild><Button variant="ghost" label={L({ en: 'Saved items', ar: 'العناصر المحفوظة' })} onPress={() => undefined} /></Link></HRow>
      {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
      <Card style={{ gap: 8 }}>
        <Text variant="h3" level={2}>{L({ en: 'Reviews', ar: 'المراجعات' })}</Text>
        {r && r.count > 0 ? <Text>{stars(r.average ?? 0)} <Text weight="600">{r.average}</Text> · {r.count} {L({ en: 'review(s)', ar: 'مراجعة' })}</Text> : <Text tone="text-muted">{L({ en: 'No reviews yet.', ar: 'لا توجد مراجعات بعد.' })}</Text>}
        {(r?.items ?? []).map((i, k) => <View key={k} style={{ gap: 2 }} role="article"><HRow gap={2} wrap><Star size={14} color={c.accent} /><Text weight="600">{i.title || i.author}</Text><Text tone="text-muted">{stars(i.rating)}</Text>{i.verified ? <Badge tone="success" label={L({ en: 'Verified buyer', ar: 'مشترٍ موثّق' })} /> : null}</HRow><Text>{i.body}</Text><Text variant="caption" tone="text-muted">{i.author} · {dateTime(i.at)}</Text></View>)}
      </Card>
      <Card style={{ gap: 8 }}>
        <Text variant="h3" level={2}>{L({ en: 'Write a review', ar: 'اكتب مراجعة' })}</Text>
        <View style={{ flexBasis: 140 }}><Select label={L({ en: 'Rating', ar: 'التقييم' })} value={rating} onChange={setRating} options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} ${stars(n)}` }))} /></View>
        <TextField label={L({ en: 'Headline', ar: 'العنوان' })} value={title} onChangeText={setTitle} testID="review-title" />
        <TextField label={L({ en: 'Your review', ar: 'مراجعتك' })} value={body} onChangeText={setBody} multiline testID="review-body" />
        <HRow><Button label={L({ en: 'Send review', ar: 'إرسال المراجعة' })} onPress={send} testID="review-send" /></HRow>
      </Card>
    </Stack>
  );
}

/** A short row of products the shopper looked at last (shown on the shop home when there are some). */
export function RecentStrip() {
  const { L } = useI18n(); const r = useLoad(() => extras.recent().catch(() => []), []);
  if (!r.data?.length) return null;
  return <Card style={{ gap: 6 }}><Text variant="h3" level={2}>{L({ en: 'Recently viewed', ar: 'شاهدتها مؤخرًا' })}</Text><HRow gap={3} wrap>{r.data.map((p) => <Link key={p.product_id} href={`/store/p/${p.product_id}` as never} asChild><Button variant="ghost" size="sm" label={L({ en: p.name_en, ar: p.name_ar })} onPress={() => undefined} /></Link>)}</HRow></Card>;
}
export function SavedItems() {
  const { L } = useI18n(); const w = useLoad(() => extras.wishlist().catch(() => []), []);
  return <Stack gap={2}>{(w.data ?? []).length ? w.data!.map((p) => <Card key={p.product_id}><HRow gap={3} wrap align="center"><Link href={`/store/p/${p.product_id}` as never} asChild><Button variant="ghost" label={L({ en: p.name_en, ar: p.name_ar })} onPress={() => undefined} /></Link></HRow></Card>) : <Text tone="text-muted">{L({ en: 'Nothing saved yet.', ar: 'لا شيء محفوظ بعد.' })}</Text>}</Stack>;
}
