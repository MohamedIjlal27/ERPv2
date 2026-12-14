import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { EMIRATES, EMIRATE_LABEL, NO_FILTERS, searchProducts, stockState, type CartLine, type Emirate, type Filters, type Pricing } from '@/core/commerce';
import { shop, type ShopProduct, type StoreCatalog } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, Checkbox, EmptyState, Row as HRow, Select, Skeleton, Stack, Text, TextField, useTheme, useWide } from '@/ui';
import { layout, radius, space } from '@/ui/tokens';
import { useErrorText, useLoad } from '../common';
import { Prefs } from '../shell/AppShell';
import { useShopper } from './Account';
import { ProductExtras, RecentStrip } from './StoreExtras';

/** One shop for the demo. A real deployment resolves the shop from the web address. */
export const SHOP_SLUG = 'gulf-trading';

// ---------------------------------------------------------------- cart (kept in the browser; the server prices it again at checkout)
interface CartState { lines: CartLine[]; code: string; emirate: Emirate; /** express delivery, where the zone offers it */ method?: 'standard' | 'express'; /** cash on delivery, where the zone offers it */ cod?: boolean }
interface CartCtx extends CartState { count: number; add: (variantId: string, qty: number) => void; setQty: (variantId: string, qty: number) => void; remove: (variantId: string) => void; setCode: (c: string) => void; setEmirate: (e: Emirate) => void; setMethod: (m: 'standard' | 'express') => void; setCod: (on: boolean) => void; clear: () => void }
const CartContext = createContext<CartCtx | null>(null);
const CART_KEY = 'bs:cart:v1';
const readCart = (): CartState => { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CART_KEY) : null; if (raw) { const p = JSON.parse(raw) as CartState; if (Array.isArray(p.lines)) return { lines: p.lines.filter((l) => l.qty >= 1 && l.qty <= 99), code: p.code ?? '', emirate: p.emirate ?? 'dubai', method: p.method === 'express' ? 'express' : 'standard', cod: p.cod === true }; } } catch { /* ignore */ } return { lines: [], code: '', emirate: 'dubai' }; };
export const useCart = () => { const c = useContext(CartContext); if (!c) throw new Error('useCart outside the store'); return c; };

function CartProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<CartState>({ lines: [], code: '', emirate: 'dubai' });
  const signedIn = useRef(false);
  useEffect(() => { setS(readCart()); }, []);
  const put = useCallback((f: (x: CartState) => CartState) => setS((x) => { const n = f(x); try { localStorage.setItem(CART_KEY, JSON.stringify(n)); } catch { /* blocked */ } if (signedIn.current) void shop.account?.saveCart(n.lines, n.code).catch(() => undefined); return n; }), []);
  // a signed-in shopper's cart follows them: on load and right after signing in, the saved cart is merged with this one (the larger quantity wins)
  useEffect(() => {
    const merge = async () => {
      try {
        const acct = shop.account; const me = acct ? await acct.restore() : null; signedIn.current = !!me; if (!acct || !me) return;
        const srv = await acct.cart(); put((x) => { const m = new Map(srv.lines.map((l) => [l.variant_id, l.qty])); for (const l of x.lines) m.set(l.variant_id, Math.min(99, Math.max(m.get(l.variant_id) ?? 0, l.qty))); return { ...x, lines: [...m].map(([variant_id, qty]) => ({ variant_id, qty })), code: x.code || srv.code }; });
      } catch { /* the saved cart is a convenience: never block the shop */ }
    };
    void merge(); if (typeof window === 'undefined') return; const h = () => void merge(); window.addEventListener('bs:shopper', h); return () => window.removeEventListener('bs:shopper', h);
  }, [put]);
  const value = useMemo<CartCtx>(() => ({ ...s, count: s.lines.reduce((n, l) => n + l.qty, 0),
    add: (id, q) => put((x) => { const f = x.lines.find((l) => l.variant_id === id); return { ...x, lines: f ? x.lines.map((l) => (l.variant_id === id ? { ...l, qty: Math.min(99, l.qty + q) } : l)) : [...x.lines, { variant_id: id, qty: Math.min(99, q) }] }; }),
    setQty: (id, q) => put((x) => ({ ...x, lines: q < 1 ? x.lines.filter((l) => l.variant_id !== id) : x.lines.map((l) => (l.variant_id === id ? { ...l, qty: Math.min(99, q) } : l)) })),
    remove: (id) => put((x) => ({ ...x, lines: x.lines.filter((l) => l.variant_id !== id) })), setCode: (code) => put((x) => ({ ...x, code })), setEmirate: (emirate) => put((x) => ({ ...x, emirate })), setMethod: (method) => put((x) => ({ ...x, method })), setCod: (cod) => put((x) => ({ ...x, cod })), clear: () => put((x) => ({ ...x, lines: [], code: '' })) }), [s, put]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

// ---------------------------------------------------------------- layout
export function StoreLayout({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return (
    <CartProvider>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <StoreHeader />
        <View role="main" nativeID="main" tabIndex={-1} style={{ flex: 1 }}>{children}</View>
      </View>
    </CartProvider>
  );
}
function StoreHeader() {
  const { L } = useI18n(); const { c } = useTheme(); const cart = useCart(); const cat = useLoad(() => shop.catalog(SHOP_SLUG).catch(() => null), []);
  return (
    <View role="banner" style={{ minHeight: layout.header, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space[2], paddingHorizontal: space[4], paddingVertical: space[2], borderBottomWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
      <Link href={'/store' as never} asChild><Pressable role="link" style={{ minHeight: 44, justifyContent: 'center' }}><Text variant="h3">{cat.data?.store_name ?? L({ en: 'Shop', ar: 'المتجر' })}</Text></Pressable></Link>
      <HRow gap={2}>
        <Link href={'/store/order' as never} asChild><Pressable role="link" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text tone="accent" weight="600">{L({ en: 'Track an order', ar: 'تتبع طلب' })}</Text></Pressable></Link>
        {shop.account ? <Link href={'/store/account' as never} asChild><Pressable role="link" testID="account-link" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text tone="accent" weight="600">{L({ en: 'Account', ar: 'حسابي' })}</Text></Pressable></Link> : null}
        <Link href={'/store/cart' as never} asChild><Pressable role="link" aria-label={`${L({ en: 'Cart', ar: 'السلة' })}, ${cart.count} ${L({ en: 'items', ar: 'منتجات' })}`} testID="cart-link" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text tone="accent" weight="600">{L({ en: 'Cart', ar: 'السلة' })} ({cart.count})</Text></Pressable></Link>
        <Prefs />
      </HRow>
    </View>
  );
}
function StoreFooter() {
  const { L } = useI18n(); const { c } = useTheme();
  return (
      <View role="contentinfo" style={{ paddingTop: space[4], borderTopWidth: 1, borderColor: c.border, gap: 4 }}>
          <Text variant="caption" tone="text-muted">{L({ en: 'Prices are in AED and exclude 5% VAT until checkout, where VAT is added and shown. Demo shop with invented products: no real orders or payments.', ar: 'الأسعار بالدرهم وبدون ضريبة 5% حتى صفحة الدفع حيث تُضاف الضريبة وتُعرض. متجر تجريبي بمنتجات وهمية: لا طلبات ولا مدفوعات حقيقية.' })}</Text>
          <Text variant="caption" tone="text-muted">{L({ en: 'We use your name, email, phone and address only to deliver your order. See your rights under the UAE personal data law by contacting the shop.', ar: 'نستخدم اسمك وبريدك وهاتفك وعنوانك فقط لتوصيل طلبك. لمعرفة حقوقك بموجب قانون حماية البيانات الشخصية تواصل مع المتجر.' })}</Text>
        </View>
  );
}
export function StorePage({ title, children, narrow }: { title: string; children: ReactNode; narrow?: boolean }) {
  const wide = useWide();
  useEffect(() => { if (Platform.OS === 'web') document.title = `${title} · Shop`; }, [title]);
  return (
    <ScrollView contentContainerStyle={{ padding: wide ? 24 : 16, paddingBottom: 64, alignItems: 'center' }} keyboardShouldPersistTaps="handled">
      <View style={{ width: '100%', maxWidth: narrow ? 720 : 1100, gap: 16 }}><Text variant="h1" level={1}>{title}</Text>{children}<StoreFooter /></View>
    </ScrollView>
  );
}
const money = (n: number, L: (p: Pair) => string, fn: (f: number) => string) => (L({ en: '', ar: '' }), fn(n));
const pname = (p: { name_en: string; name_ar: string }, locale: string) => (locale === 'ar' && p.name_ar ? p.name_ar : p.name_en);
const optionText = (o: Record<string, string>) => Object.values(o).join(' · ');

/** only the shop's own photo address or an inline image is ever shown (never a link typed by someone else) */
const SAFE_IMG = /^(\/shop-image\/[a-z0-9-]+\/[0-9a-f-]{36}|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$/;
const imgSrc = (u: string) => (u.startsWith('/') ? `${process.env.EXPO_PUBLIC_API_URL ?? ''}${u}` : u);
function Thumb({ p }: { p: ShopProduct }) {
  const { c } = useTheme();
  if (SAFE_IMG.test(p.image_url)) return <Image source={{ uri: imgSrc(p.image_url) }} accessibilityIgnoresInvertColors alt="" resizeMode="cover" style={{ height: 120, borderRadius: radius.md, backgroundColor: c['accent-soft'] }} />;
  return <View aria-hidden style={{ height: 120, borderRadius: radius.md, backgroundColor: c['accent-soft'], alignItems: 'center', justifyContent: 'center' }}><Text variant="display" tone="on-accent-soft">{p.name_en.slice(0, 1)}</Text></View>;
}
const PROBLEM: Record<string, Pair> = {
  OUT_OF_STOCK: { en: 'Some items are no longer available in that quantity.', ar: 'بعض المنتجات لم تعد متوفرة بهذه الكمية.' }, PROMO_INVALID: { en: 'That code is not valid.', ar: 'هذا الرمز غير صالح.' }, PROMO_USED: { en: 'You have already used this code the most times it allows.', ar: 'استخدمت هذا الرمز بالحد الأقصى المسموح.' }, PROMO_MIN: { en: 'Your basket is below the minimum for that code.', ar: 'سلتك أقل من الحد الأدنى لهذا الرمز.' },
  NO_SHIPPING: { en: 'We do not deliver to that emirate yet.', ar: 'لا نوصل إلى هذه الإمارة بعد.' }, SHOP_CLOSED: { en: 'This shop is closed right now.', ar: 'هذا المتجر مغلق حاليًا.' }, UNKNOWN_VARIANT: { en: 'An item in your cart is no longer sold.', ar: 'منتج في سلتك لم يعد متاحًا.' },
};

// ---------------------------------------------------------------- home: search, filters, sort
export function StoreHome() {
  const { L, locale, money: fm } = useI18n(); const wide = useWide(); const cat = useLoad(() => shop.catalog(SHOP_SLUG), []); const [f, setF] = useState<Filters>(NO_FILTERS); const [min, setMin] = useState(''); const [max, setMax] = useState('');
  const c = cat.data; const shown = c ? searchProducts(c.products, c.categories, { ...f, min: min.trim() ? Math.round(Number(min) * 100) : null, max: max.trim() ? Math.round(Number(max) * 100) : null }) : [];
  if (cat.error === 'SHOP_CLOSED') return <StorePage title={L({ en: 'Shop', ar: 'المتجر' })}><EmptyState title={L(PROBLEM.SHOP_CLOSED!)} /></StorePage>;
  return (
    <StorePage title={L({ en: 'Shop', ar: 'المتجر' })}>
      <Card style={{ gap: 12 }}>
        <TextField label={L({ en: 'Search products', ar: 'ابحث عن منتج' })} value={f.q} onChangeText={(q) => setF({ ...f, q })} placeholder={L({ en: 'Name, tag or code', ar: 'الاسم أو الوسم أو الرمز' })} testID="store-search" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'Category', ar: 'الفئة' })} value={f.category} onChange={(v) => setF({ ...f, category: v })} placeholder={L({ en: 'All', ar: 'الكل' })} options={(c?.categories ?? []).map((x) => ({ value: x.id, label: `${x.parent_id ? '— ' : ''}${pname(x, locale)}` }))} /></View>
          <View style={{ flexBasis: 120 }}><TextField label={L({ en: 'Min price (AED)', ar: 'أقل سعر (درهم)' })} value={min} onChangeText={setMin} inputMode="decimal" ltr /></View>
          <View style={{ flexBasis: 120 }}><TextField label={L({ en: 'Max price (AED)', ar: 'أعلى سعر (درهم)' })} value={max} onChangeText={setMax} inputMode="decimal" ltr /></View>
          <View style={{ flexBasis: 180, flexGrow: 1 }}><Select label={L({ en: 'Sort by', ar: 'ترتيب حسب' })} value={f.sort} onChange={(v) => setF({ ...f, sort: v as Filters['sort'] })} options={[{ value: 'relevance', label: L({ en: 'Best match', ar: 'الأنسب' }) }, { value: 'price_asc', label: L({ en: 'Price: low to high', ar: 'السعر: من الأقل' }) }, { value: 'price_desc', label: L({ en: 'Price: high to low', ar: 'السعر: من الأعلى' }) }, { value: 'name', label: L({ en: 'Name', ar: 'الاسم' }) }]} /></View>
        </View>
        <Checkbox label={L({ en: 'In stock only', ar: 'المتوفر فقط' })} checked={f.inStock} onChange={(v) => setF({ ...f, inStock: v })} />
      </Card>
      <RecentStrip />
      <View role="status" aria-live="polite"><Text tone="text-muted">{c ? `${shown.length} ${L({ en: 'products', ar: 'منتج' })}` : ''}</Text></View>
      {cat.loading ? <Skeleton height={160} /> : shown.length ? (
        <View role="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
          {shown.map((p) => { const lo = Math.min(...p.variants.map((v) => v.price_fils)); const st = stockState(p.variants.reduce((s, v) => s + v.available, 0)); return (
            <View key={p.id} role="listitem" style={{ flexBasis: wide ? 240 : '100%', flexGrow: 1, maxWidth: wide ? 340 : undefined }}>
              <Card style={{ gap: 8 }}><Thumb p={p} />
                <Link href={`/store/p/${p.id}` as never} asChild><Pressable role="link" style={{ minHeight: 44, justifyContent: 'center' }}><Text variant="h3" level={2} tone="accent">{pname(p, locale)}</Text></Pressable></Link>
                <HRow gap={2} wrap><Text weight="600">{p.variants.length > 1 ? `${L({ en: 'From', ar: 'من' })} ` : ''}{fm(lo)}</Text>{st === 'out' ? <Badge tone="danger" label={L({ en: 'Sold out', ar: 'نفد' })} /> : st === 'low' ? <Badge tone="warning" label={L({ en: 'Few left', ar: 'كمية محدودة' })} /> : null}</HRow></Card>
            </View>); })}
        </View>
      ) : <EmptyState title={L({ en: 'No products match', ar: 'لا منتجات مطابقة' })} body={L({ en: 'Try a different word or clear the filters.', ar: 'جرّب كلمة أخرى أو امسح عوامل التصفية.' })} action={<Button variant="secondary" label={L({ en: 'Clear filters', ar: 'مسح التصفية' })} onPress={() => { setF(NO_FILTERS); setMin(''); setMax(''); }} />} />}
    </StorePage>
  );
}

// ---------------------------------------------------------------- product
export function StoreProduct() {
  const { id } = useLocalSearchParams<{ id: string }>(); const { L, locale, money: fm } = useI18n(); const cart = useCart(); const router = useRouter(); const cat = useLoad(() => shop.catalog(SHOP_SLUG), []);
  const p = cat.data?.products.find((x) => x.id === id); const [vid, setVid] = useState(''); const [qty, setQty] = useState('1'); const [added, setAdded] = useState(false);
  if (cat.loading) return <StorePage title="…"><Skeleton height={200} /></StorePage>;
  if (!p) return <StorePage title={L({ en: 'Product not found', ar: 'المنتج غير موجود' })}><EmptyState title={L({ en: 'We could not find that product', ar: 'تعذر العثور على هذا المنتج' })} action={<Button label={L({ en: 'Back to the shop', ar: 'العودة إلى المتجر' })} onPress={() => router.push('/store' as never)} />} /></StorePage>;
  const v = p.variants.find((x) => x.id === vid) ?? p.variants.find((x) => x.available > 0) ?? p.variants[0]!; const n = Math.max(1, Math.min(99, Math.floor(Number(qty) || 1)));
  const inCart = cart.lines.find((l) => l.variant_id === v.id)?.qty ?? 0; const canAdd = v.available - inCart >= n;
  return (
    <StorePage title={pname(p, locale)}>
      <Card style={{ gap: 12 }}><Thumb p={p} /><Text>{locale === 'ar' && p.description_ar ? p.description_ar : p.description_en}</Text>
        {p.variants.length > 1 ? <Select label={L({ en: 'Option', ar: 'الخيار' })} value={v.id} onChange={setVid} options={p.variants.map((x) => ({ value: x.id, label: `${optionText(x.options) || x.sku} — ${fm(x.price_fils)}${x.available <= 0 ? ` (${L({ en: 'sold out', ar: 'نفد' })})` : ''}` }))} /> : null}
        <HRow gap={3} wrap><Text variant="h2" level={2}>{fm(v.price_fils)}</Text>{v.compare_at_fils ? <Text tone="text-muted" style={{ textDecorationLine: 'line-through' }}>{fm(v.compare_at_fils)}</Text> : null}<Text tone="text-muted">{L({ en: '+ 5% VAT at checkout', ar: '+ ضريبة 5% عند الدفع' })}</Text></HRow>
        <View role="status"><Text>{v.available <= 0 ? L({ en: 'Sold out', ar: 'نفد' }) : v.available <= 3 ? `${L({ en: 'Only', ar: 'متبقي فقط' })} ${v.available} ${L({ en: 'left', ar: '' })}` : L({ en: 'In stock', ar: 'متوفر' })}</Text></View>
        <HRow gap={3} wrap align="flex-end"><View style={{ flexBasis: 100 }}><TextField label={L({ en: 'Quantity', ar: 'الكمية' })} value={qty} onChangeText={(x) => { setQty(x); setAdded(false); }} inputMode="numeric" ltr testID="qty" /></View>
          <Button label={L({ en: 'Add to cart', ar: 'أضف إلى السلة' })} disabled={!canAdd} onPress={() => { cart.add(v.id, n); setAdded(true); }} testID="add-to-cart" /></HRow>
        {!canAdd && v.available > 0 ? <Text tone="text-muted">{L({ en: 'You already have all the available stock in your cart.', ar: 'لديك كل الكمية المتوفرة في سلتك.' })}</Text> : null}
        {added ? <Banner tone="success" body={L({ en: 'Added to your cart.', ar: 'تمت الإضافة إلى السلة.' })} action={<Button size="sm" variant="secondary" label={L({ en: 'View cart', ar: 'عرض السلة' })} onPress={() => router.push('/store/cart' as never)} />} /> : null}
      </Card>
      <ProductExtras productId={p.id} />
    </StorePage>
  );
}

// ---------------------------------------------------------------- cart
function useQuote() {
  const cart = useCart(); const [res, setRes] = useState<{ q: Pricing | null; problem: string | null; loading: boolean }>({ q: null, problem: null, loading: false }); const key = JSON.stringify([cart.lines, cart.code, cart.emirate, cart.method, cart.cod]);
  useEffect(() => { let alive = true; if (!cart.lines.length) { setRes({ q: null, problem: null, loading: false }); return; } setRes((r) => ({ ...r, loading: true }));
    shop.quote(SHOP_SLUG, cart.lines, cart.code, cart.emirate, { method: cart.method ?? 'standard', cod: cart.cod === true }).then((q) => { if (alive) setRes({ q, problem: null, loading: false }); }).catch((e: { code?: string }) => { if (alive) setRes({ q: null, problem: e.code ?? 'UNKNOWN', loading: false }); });
    return () => { alive = false; }; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return res;
}
function Totals({ q }: { q: Pricing }) {
  const { L } = useI18n();
  return <View style={{ gap: 6 }}>
    <HRow justify="space-between"><Text>{L({ en: 'Items', ar: 'المنتجات' })}</Text><Amount fils={q.subtotal_fils} /></HRow>
    {q.discount_fils ? <HRow justify="space-between"><Text>{L({ en: 'Discount', ar: 'الخصم' })}</Text><Amount fils={-q.discount_fils} /></HRow> : null}
    <HRow justify="space-between"><Text>{L({ en: 'Delivery', ar: 'التوصيل' })}</Text>{q.shipping_fils ? <Amount fils={q.shipping_fils} /> : <Text tone="success">{L({ en: 'Free', ar: 'مجاني' })}</Text>}</HRow>
    {q.cod_fee_fils ? <HRow justify="space-between"><Text>{L({ en: 'Cash on delivery fee', ar: 'رسوم الدفع عند الاستلام' })}</Text><Amount fils={q.cod_fee_fils} /></HRow> : null}
    <HRow justify="space-between"><Text>{L({ en: 'VAT (5%)', ar: 'الضريبة (5%)' })}</Text><Amount fils={q.vat_fils} /></HRow>
    <HRow justify="space-between"><Text variant="h3" level={2}>{L({ en: 'Total', ar: 'الإجمالي' })}</Text><Amount fils={q.total_fils} variant="h3" /></HRow>
    <Text variant="caption" tone="text-muted">{q.method === 'express' ? L({ en: 'Express delivery: next working day.', ar: 'توصيل سريع: خلال يوم عمل.' }) : L({ en: `Delivery in ${q.eta_min}–${q.eta_max} working days.`, ar: `التوصيل خلال ${q.eta_min}–${q.eta_max} أيام عمل.` })}</Text>
  </View>;
}
export function StoreCart() {
  const { L, locale } = useI18n(); const cart = useCart(); const router = useRouter(); const cat = useLoad(() => shop.catalog(SHOP_SLUG).catch(() => null), []); const { q, problem, loading } = useQuote(); const [code, setCode] = useState(cart.code);
  const variant = (id: string) => { for (const p of cat.data?.products ?? []) { const v = p.variants.find((x) => x.id === id); if (v) return { p, v }; } return null; };
  if (!cart.lines.length) return <StorePage title={L({ en: 'Your cart', ar: 'سلتك' })}><EmptyState title={L({ en: 'Your cart is empty', ar: 'سلتك فارغة' })} action={<Button label={L({ en: 'Keep shopping', ar: 'تابع التسوق' })} onPress={() => router.push('/store' as never)} />} /></StorePage>;
  return (
    <StorePage title={L({ en: 'Your cart', ar: 'سلتك' })}>
      <Card style={{ gap: 12 }}>
        {cart.lines.map((l) => { const x = variant(l.variant_id); return (
          <View key={l.variant_id} role="group" aria-label={x ? pname(x.p, locale) : l.variant_id} style={{ gap: 6, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(120,130,150,0.25)' }}>
            <Text weight="600">{x ? pname(x.p, locale) : '…'}{x && Object.keys(x.v.options).length ? ` — ${optionText(x.v.options)}` : ''}</Text>
            <HRow gap={3} wrap align="flex-end"><View style={{ flexBasis: 90 }}><TextField label={`${L({ en: 'Quantity', ar: 'الكمية' })}${x ? ` · ${pname(x.p, locale)}` : ''}`} value={String(l.qty)} onChangeText={(v) => cart.setQty(l.variant_id, Math.floor(Number(v) || 0))} inputMode="numeric" ltr /></View>
              {x ? <Amount fils={x.v.price_fils * l.qty} weight="600" /> : null}<Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove', ar: 'حذف' })} ${x ? pname(x.p, locale) : ''}`} onPress={() => cart.remove(l.variant_id)} /></HRow></View>); })}
      </Card>
      <Card style={{ gap: 10 }}>
        <HRow gap={3} wrap align="flex-end"><View style={{ flexBasis: 220, flexGrow: 1 }}><TextField label={L({ en: 'Discount code', ar: 'رمز الخصم' })} value={code} onChangeText={setCode} ltr testID="promo" /></View><Button variant="secondary" label={L({ en: 'Apply', ar: 'تطبيق' })} onPress={() => cart.setCode(code.trim())} testID="apply-promo" /></HRow>
        <Select label={L({ en: 'Deliver to', ar: 'التوصيل إلى' })} value={cart.emirate} onChange={(v) => cart.setEmirate(v as Emirate)} options={EMIRATES.map((e) => ({ value: e, label: L(EMIRATE_LABEL[e]) }))} />
      </Card>
      {problem ? <Banner tone="warning" body={L(PROBLEM[problem] ?? { en: 'Check your cart and try again.', ar: 'تحقق من سلتك وحاول مرة أخرى.' })} /> : null}
      <Card style={{ gap: 10 }} >{q ? <Totals q={q} /> : <Skeleton height={80} />}
        <Button label={L({ en: 'Go to checkout', ar: 'إتمام الشراء' })} full disabled={!q || loading} onPress={() => router.push('/store/checkout' as never)} testID="to-checkout" /></Card>
    </StorePage>
  );
}

// ---------------------------------------------------------------- checkout (the payment itself happens on the provider's page)
export function StoreCheckout() {
  const { L, money: fm } = useI18n(); const cart = useCart(); const router = useRouter(); const errText = useErrorText(); const { q, problem } = useQuote(); const catalog = useLoad(() => shop.catalog(SHOP_SLUG).catch(() => null), []); const zone = (catalog.data?.zones ?? []).filter((z) => z.emirates.includes(cart.emirate)).sort((a, b) => a.rate_fils - b.rate_fils)[0]; const offersExpress = zone?.express_extra_fils != null; const offersCod = zone?.cod_fee_fils != null;
  useEffect(() => { if (catalog.data) { if (cart.method === 'express' && !offersExpress) cart.setMethod('standard'); if (cart.cod && !offersCod) cart.setCod(false); } }, [catalog.data, cart.emirate]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = useRef(`co-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const [v, setV] = useState({ name: '', email: '', phone: '', area: '', line1: '', consent: false }); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [tried, setTried] = useState(false);
  const shopper = useShopper(); const saved = useLoad(() => (shopper.account && shopper.me ? shopper.account.addresses() : Promise.resolve([])), [shopper.me?.id]); const filled = useRef(false);
  useEffect(() => { if (shopper.me && !filled.current) { filled.current = true; setV((x) => ({ ...x, name: shopper.me!.name, email: shopper.me!.email, phone: shopper.me!.phone })); } }, [shopper.me]);
  const bad = { name: !v.name.trim(), email: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email.trim()), line1: !v.line1.trim(), phone: !!v.phone && !/^\+?[0-9 ()-]{7,20}$/.test(v.phone) };
  if (!cart.lines.length) return <StorePage title={L({ en: 'Checkout', ar: 'إتمام الشراء' })}><EmptyState title={L({ en: 'Your cart is empty', ar: 'سلتك فارغة' })} action={<Button label={L({ en: 'Keep shopping', ar: 'تابع التسوق' })} onPress={() => router.push('/store' as never)} />} /></StorePage>;
  const go = async () => {
    setTried(true); if (bad.name || bad.email || bad.line1 || bad.phone) return; setBusy(true); setErr(null);
    try {
      const r = await shop.checkout(SHOP_SLUG, { lines: cart.lines, code: cart.code, idempotency_key: key.current, customer: { name: v.name, email: v.email, phone: v.phone || undefined, marketing_consent: v.consent }, ship_to: { emirate: cart.emirate, area: v.area, line1: v.line1, phone: v.phone || undefined }, method: cart.method ?? 'standard', payment_method: cart.cod ? 'cod' : 'online' });
      try { sessionStorage.setItem('bs:lastorder', JSON.stringify({ number: r.number, email: v.email.trim() })); } catch { /* blocked */ }
      cart.clear();
      if (r.cod) { router.replace(`/store/order?number=${r.number}&email=${encodeURIComponent(v.email.trim())}` as never); return; }
      if (r.payment_url && /^https?:/.test(r.payment_url)) { if (typeof window !== 'undefined') window.location.assign(r.payment_url); } else router.replace((r.payment_url ?? `/pay/${r.payment_ref}`) as never);
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const f = (k: keyof typeof v, label: Pair, o: { ltr?: boolean; error?: boolean; msg?: Pair; required?: boolean; mode?: 'email' | 'tel' | 'text' } = {}) => <TextField label={L(label)} value={String(v[k])} onChangeText={(x) => setV({ ...v, [k]: x })} ltr={o.ltr} required={o.required} error={tried && o.error ? L(o.msg ?? { en: 'Check this field', ar: 'تحقق من هذا الحقل' }) : undefined} />;
  return (
    <StorePage title={L({ en: 'Checkout', ar: 'إتمام الشراء' })} narrow>
      <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Your details', ar: 'بياناتك' })}</Text>
        {f('name', { en: 'Full name', ar: 'الاسم الكامل' }, { required: true, error: bad.name, msg: { en: 'Enter your name', ar: 'أدخل اسمك' } })}{f('email', { en: 'Email', ar: 'البريد الإلكتروني' }, { ltr: true, required: true, error: bad.email, msg: { en: 'Enter a valid email', ar: 'أدخل بريدًا صحيحًا' } })}{f('phone', { en: 'Mobile (optional)', ar: 'الجوال (اختياري)' }, { ltr: true, error: bad.phone, msg: { en: 'Enter a valid phone number', ar: 'أدخل رقم هاتف صحيحًا' } })}</Card>
      <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Delivery address', ar: 'عنوان التوصيل' })}</Text>
        {(saved.data ?? []).length ? <Select label={L({ en: 'Use a saved address', ar: 'استخدم عنوانًا محفوظًا' })} value="" placeholder={L({ en: '(choose)', ar: '(اختر)' })} onChange={(id) => { const a = (saved.data ?? []).find((x) => x.id === id); if (a) { cart.setEmirate(a.emirate as Emirate); setV((x) => ({ ...x, area: a.area, line1: a.line1, phone: a.phone || x.phone })); } }} options={(saved.data ?? []).map((a) => ({ value: a.id, label: `${a.label || a.line1}` }))} /> : null}
        <Select label={L({ en: 'Emirate', ar: 'الإمارة' })} value={cart.emirate} onChange={(e) => cart.setEmirate(e as Emirate)} options={EMIRATES.map((e) => ({ value: e, label: L(EMIRATE_LABEL[e]) }))} />
        {f('area', { en: 'Area', ar: 'المنطقة' })}{f('line1', { en: 'Street, building, flat', ar: 'الشارع والمبنى والشقة' }, { required: true, error: bad.line1, msg: { en: 'Enter your address', ar: 'أدخل عنوانك' } })}</Card>
      {offersExpress || offersCod ? <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Delivery and payment', ar: 'التوصيل والدفع' })}</Text>
        {offersExpress ? <Select label={L({ en: 'Delivery speed', ar: 'سرعة التوصيل' })} value={cart.method ?? 'standard'} onChange={(m) => cart.setMethod(m as 'standard' | 'express')} options={[{ value: 'standard', label: L({ en: 'Standard', ar: 'عادي' }) }, { value: 'express', label: `${L({ en: 'Express (next working day)', ar: 'سريع (خلال يوم عمل)' })} +${fm((zone?.express_extra_fils ?? 0))}` }]} /> : null}
        {offersCod ? <Select label={L({ en: 'How you pay', ar: 'طريقة الدفع' })} value={cart.cod ? 'cod' : 'online'} onChange={(m) => cart.setCod(m === 'cod')} options={[{ value: 'online', label: L({ en: 'Online, on the secure payment page', ar: 'عبر الإنترنت في صفحة الدفع الآمنة' }) }, { value: 'cod', label: `${L({ en: 'Cash on delivery', ar: 'الدفع عند الاستلام' })} +${fm(zone?.cod_fee_fils ?? 0)}` }]} /> : null}</Card> : null}
      <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Order summary', ar: 'ملخص الطلب' })}</Text>{q ? <Totals q={q} /> : problem ? <Banner tone="warning" body={L(PROBLEM[problem] ?? { en: 'Check your cart.', ar: 'تحقق من سلتك.' })} /> : <Skeleton height={80} />}
        <Checkbox label={L({ en: 'Send me offers by email (optional)', ar: 'أرسلوا لي العروض بالبريد (اختياري)' })} checked={v.consent} onChange={(x) => setV({ ...v, consent: x })} /></Card>
      {err ? <Banner tone="danger" body={err} /> : null}
      {cart.cod ? <Banner tone="info" body={L({ en: 'Pay in cash when your order arrives. We confirm the order now and keep the items for you.', ar: 'ادفع نقدًا عند وصول طلبك. نؤكد الطلب الآن ونحجز المنتجات لك.' })} /> : <Banner tone="info" body={L({ en: 'You pay on the payment provider\'s secure page next. We never see or store your card number.', ar: 'ستدفع في صفحة مزود الدفع الآمنة. لا نرى رقم بطاقتك ولا نحفظه.' })} />}
      <Button label={cart.cod ? L({ en: 'Place order (pay on delivery)', ar: 'تأكيد الطلب (الدفع عند الاستلام)' }) : L({ en: 'Continue to secure payment', ar: 'المتابعة إلى الدفع الآمن' })} full loading={busy} disabled={!q} onPress={go} testID="place-order" />
    </StorePage>
  );
}

// ---------------------------------------------------------------- the payment provider's hosted page (fake, for the demo)
export function HostedPay() {
  const { ref } = useLocalSearchParams<{ ref: string }>(); const { L, money: fm } = useI18n(); const router = useRouter(); const { c } = useTheme();
  const info = useLoad(() => shop.hostedPay(ref), [ref]); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [fail, setFail] = useState(false);
  const run = async (result: 'succeeded' | 'failed') => { setBusy(true); setErr(null); try { await shop.simulateProvider(ref, result); if (result === 'succeeded') { const last = (() => { try { return JSON.parse(sessionStorage.getItem('bs:lastorder') ?? 'null') as { number: string; email: string } | null; } catch { return null; } })(); router.replace((last ? `/store/order?number=${last.number}&email=${encodeURIComponent(last.email)}` : '/store/order') as never); } else setFail(true); } catch { setErr(L({ en: 'The payment could not be recorded. Try again.', ar: 'تعذر تسجيل الدفع. حاول مرة أخرى.' })); } finally { setBusy(false); } };
  useEffect(() => { if (Platform.OS === 'web') document.title = 'Payment (demo provider)'; }, []);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c['surface-2'] }} contentContainerStyle={{ alignItems: 'center', padding: 20 }}>
      <View style={{ width: '100%', maxWidth: 460, gap: 16 }}>
        <Banner tone="warning" title={L({ en: 'Demo payment provider', ar: 'مزود دفع تجريبي' })} body={L({ en: 'This page stands in for a real provider\'s hosted payment page. Nothing is charged and no card details are asked for.', ar: 'تحل هذه الصفحة محل صفحة الدفع الخاصة بمزود حقيقي. لا يُخصم أي مبلغ ولا تُطلب بيانات بطاقة.' })} />
        <Text variant="h1" level={1}>{L({ en: 'Pay for your order', ar: 'ادفع لطلبك' })}</Text>
        {info.data ? <Card style={{ gap: 6 }}><Text tone="text-muted">{info.data.store_name} · {info.data.number}</Text><Text variant="display"><Text style={{ writingDirection: 'ltr' }}>{fm(info.data.amount_fils)}</Text></Text>
          {info.data.status === 'succeeded' ? <Banner tone="success" body={L({ en: 'This payment is already complete.', ar: 'اكتمل هذا الدفع بالفعل.' })} /> : null}</Card> : info.error ? <Banner tone="danger" body={L({ en: 'We could not find this payment.', ar: 'تعذر العثور على هذا الدفع.' })} /> : <Skeleton height={80} />}
        {err ? <Banner tone="danger" body={err} /> : null}{fail ? <Banner tone="danger" title={L({ en: 'Payment failed', ar: 'فشل الدفع' })} body={L({ en: 'Your order is kept for a short time so you can try again.', ar: 'نحتفظ بطلبك لوقت قصير لتحاول مرة أخرى.' })} /> : null}
        <Button label={L({ en: 'Pay (demo, no money moves)', ar: 'ادفع (تجريبي، لا أموال)' })} full loading={busy} disabled={!info.data || info.data.status === 'succeeded'} onPress={() => void run('succeeded')} testID="pay-ok" />
        <Button label={L({ en: 'Simulate a failed payment', ar: 'محاكاة فشل الدفع' })} variant="secondary" full disabled={!info.data || busy || info.data.status === 'succeeded'} onPress={() => void run('failed')} testID="pay-fail" />
      </View>
    </ScrollView>
  );
}

// ---------------------------------------------------------------- order status for the shopper
const STEPS: { s: string; l: Pair }[] = [{ s: 'pending_payment', l: { en: 'Waiting for payment', ar: 'بانتظار الدفع' } }, { s: 'paid', l: { en: 'Paid', ar: 'مدفوع' } }, { s: 'packed', l: { en: 'Packed', ar: 'تم التجهيز' } }, { s: 'shipped', l: { en: 'Shipped', ar: 'تم الشحن' } }, { s: 'delivered', l: { en: 'Delivered', ar: 'تم التسليم' } }];
export function StoreOrder() {
  const params = useLocalSearchParams<{ number?: string; email?: string }>(); const { L, locale } = useI18n(); const errText = useErrorText();
  const [num, setNum] = useState(params.number ?? ''); const [email, setEmail] = useState(params.email ?? ''); const [order, setOrder] = useState<Awaited<ReturnType<typeof shop.lookup>> | null>(null); const [err, setErr] = useState<string | null>(null);
  const find = useCallback(async (n: string, e: string) => { setErr(null); try { setOrder(await shop.lookup(SHOP_SLUG, n.trim(), e)); } catch (x) { setOrder(null); setErr((x as { code?: string }).code === 'NOT_FOUND' ? L({ en: 'No order matches that number and email.', ar: 'لا يوجد طلب بهذا الرقم والبريد.' }) : errText(x)); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (params.number && params.email) void find(params.number, params.email); }, [params.number, params.email, find]);
  const idx = order ? STEPS.findIndex((x) => x.s === order.status) : -1;
  return (
    <StorePage title={order ? `${L({ en: 'Order', ar: 'الطلب' })} ${order.number}` : L({ en: 'Track an order', ar: 'تتبع طلب' })} narrow>
      {order?.payment_status === 'paid' && order.status === 'paid' ? <Banner tone="success" title={L({ en: 'Thank you, your payment is confirmed', ar: 'شكرًا لك، تم تأكيد الدفع' })} body={L({ en: 'We will pack your order and update this page.', ar: 'سنجهز طلبك ونحدّث هذه الصفحة.' })} /> : null}
      {order?.payment_status === 'cod_pending' ? <Banner tone="success" title={L({ en: 'Thank you, your order is confirmed', ar: 'شكرًا لك، تم تأكيد طلبك' })} body={L({ en: 'You pay in cash when it arrives.', ar: 'ستدفع نقدًا عند وصوله.' })} /> : null}
      {order ? <>
        <Card style={{ gap: 8 }}><Text variant="h3" level={2}>{L({ en: 'Status', ar: 'الحالة' })}</Text>
          {order.status === 'cancelled' || order.status === 'refunded' ? <Badge tone="danger" label={order.status === 'cancelled' ? L({ en: 'Cancelled', ar: 'ملغي' }) : L({ en: 'Refunded', ar: 'تم الاسترداد' })} /> : <View role="list" style={{ gap: 4 }}>{STEPS.map((s, i) => <View key={s.s} role="listitem"><Text weight={i === idx ? '600' : '400'} tone={i <= idx ? 'text' : 'text-muted'}>{i < idx ? '✓ ' : i === idx ? '● ' : '○ '}{L(s.l)}</Text></View>)}</View>}
          {order.payment_status === 'failed' ? <Banner tone="warning" body={L({ en: 'The payment did not go through.', ar: 'لم تتم عملية الدفع.' })} /> : null}
          {order.tracking ? <Text>{L({ en: 'Tracking', ar: 'التتبع' })}: <Text style={{ writingDirection: 'ltr' }} weight="600">{order.tracking.carrier} {order.tracking.tracking}</Text></Text> : null}</Card>
        <Card style={{ gap: 6 }}>{order.lines.map((l, i) => <HRow key={i} justify="space-between"><Text>{l.qty} × {locale === 'ar' && l.name_ar ? l.name_ar : l.name_en}</Text><Amount fils={l.line_net_fils} /></HRow>)}
          <HRow justify="space-between"><Text tone="text-muted">{L({ en: 'Delivery', ar: 'التوصيل' })}</Text><Amount fils={order.shipping_fils} /></HRow>{order.discount_fils ? <HRow justify="space-between"><Text tone="text-muted">{L({ en: 'Discount', ar: 'الخصم' })}</Text><Amount fils={-order.discount_fils} /></HRow> : null}
          <HRow justify="space-between"><Text tone="text-muted">{L({ en: 'VAT (5%)', ar: 'الضريبة (5%)' })}</Text><Amount fils={order.vat_fils} /></HRow><HRow justify="space-between"><Text variant="h3" level={2}>{L({ en: 'Total', ar: 'الإجمالي' })}</Text><Amount fils={order.total_fils} variant="h3" /></HRow></Card>
      </> : <Card style={{ gap: 10 }}><TextField label={L({ en: 'Order number', ar: 'رقم الطلب' })} value={num} onChangeText={setNum} ltr /><TextField label={L({ en: 'Email used for the order', ar: 'البريد المستخدم للطلب' })} value={email} onChangeText={setEmail} ltr />{err ? <Banner tone="danger" body={err} /> : null}<Button label={L({ en: 'Find my order', ar: 'ابحث عن طلبي' })} onPress={() => void find(num, email)} disabled={!num.trim() || !email.trim()} testID="find-order" /></Card>}
    </StorePage>
  );
}
void money; void Stack;
