import { useState } from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import { EMIRATES, EMIRATE_LABEL, stockState, type Emirate, type Promo, type Zone } from '@/core/commerce';
import { filsToInput, parseAmount } from '@/core/money';
import { shop, type InventoryRow, type ShopProduct } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Amount, Badge, Banner, BarChart, Button, Card, Checkbox, DataTable, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Attachments } from '../Attachments';
import { download, Page, useErrorText, useLoad } from '../common';
import { inventoryCsv, planStockImport } from '@/core/inventoryCsv';
import { Ltr } from '../hr/Hr1';
import { SHOP_SLUG } from './Store';

const PSTATUS: Record<string, { l: Pair; tone: 'neutral' | 'success' | 'warning' }> = { draft: { l: { en: 'Draft', ar: 'مسودة' }, tone: 'neutral' }, active: { l: { en: 'On sale', ar: 'معروض للبيع' }, tone: 'success' }, archived: { l: { en: 'Archived', ar: 'مؤرشف' }, tone: 'warning' } };

// ---------------------------------------------------------------- products
interface VForm { id?: string; sku: string; price: string; compare: string; cost: string; option: string; active: boolean; weight?: string }
export function Products() {
  const { L, locale, money } = useI18n(); const me = useLoad(() => shop.me(), []); const list = useLoad(() => shop.products(), []); const cats = useLoad(() => shop.categories().catch(() => []), []); const [edit, setEdit] = useState<ShopProduct | 'new' | null>(null); const [catDlg, setCatDlg] = useState(false); const [q, setQ] = useState('');
  if (list.error === 'FORBIDDEN') return <Page title={L({ en: 'Products', ar: 'المنتجات' })}><DeniedState /></Page>;
  const rows = (list.data ?? []).filter((p) => `${p.name_en} ${p.name_ar} ${p.variants.map((v) => v.sku).join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  const cat = (id: string | null) => { const c = cats.data?.find((x) => x.id === id); return c ? (locale === 'ar' && c.name_ar ? c.name_ar : c.name_en) : '–'; };
  return (
    <Page title={L({ en: 'Products', ar: 'المنتجات' })} actions={me.data?.canEditCatalog ? <><Button variant="secondary" label={L({ en: 'Categories', ar: 'الفئات' })} onPress={() => setCatDlg(true)} /><Button label={L({ en: 'New product', ar: 'منتج جديد' })} onPress={() => setEdit('new')} testID="new-product" /></> : undefined}>
      <Card><TextField label={L({ en: 'Search by name or SKU', ar: 'بحث بالاسم أو الرمز' })} value={q} onChangeText={setQ} /></Card>
      <DataTable caption={L({ en: 'Products', ar: 'المنتجات' })} rows={rows} rowKey={(p) => p.id} loading={list.loading} onRowPress={setEdit} rowLabel={(p) => `${L({ en: 'Edit', ar: 'تعديل' })} ${p.name_en}`} columns={[
        { key: 'n', label: L({ en: 'Product', ar: 'المنتج' }), primary: true, render: (p) => <View><Text weight="600" tone="accent">{locale === 'ar' && p.name_ar ? p.name_ar : p.name_en}</Text><Text variant="caption" tone="text-muted">{p.variants.map((v) => v.sku).join(', ')}</Text></View>, sort: (p) => p.name_en },
        { key: 'c', label: L({ en: 'Category', ar: 'الفئة' }), hideOnPhone: true, render: (p) => <Text>{cat(p.category_id)}</Text> },
        { key: 'p', label: L({ en: 'Price (excl. VAT)', ar: 'السعر (بدون ضريبة)' }), align: 'end', render: (p) => <Amount fils={Math.min(...p.variants.filter((v) => v.active).map((v) => v.price_fils))} />, sort: (p) => Math.min(...p.variants.map((v) => v.price_fils)) },
        { key: 'a', label: L({ en: 'In stock', ar: 'المتوفر' }), align: 'end', hideOnPhone: true, render: (p) => <Ltr>{p.variants.reduce((s, v) => s + v.available, 0)}</Ltr> },
        { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (p) => <Badge tone={PSTATUS[p.status]!.tone} label={L(PSTATUS[p.status]!.l)} /> }]} />
      {edit ? <ProductDialog product={edit === 'new' ? null : edit} canCost={!!me.data?.canCost} canEdit={!!me.data?.canEditCatalog} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} /> : null}
      {catDlg ? <CategoryDialog onClose={() => { setCatDlg(false); cats.reload(); }} /> : null}
      <Text variant="caption" tone="text-muted">{L({ en: 'Prices exclude the 5% VAT; VAT is added at checkout. The first image you attach to a product (PNG, JPEG or WebP) is its photo in the shop; other files stay private.', ar: 'الأسعار بدون ضريبة 5% وتُضاف عند الدفع. أول صورة ترفقها بالمنتج (PNG أو JPEG أو WebP) تصبح صورته في المتجر؛ وتبقى الملفات الأخرى خاصة.' })}</Text>
    </Page>
  );
}
function ProductDialog({ product, canCost, canEdit, onClose, onSaved }: { product: ShopProduct | null; canCost: boolean; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const { L, locale } = useI18n(); const errText = useErrorText(); const cats = useLoad(() => shop.categories().catch(() => []), []); const [err, setErr] = useState<string | null>(null);
  const [v, setV] = useState({ name_en: product?.name_en ?? '', name_ar: product?.name_ar ?? '', description_en: product?.description_en ?? '', description_ar: product?.description_ar ?? '', category_id: product?.category_id ?? '', tags: (product?.tags ?? []).join(', '), tax_class: product?.tax_class ?? 'standard', status: product?.status ?? 'draft' });
  const [vars, setVars] = useState<VForm[]>(() => (product?.variants.length ? product.variants.filter((x) => x.active).map((x) => ({ id: x.id, sku: x.sku, price: filsToInput(x.price_fils), compare: x.compare_at_fils ? filsToInput(x.compare_at_fils) : '', cost: x.cost_fils != null ? filsToInput(x.cost_fils) : '', option: Object.values(x.options).join(' / '), active: x.active, weight: x.weight_g ? String(x.weight_g) : '' })) : [{ sku: '', price: '', compare: '', cost: '', option: '', active: true }]));
  const set = (k: keyof typeof v) => (x: string) => setV((o) => ({ ...o, [k]: x })); const setVar = (i: number, p: Partial<VForm>) => setVars((x) => x.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const bad = vars.some((x) => !x.sku.trim() || !parseAmount(x.price) || (x.compare && !parseAmount(x.compare)) || (x.cost && canCost && parseAmount(x.cost) === null)) || !v.name_en.trim();
  const save = async () => { setErr(null); try { await shop.saveProduct(product?.id ?? null, { name_en: v.name_en, name_ar: v.name_ar, description_en: v.description_en, description_ar: v.description_ar, category_id: v.category_id || null, tags: v.tags.split(',').map((t) => t.trim()).filter(Boolean), tax_class: v.tax_class as 'standard' | 'zero', status: v.status as 'draft' | 'active' | 'archived',
    variants: vars.map((x) => ({ id: x.id, sku: x.sku, price_fils: parseAmount(x.price)!, compare_at_fils: x.compare ? parseAmount(x.compare) : null, ...(canCost ? { cost_fils: x.cost ? parseAmount(x.cost) : null } : {}), options: (x.option ? { option: x.option } : {}) as Record<string, string>, active: true, weight_g: x.weight ? Number(x.weight) : 0 })) }, product?.version); onSaved(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={product ? product.name_en : L({ en: 'New product', ar: 'منتج جديد' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} />{canEdit ? <Button label={L({ en: 'Save product', ar: 'حفظ المنتج' })} onPress={save} disabled={bad} testID="save-product" /> : null}</>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flexBasis: 240, flexGrow: 1 }}><TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={v.name_en} onChangeText={set('name_en')} required readOnly={!canEdit} /></View><View style={{ flexBasis: 240, flexGrow: 1 }}><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={v.name_ar} onChangeText={set('name_ar')} readOnly={!canEdit} /></View>
        <View style={{ flexBasis: '100%' }}><TextField label={L({ en: 'Description (English)', ar: 'الوصف (إنجليزي)' })} value={v.description_en} onChangeText={set('description_en')} multiline readOnly={!canEdit} /></View><View style={{ flexBasis: '100%' }}><TextField label={L({ en: 'Description (Arabic)', ar: 'الوصف (عربي)' })} value={v.description_ar} onChangeText={set('description_ar')} multiline readOnly={!canEdit} /></View>
        <View style={{ flexBasis: 220, flexGrow: 1 }}><Select label={L({ en: 'Category', ar: 'الفئة' })} value={v.category_id} onChange={set('category_id')} disabled={!canEdit} placeholder={L({ en: '(none)', ar: '(بدون)' })} options={(cats.data ?? []).map((c) => ({ value: c.id, label: locale === 'ar' && c.name_ar ? c.name_ar : c.name_en }))} /></View>
        <View style={{ flexBasis: 220, flexGrow: 1 }}><TextField label={L({ en: 'Tags (comma separated)', ar: 'وسوم (مفصولة بفواصل)' })} value={v.tags} onChangeText={set('tags')} readOnly={!canEdit} /></View>
        <View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'VAT', ar: 'الضريبة' })} value={v.tax_class} onChange={set('tax_class')} disabled={!canEdit} options={[{ value: 'standard', label: L({ en: '5% standard', ar: '5% قياسية' }) }, { value: 'zero', label: L({ en: '0% zero rated (check with your accountant)', ar: '0% صفرية (راجع محاسبك)' }) }]} /></View>
        <View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'Status', ar: 'الحالة' })} value={v.status} onChange={set('status')} disabled={!canEdit} options={Object.entries(PSTATUS).map(([k, x]) => ({ value: k, label: L(x.l) }))} /></View>
      </View>
      <Text variant="h3" level={2}>{L({ en: 'Variants (size, colour…)', ar: 'المتغيرات (المقاس واللون…)' })}</Text>
      {vars.map((x, i) => <View key={i} role="group" aria-label={`${L({ en: 'Variant', ar: 'متغير' })} ${i + 1}`} style={{ gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(120,130,150,0.25)' }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <View style={{ flexBasis: 140, flexGrow: 1 }}><TextField label={`SKU ${i + 1}`} value={x.sku} onChangeText={(t) => setVar(i, { sku: t })} ltr readOnly={!canEdit} /></View><View style={{ flexBasis: 140, flexGrow: 1 }}><TextField label={`${L({ en: 'Option', ar: 'الخيار' })} ${i + 1}`} value={x.option} onChangeText={(t) => setVar(i, { option: t })} readOnly={!canEdit} /></View>
          <View style={{ flexBasis: 120 }}><TextField label={`${L({ en: 'Price (AED)', ar: 'السعر (درهم)' })} ${i + 1}`} value={x.price} onChangeText={(t) => setVar(i, { price: t })} ltr inputMode="decimal" readOnly={!canEdit} /></View>
          <View style={{ flexBasis: 120 }}><TextField label={`${L({ en: 'Was (AED)', ar: 'كان (درهم)' })} ${i + 1}`} value={x.compare} onChangeText={(t) => setVar(i, { compare: t })} ltr inputMode="decimal" readOnly={!canEdit} /></View>
          <View style={{ flexBasis: 120 }}><TextField label={`${L({ en: 'Weight (g)', ar: 'الوزن (جرام)' })} ${i + 1}`} value={x.weight ?? ''} onChangeText={(t) => setVar(i, { weight: t })} ltr inputMode="numeric" readOnly={!canEdit} /></View>
          {canCost ? <View style={{ flexBasis: 120 }}><TextField label={`${L({ en: 'Cost (AED)', ar: 'التكلفة (درهم)' })} ${i + 1}`} value={x.cost} onChangeText={(t) => setVar(i, { cost: t })} ltr inputMode="decimal" readOnly={!canEdit} /></View> : null}</View>
        {canEdit && vars.length > 1 ? <HRow><Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove variant', ar: 'حذف المتغير' })} ${i + 1}`} onPress={() => setVars(vars.filter((_, k) => k !== i))} /></HRow> : null}</View>)}
      {canEdit ? <Button size="sm" variant="secondary" label={L({ en: 'Add a variant', ar: 'إضافة متغير' })} onPress={() => setVars([...vars, { sku: '', price: '', compare: '', cost: '', option: '', active: true }])} /> : null}
      {!canCost ? <Text variant="caption" tone="text-muted">{L({ en: 'Cost prices are hidden from your role.', ar: 'أسعار التكلفة مخفية عن دورك.' })}</Text> : null}
    {product ? <Attachments parent="shop_product" id={product.id} canAdd={canEdit} /> : null}
    </Dialog>
  );
}
function CategoryDialog({ onClose }: { onClose: () => void }) {
  const { L, locale } = useI18n(); const errText = useErrorText(); const cats = useLoad(() => shop.categories(), []); const [en, setEn] = useState(''); const [ar, setAr] = useState(''); const [parent, setParent] = useState(''); const [err, setErr] = useState<string | null>(null);
  const add = async () => { setErr(null); try { await shop.saveCategory(null, { name_en: en, name_ar: ar, parent_id: parent || null }); setEn(''); setAr(''); cats.reload(); } catch (e) { setErr(errText(e)); } };
  return <Dialog title={L({ en: 'Categories', ar: 'الفئات' })} onClose={onClose} footer={<Button label={L({ en: 'Done', ar: 'تم' })} onPress={onClose} />}>
    {err ? <Banner tone="danger" body={err} /> : null}{(cats.data ?? []).map((c) => <Text key={c.id} style={{ paddingStart: c.parent_id ? 16 : 0 }}>{c.parent_id ? '↳ ' : ''}{locale === 'ar' && c.name_ar ? c.name_ar : c.name_en}</Text>)}
    <TextField label={L({ en: 'New category (English)', ar: 'فئة جديدة (إنجليزي)' })} value={en} onChangeText={setEn} /><TextField label={L({ en: 'New category (Arabic)', ar: 'فئة جديدة (عربي)' })} value={ar} onChangeText={setAr} />
    <Select label={L({ en: 'Inside', ar: 'داخل' })} value={parent} onChange={setParent} placeholder={L({ en: '(top level)', ar: '(المستوى الأعلى)' })} options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name_en }))} /><Button variant="secondary" label={L({ en: 'Add category', ar: 'إضافة فئة' })} onPress={add} disabled={!en.trim()} /></Dialog>;
}

// ---------------------------------------------------------------- inventory
export function Inventory() {
  const { L, dateTime } = useI18n(); const me = useLoad(() => shop.me(), []); const inv = useLoad(() => shop.inventory(), []); const [sel, setSel] = useState<InventoryRow | null>(null); const [imp, setImp] = useState(false);
  if (inv.error === 'FORBIDDEN') return <Page title={L({ en: 'Inventory', ar: 'المخزون' })}><DeniedState /></Page>;
  void dateTime;
  return (
    <Page title={L({ en: 'Inventory', ar: 'المخزون' })} actions={<><Button variant="secondary" label={L({ en: 'Export CSV', ar: 'تصدير CSV' })} onPress={() => download('inventory.csv', inventoryCsv(inv.data ?? []))} testID="inv-export" />{me.data?.canInventory ? <Button variant="secondary" label={L({ en: 'Import a count sheet', ar: 'استيراد ورقة جرد' })} onPress={() => setImp(true)} testID="inv-import" /> : null}</>}>
      <Banner tone="info" body={L({ en: 'Stock is held (reserved) while a customer is paying and taken only when the payment is confirmed. If they do not pay in time, it goes back on the shelf.', ar: 'يُحجز المخزون أثناء دفع العميل ولا يُخصم إلا بعد تأكيد الدفع. وإن لم يدفع في الوقت المحدد يعود إلى الرف.' })} />
      <DataTable caption={L({ en: 'Stock levels', ar: 'مستويات المخزون' })} rows={inv.data ?? []} rowKey={(r) => r.variant_id} loading={inv.loading} onRowPress={me.data?.canInventory ? setSel : undefined} rowLabel={(r) => `${L({ en: 'Adjust stock for', ar: 'تعديل مخزون' })} ${r.sku}`} columns={[
        { key: 's', label: 'SKU', primary: true, render: (r) => <View><Text weight="600" tone="accent"><Ltr>{r.sku}</Ltr></Text><Text variant="caption" tone="text-muted">{r.product}</Text></View>, sort: (r) => r.sku },
        { key: 'h', label: L({ en: 'On hand', ar: 'في المخزن' }), align: 'end', render: (r) => <Ltr>{r.on_hand}</Ltr>, sort: (r) => r.on_hand }, { key: 'r', label: L({ en: 'Reserved', ar: 'محجوز' }), align: 'end', hideOnPhone: true, render: (r) => <Ltr>{r.reserved}</Ltr> },
        { key: 'a', label: L({ en: 'Available', ar: 'المتاح' }), align: 'end', render: (r) => <Ltr weight="600">{r.on_hand - r.reserved}</Ltr>, sort: (r) => r.on_hand - r.reserved },
        { key: 'st', label: L({ en: 'State', ar: 'الحالة' }), render: (r) => { const s = stockState(r.on_hand - r.reserved, r.low_stock_at); return s === 'out' ? <Badge tone="danger" label={L({ en: 'Out of stock', ar: 'نفد' })} /> : s === 'low' ? <Badge tone="warning" label={L({ en: 'Low', ar: 'منخفض' })} /> : <Badge tone="success" label="OK" />; } }]} />
      {imp ? <ImportStock rows={inv.data ?? []} onClose={() => setImp(false)} onDone={() => { setImp(false); inv.reload(); }} /> : null}
      {sel ? <StockDialog row={sel} onClose={() => setSel(null)} onDone={() => { setSel(null); inv.reload(); }} /> : null}
    </Page>
  );
}
function StockDialog({ row, onClose, onDone }: { row: InventoryRow; onClose: () => void; onDone: () => void }) {
  const { L, dateTime } = useI18n(); const errText = useErrorText(); const moves = useLoad(() => shop.stockMoves(row.variant_id), [row.variant_id]); const [kind, setKind] = useState<'receive' | 'adjust'>('receive'); const [qty, setQty] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null);
  const n = Math.trunc(Number(qty)); const go = async () => { setErr(null); try { await shop.adjustStock(row.variant_id, kind === 'adjust' ? n : Math.abs(n), kind, note); onDone(); } catch (e) { setErr(errText(e)); } };
  return <Dialog title={`${row.sku} · ${row.product}`} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={go} disabled={!n || (kind === 'adjust' && !note.trim())} testID="stock-save" /></>}>
    {err ? <Banner tone="danger" body={err} /> : null}<Text>{L({ en: 'On hand', ar: 'في المخزن' })}: <Ltr weight="600">{row.on_hand}</Ltr> · {L({ en: 'reserved', ar: 'محجوز' })}: <Ltr>{row.reserved}</Ltr></Text>
    <Select label={L({ en: 'What happened', ar: 'ماذا حدث' })} value={kind} onChange={(v) => setKind(v as 'receive' | 'adjust')} options={[{ value: 'receive', label: L({ en: 'Received new stock', ar: 'استلام مخزون جديد' }) }, { value: 'adjust', label: L({ en: 'Correction (count, damage, loss)', ar: 'تصحيح (جرد أو تلف أو فقدان)' }) }]} />
    <TextField label={kind === 'receive' ? L({ en: 'Quantity received', ar: 'الكمية المستلمة' }) : L({ en: 'Change (use a minus to remove)', ar: 'التغيير (استخدم ناقص للإزالة)' })} value={qty} onChangeText={setQty} ltr inputMode="numeric" testID="stock-qty" /><TextField label={kind === 'adjust' ? L({ en: 'Reason (required)', ar: 'السبب (مطلوب)' }) : L({ en: 'Note (optional)', ar: 'ملاحظة (اختياري)' })} value={note} onChangeText={setNote} />
    <Text variant="h3" level={2}>{L({ en: 'Recent movements', ar: 'آخر الحركات' })}</Text>{(moves.data ?? []).slice(0, 8).map((m) => <HRow key={m.id} gap={3} wrap><Text tone="text-muted" style={{ minWidth: 150 }}>{dateTime(m.at)}</Text><Ltr weight="600">{m.delta > 0 ? `+${m.delta}` : m.delta}</Ltr><Text>{m.kind}</Text><Text tone="text-muted">{m.ref || m.note}</Text></HRow>)}</Dialog>;
}

// ---------------------------------------------------------------- promotions
export function Promotions() {
  const { L, money } = useI18n(); const list = useLoad(() => shop.promotions(), []); const [edit, setEdit] = useState<Promo | 'new' | null>(null);
  if (list.error === 'FORBIDDEN') return <Page title={L({ en: 'Promotions', ar: 'العروض' })}><DeniedState /></Page>;
  const desc = (p: Promo) => p.kind === 'bogo' ? `${L({ en: 'Buy', ar: 'اشترِ' })} ${p.buy_qty}, ${L({ en: 'get', ar: 'واحصل على' })} ${p.get_qty} ${L({ en: 'free', ar: 'مجانًا' })}` : p.kind === 'percent' ? `${p.value / 100}% ${L({ en: 'off', ar: 'خصم' })}` : p.kind === 'fixed' ? `${money(p.value)} ${L({ en: 'off', ar: 'خصم' })}` : L({ en: 'Free delivery', ar: 'توصيل مجاني' });
  return (
    <Page title={L({ en: 'Promotions', ar: 'العروض' })} actions={<Button label={L({ en: 'New code', ar: 'رمز جديد' })} onPress={() => setEdit('new')} testID="new-promo" />}>
      <DataTable caption={L({ en: 'Promotion codes', ar: 'رموز العروض' })} rows={list.data ?? []} rowKey={(p) => p.id} loading={list.loading} onRowPress={setEdit} rowLabel={(p) => `${L({ en: 'Edit', ar: 'تعديل' })} ${p.code ?? ''}`} columns={[
        { key: 'c', label: L({ en: 'Code', ar: 'الرمز' }), primary: true, render: (p) => <Text weight="600" tone="accent"><Ltr>{p.code}</Ltr></Text> }, { key: 'd', label: L({ en: 'Offer', ar: 'العرض' }), render: (p) => <Text>{desc(p)}</Text> },
        { key: 'm', label: L({ en: 'Minimum basket', ar: 'الحد الأدنى' }), align: 'end', hideOnPhone: true, render: (p) => (p.min_subtotal_fils ? <Amount fils={p.min_subtotal_fils} /> : <Text tone="text-muted">–</Text>) },
        { key: 'u', label: L({ en: 'Used', ar: 'استُخدم' }), align: 'end', render: (p) => <Ltr>{p.used_count}{p.usage_limit ? ` / ${p.usage_limit}` : ''}</Ltr> }, { key: 's', label: L({ en: 'Status', ar: 'الحالة' }), render: (p) => <Badge tone={p.active ? 'success' : 'neutral'} label={p.active ? L({ en: 'On', ar: 'مفعّل' }) : L({ en: 'Off', ar: 'متوقف' })} /> }]} />
      {edit ? <PromoDialog promo={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} /> : null}
    </Page>
  );
}
function PromoDialog({ promo, onClose, onSaved }: { promo: Promo | null; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [err, setErr] = useState<string | null>(null);
  const [v, setV] = useState({ code: promo?.code ?? '', kind: promo?.kind ?? 'percent', value: promo ? (promo.kind === 'percent' ? String(promo.value / 100) : promo.kind === 'fixed' ? filsToInput(promo.value) : '') : '', min: promo?.min_subtotal_fils ? filsToInput(promo.min_subtotal_fils) : '', limit: promo?.usage_limit ? String(promo.usage_limit) : '', per: promo?.per_customer_limit ? String(promo.per_customer_limit) : '', active: promo?.active ?? true, stack: promo?.stackable ?? false, buy: promo?.buy_qty ? String(promo.buy_qty) : '2', get: promo?.get_qty ? String(promo.get_qty) : '1', variant: promo?.variant_id ?? '' });
  const prods = useLoad(() => shop.products().catch(() => []), []);
  const save = async () => { setErr(null); try { const value = v.kind === 'percent' ? Math.round(Number(v.value) * 100) : v.kind === 'fixed' ? parseAmount(v.value) ?? 0 : 0; await shop.savePromotion(promo?.id ?? null, { code: v.code.trim(), kind: v.kind as Promo['kind'], value, min_subtotal_fils: v.min ? parseAmount(v.min) ?? 0 : 0, usage_limit: v.limit ? Number(v.limit) : null, per_customer_limit: v.per ? Number(v.per) : null, active: v.active, stackable: v.stack, ...(v.kind === 'bogo' ? { buy_qty: Number(v.buy), get_qty: Number(v.get), variant_id: v.variant || null } : {}) }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return <Dialog title={promo ? promo.code ?? '' : L({ en: 'New promotion code', ar: 'رمز عرض جديد' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={save} disabled={!v.code.trim()} testID="save-promo" /></>}>
    {err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Code (letters, digits, - and _)', ar: 'الرمز (حروف وأرقام و - و _)' })} value={v.code} onChangeText={(x) => setV({ ...v, code: x })} ltr required />
    <Select label={L({ en: 'Type', ar: 'النوع' })} value={v.kind} onChange={(x) => setV({ ...v, kind: x as Promo['kind'] })} options={[{ value: 'percent', label: L({ en: 'Percent off', ar: 'نسبة خصم' }) }, { value: 'fixed', label: L({ en: 'Amount off (AED)', ar: 'مبلغ خصم (درهم)' }) }, { value: 'bogo', label: L({ en: 'Buy some, get some free', ar: 'اشترِ واحصل على مجانًا' }) }, { value: 'free_shipping', label: L({ en: 'Free delivery', ar: 'توصيل مجاني' }) }]} />
    {v.kind === 'bogo' ? <>
      <Select label={L({ en: 'The item', ar: 'المنتج' })} value={v.variant} onChange={(x) => setV({ ...v, variant: x })} placeholder={L({ en: '(choose)', ar: '(اختر)' })} options={(prods.data ?? []).flatMap((p) => p.variants.filter((x) => x.active).map((x) => ({ value: x.id, label: `${x.sku} · ${p.name_en}` })))} />
      <HRow gap={3}><View style={{ flex: 1 }}><TextField label={L({ en: 'Buy', ar: 'اشترِ' })} value={v.buy} onChangeText={(x) => setV({ ...v, buy: x })} ltr inputMode="numeric" /></View><View style={{ flex: 1 }}><TextField label={L({ en: 'Get free', ar: 'احصل مجانًا' })} value={v.get} onChangeText={(x) => setV({ ...v, get: x })} ltr inputMode="numeric" /></View></HRow></> : null}
    {v.kind !== 'free_shipping' && v.kind !== 'bogo' ? <TextField label={v.kind === 'percent' ? L({ en: 'Percent (1 to 100)', ar: 'النسبة (1 إلى 100)' }) : L({ en: 'Amount (AED)', ar: 'المبلغ (درهم)' })} value={v.value} onChangeText={(x) => setV({ ...v, value: x })} ltr inputMode="decimal" /> : null}
    <TextField label={L({ en: 'Minimum basket (AED, optional)', ar: 'الحد الأدنى للسلة (درهم، اختياري)' })} value={v.min} onChangeText={(x) => setV({ ...v, min: x })} ltr inputMode="decimal" /><TextField label={L({ en: 'Total uses allowed (optional)', ar: 'عدد الاستخدامات المسموح (اختياري)' })} value={v.limit} onChangeText={(x) => setV({ ...v, limit: x })} ltr inputMode="numeric" /><TextField label={L({ en: 'Uses per customer (optional)', ar: 'الاستخدامات لكل عميل (اختياري)' })} value={v.per} onChangeText={(x) => setV({ ...v, per: x })} ltr inputMode="numeric" hint={L({ en: 'Counted by the customer\'s email, so one person cannot reuse a code.', ar: 'يُحتسب حسب بريد العميل فلا يعيد الشخص استخدام الرمز.' })} />
    <Checkbox label={L({ en: 'Can be used together with other codes', ar: 'يمكن استخدامه مع رموز أخرى' })} checked={v.stack} onChange={(x) => setV({ ...v, stack: x })} hint={L({ en: 'Shoppers can type several codes separated by commas. Codes apply in alphabetical order; every code must allow it.', ar: 'يمكن للمتسوق كتابة عدة رموز مفصولة بفواصل. تُطبَّق الرموز بالترتيب الأبجدي؛ ويجب أن يسمح بذلك كل رمز.' })} />
    <Checkbox label={L({ en: 'Active', ar: 'مفعّل' })} checked={v.active} onChange={(x) => setV({ ...v, active: x })} /></Dialog>;
}

// ---------------------------------------------------------------- shop settings and shipping zones
export function ShopSettings() {
  const { L, locale } = useI18n(); const errText = useErrorText(); const me = useLoad(() => shop.me(), []); const set = useLoad(() => shop.settings(), []); const zones = useLoad(() => shop.zones(), []); const [edit, setEdit] = useState<Zone | 'new' | null>(null); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ store_name: string; slug: string; minutes: string } | null>(null);
  if (set.error === 'FORBIDDEN') return <Page title={L({ en: 'Shop settings', ar: 'إعدادات المتجر' })}><DeniedState /></Page>;
  const d = draft ?? (set.data ? { store_name: set.data.store_name, slug: set.data.slug, minutes: String(set.data.reservation_minutes) } : null); const can = !!me.data?.canSettings;
  const act = async (f: () => Promise<unknown>, msg?: string) => { setErr(null); setOk(null); try { await f(); if (msg) setOk(msg); set.reload(); zones.reload(); setDraft(null); } catch (e) { setErr(errText(e)); } };
  return (
    <Page title={L({ en: 'Shop settings', ar: 'إعدادات المتجر' })}>
      {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={ok} /> : null}
      {set.data && d ? <Card style={{ gap: 10 }}>
        <HRow gap={2} wrap><Badge tone={set.data.enabled ? 'success' : 'warning'} label={set.data.enabled ? L({ en: 'Shop is open', ar: 'المتجر مفتوح' }) : L({ en: 'Shop is closed', ar: 'المتجر مغلق' })} />{set.data.enabled ? <Link href={'/store' as never}><Text tone="accent" weight="600">{L({ en: 'View the storefront', ar: 'عرض المتجر' })}</Text></Link> : null}</HRow>
        <TextField label={L({ en: 'Shop name', ar: 'اسم المتجر' })} value={d.store_name} onChangeText={(x) => setDraft({ ...d, store_name: x })} readOnly={!can} /><TextField label={L({ en: 'Web address name (letters, digits, dashes)', ar: 'اسم عنوان الويب (حروف وأرقام وشرطات)' })} value={d.slug} onChangeText={(x) => setDraft({ ...d, slug: x })} ltr readOnly={!can} />
        <TextField label={L({ en: 'Minutes stock is held while a customer pays', ar: 'دقائق حجز المخزون أثناء الدفع' })} value={d.minutes} onChangeText={(x) => setDraft({ ...d, minutes: x })} ltr inputMode="numeric" readOnly={!can} />
        {can ? <HRow gap={2} wrap><Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void act(() => shop.saveSettings({ store_name: d.store_name, slug: d.slug, reservation_minutes: Number(d.minutes) }), L({ en: 'Saved.', ar: 'تم الحفظ.' }))} disabled={!draft} testID="save-shop" />
          <Button variant="secondary" label={set.data.enabled ? L({ en: 'Close the shop', ar: 'إغلاق المتجر' }) : L({ en: 'Open the shop', ar: 'فتح المتجر' })} onPress={() => void act(() => shop.saveSettings({ enabled: !set.data!.enabled }))} testID="toggle-shop" />
          <Button variant="secondary" label={L({ en: 'Release expired reservations now', ar: 'تحرير الحجوزات المنتهية الآن' })} onPress={() => void act(async () => { const n = await shop.sweep(); setOk(`${n} ${L({ en: 'order(s) cancelled and stock released.', ar: 'طلب أُلغي وأُفرج عن المخزون.' })}`); })} /></HRow> : null}
        <Text variant="caption" tone="text-muted">{L({ en: 'Payments use a demo provider here. A real card provider (chosen and set up by you) replaces it; card details are only ever entered on its page.', ar: 'تستخدم المدفوعات هنا مزودًا تجريبيًا. يحل محله مزود بطاقات حقيقي (تختاره وتعدّه أنت) ولا تُدخل بيانات البطاقة إلا في صفحته.' })}</Text></Card> : null}
      <HRow justify="space-between" wrap><Text variant="h3" level={2}>{L({ en: 'UAE delivery zones', ar: 'مناطق التوصيل في الإمارات' })}</Text>{can ? <Button size="sm" label={L({ en: 'New zone', ar: 'منطقة جديدة' })} onPress={() => setEdit('new')} /> : null}</HRow>
      <DataTable caption={L({ en: 'Delivery zones', ar: 'مناطق التوصيل' })} rows={zones.data ?? []} rowKey={(z) => z.id} loading={zones.loading} onRowPress={can ? setEdit : undefined} rowLabel={(z) => `${L({ en: 'Edit zone', ar: 'تعديل المنطقة' })} ${z.name_en}`} columns={[
        { key: 'n', label: L({ en: 'Zone', ar: 'المنطقة' }), primary: true, render: (z) => <View><Text weight="600" tone="accent">{locale === 'ar' && z.name_ar ? z.name_ar : z.name_en}</Text><Text variant="caption" tone="text-muted">{z.emirates.map((e) => L(EMIRATE_LABEL[e])).join(', ')}</Text></View> },
        { key: 'r', label: L({ en: 'Delivery fee', ar: 'رسوم التوصيل' }), align: 'end', render: (z) => <Amount fils={z.rate_fils} /> }, { key: 'f', label: L({ en: 'Free over', ar: 'مجاني فوق' }), align: 'end', hideOnPhone: true, render: (z) => (z.free_over_fils ? <Amount fils={z.free_over_fils} /> : <Text tone="text-muted">–</Text>) },
        { key: 'e', label: L({ en: 'Days', ar: 'الأيام' }), hideOnPhone: true, render: (z) => <Ltr>{z.eta_min}–{z.eta_max}</Ltr> }, { key: 'a', label: L({ en: 'Status', ar: 'الحالة' }), render: (z) => <Badge tone={z.active ? 'success' : 'neutral'} label={z.active ? L({ en: 'On', ar: 'مفعّل' }) : L({ en: 'Off', ar: 'متوقف' })} /> }]} />
      {edit ? <ZoneDialog zone={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); zones.reload(); }} /> : null}
      <Text variant="caption" tone="text-muted">{L({ en: `Storefront address in this demo: /store (shop name "${SHOP_SLUG}"). Cash on delivery and weight-based rates are not built.`, ar: `عنوان المتجر في هذا العرض: /store (اسم المتجر "${SHOP_SLUG}"). الدفع عند الاستلام والأسعار حسب الوزن غير مبنية.` })}</Text>
    </Page>
  );
}
function ZoneDialog({ zone, onClose, onSaved }: { zone: Zone | null; onClose: () => void; onSaved: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [err, setErr] = useState<string | null>(null);
  const [v, setV] = useState({ en: zone?.name_en ?? '', ar: zone?.name_ar ?? '', em: new Set<Emirate>(zone?.emirates ?? []), rate: zone ? filsToInput(zone.rate_fils) : '', free: zone?.free_over_fils ? filsToInput(zone.free_over_fils) : '', min: String(zone?.eta_min ?? 1), max: String(zone?.eta_max ?? 3), active: zone?.active ?? true,
    tiers: (zone?.weight_tiers ?? []).map((t) => `${t.up_to_g} ${filsToInput(t.rate_fils)}`).join('\n'), express: zone?.express_extra_fils != null ? filsToInput(zone.express_extra_fils) : '', cod: zone?.cod_fee_fils != null ? filsToInput(zone.cod_fee_fils) : '', codMax: zone?.cod_max_fils ? filsToInput(zone.cod_max_fils) : '' });
  const save = async () => { setErr(null); try { await shop.saveZone(zone?.id ?? null, { name_en: v.en, name_ar: v.ar, emirates: [...v.em], rate_fils: parseAmount(v.rate) ?? -1, free_over_fils: v.free ? parseAmount(v.free) : null, eta_min: Number(v.min), eta_max: Number(v.max), active: v.active,
      weight_tiers: v.tiers.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [g, r] = l.split(/\s+/); return { up_to_g: Number(g), rate_fils: parseAmount(r ?? '') ?? -1 }; }), express_extra_fils: v.express ? parseAmount(v.express) : null, cod_fee_fils: v.cod ? parseAmount(v.cod) : null, cod_max_fils: v.codMax ? parseAmount(v.codMax) : null }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return <Dialog title={zone ? zone.name_en : L({ en: 'New delivery zone', ar: 'منطقة توصيل جديدة' })} onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save zone', ar: 'حفظ المنطقة' })} onPress={save} disabled={!v.en.trim() || !v.em.size || !v.rate} testID="save-zone" /></>}>
    {err ? <Banner tone="danger" body={err} /> : null}<TextField label={L({ en: 'Name (English)', ar: 'الاسم (إنجليزي)' })} value={v.en} onChangeText={(x) => setV({ ...v, en: x })} required /><TextField label={L({ en: 'Name (Arabic)', ar: 'الاسم (عربي)' })} value={v.ar} onChangeText={(x) => setV({ ...v, ar: x })} />
    <View role="group" aria-label={L({ en: 'Emirates in this zone', ar: 'الإمارات في هذه المنطقة' })} style={{ gap: 2 }}><Text variant="label">{L({ en: 'Emirates in this zone', ar: 'الإمارات في هذه المنطقة' })}</Text>{EMIRATES.map((e) => <Checkbox key={e} label={L(EMIRATE_LABEL[e])} checked={v.em.has(e)} onChange={(on) => { const n = new Set(v.em); if (on) n.add(e); else n.delete(e); setV({ ...v, em: n }); }} />)}</View>
    <TextField label={L({ en: 'Delivery fee (AED)', ar: 'رسوم التوصيل (درهم)' })} value={v.rate} onChangeText={(x) => setV({ ...v, rate: x })} ltr inputMode="decimal" /><TextField label={L({ en: 'Free delivery over (AED, optional)', ar: 'توصيل مجاني فوق (درهم، اختياري)' })} value={v.free} onChangeText={(x) => setV({ ...v, free: x })} ltr inputMode="decimal" />
    <TextField label={L({ en: 'Delivery fee by weight (optional)', ar: 'رسوم التوصيل حسب الوزن (اختياري)' })} value={v.tiers} onChangeText={(x) => setV({ ...v, tiers: x })} multiline ltr hint={L({ en: 'One line per step: the weight limit in grams, then the fee in AED, for example "1000 10.00". Baskets heavier than the last step pay the last fee. Items with no weight set use the delivery fee above.', ar: 'سطر لكل مرحلة: حد الوزن بالجرام ثم الرسوم بالدرهم، مثال "1000 10.00". السلة الأثقل من آخر مرحلة تدفع رسومها. المنتجات بلا وزن تستخدم رسوم التوصيل أعلاه.' })} />
    <TextField label={L({ en: 'Express delivery extra charge (AED, empty: not offered)', ar: 'رسوم إضافية للتوصيل السريع (درهم، فارغ: غير متاح)' })} value={v.express} onChangeText={(x) => setV({ ...v, express: x })} ltr inputMode="decimal" />
    <HRow gap={3}><View style={{ flex: 1 }}><TextField label={L({ en: 'Cash on delivery fee (AED, empty: not offered)', ar: 'رسوم الدفع عند الاستلام (درهم، فارغ: غير متاح)' })} value={v.cod} onChangeText={(x) => setV({ ...v, cod: x })} ltr inputMode="decimal" /></View><View style={{ flex: 1 }}><TextField label={L({ en: 'Cash on delivery up to (AED, optional)', ar: 'الدفع عند الاستلام حتى (درهم، اختياري)' })} value={v.codMax} onChangeText={(x) => setV({ ...v, codMax: x })} ltr inputMode="decimal" /></View></HRow>
    <HRow gap={3}><View style={{ flex: 1 }}><TextField label={L({ en: 'Fastest (days)', ar: 'الأسرع (أيام)' })} value={v.min} onChangeText={(x) => setV({ ...v, min: x })} ltr inputMode="numeric" /></View><View style={{ flex: 1 }}><TextField label={L({ en: 'Slowest (days)', ar: 'الأبطأ (أيام)' })} value={v.max} onChangeText={(x) => setV({ ...v, max: x })} ltr inputMode="numeric" /></View></HRow>
    <Checkbox label={L({ en: 'Active', ar: 'مفعّلة' })} checked={v.active} onChange={(x) => setV({ ...v, active: x })} /></Dialog>;
}

// ---------------------------------------------------------------- reports
export function ShopReports() {
  const { L, money } = useI18n(); const today = new Date().toISOString().slice(0, 10); const [from, setFrom] = useState(new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10)); const [to, setTo] = useState(today);
  const r = useLoad(() => shop.report(from, to), [from, to]);
  if (r.error === 'FORBIDDEN') return <Page title={L({ en: 'Shop reports', ar: 'تقارير المتجر' })}><DeniedState /></Page>;
  const d = r.data;
  return (
    <Page title={L({ en: 'Shop reports', ar: 'تقارير المتجر' })}>
      <Card><HRow gap={3} wrap><View style={{ flexBasis: 170 }}><TextField label={L({ en: 'From', ar: 'من' })} value={from} onChangeText={setFrom} ltr hint="YYYY-MM-DD" /></View><View style={{ flexBasis: 170 }}><TextField label={L({ en: 'To', ar: 'إلى' })} value={to} onChangeText={setTo} ltr hint="YYYY-MM-DD" /></View></HRow></Card>
      {r.error === 'INVALID_INPUT' ? <Banner tone="warning" body={L({ en: 'Check the dates: the end must be after the start, within 400 days.', ar: 'تحقق من التواريخ: يجب أن تكون النهاية بعد البداية وخلال 400 يوم.' })} /> : null}
      {d ? <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {([[L({ en: 'Orders paid', ar: 'طلبات مدفوعة' }), <Ltr key="a" weight="600">{d.orders}</Ltr>], [L({ en: 'Sales (excl. VAT)', ar: 'المبيعات (بدون ضريبة)' }), <Amount key="b" fils={d.revenue_net_fils} weight="600" />], [L({ en: 'VAT collected', ar: 'الضريبة المحصلة' }), <Amount key="c" fils={d.vat_fils} weight="600" />], [L({ en: 'Refunded', ar: 'المسترد' }), <Amount key="d" fils={d.refunded_fils} weight="600" />]] as const).map(([label, val], i) => <Card key={i} style={{ flexBasis: 200, flexGrow: 1, gap: 2 }}><Text variant="caption" tone="text-muted">{label}</Text>{val}</Card>)}
          {d.stock_value_cost_fils !== null ? <Card style={{ flexBasis: 200, flexGrow: 1, gap: 2 }}><Text variant="caption" tone="text-muted">{L({ en: 'Stock value at cost', ar: 'قيمة المخزون بالتكلفة' })}</Text><Amount fils={d.stock_value_cost_fils} weight="600" /></Card> : null}
        </View>
        <BarChart title={L({ en: 'Sales by day (excl. VAT)', ar: 'المبيعات يوميًا (بدون ضريبة)' })} data={d.by_day.map((x) => ({ label: x.day.slice(5), value: x.net_fils }))} display={money} />
        <DataTable caption={L({ en: 'Sales by product', ar: 'المبيعات حسب المنتج' })} rows={d.by_product} rowKey={(x) => x.sku} columns={[{ key: 's', label: L({ en: 'Product', ar: 'المنتج' }), primary: true, render: (x) => <View><Text weight="600">{x.name_en}</Text><Text variant="caption" tone="text-muted"><Ltr>{x.sku}</Ltr></Text></View> }, { key: 'q', label: L({ en: 'Units', ar: 'الوحدات' }), align: 'end', render: (x) => <Ltr>{x.qty}</Ltr> }, { key: 'n', label: L({ en: 'Sales', ar: 'المبيعات' }), align: 'end', render: (x) => <Amount fils={x.net_fils} /> }]} empty={<Text tone="text-muted">{L({ en: 'No sales in this period.', ar: 'لا مبيعات في هذه الفترة.' })}</Text>} />
        <DataTable caption={L({ en: 'Sales by category', ar: 'المبيعات حسب الفئة' })} rows={d.by_category} rowKey={(x) => x.category} columns={[{ key: 'c', label: L({ en: 'Category', ar: 'الفئة' }), primary: true, render: (x) => <Text weight="600">{x.category}</Text> }, { key: 'q', label: L({ en: 'Units', ar: 'الوحدات' }), align: 'end', render: (x) => <Ltr>{x.qty}</Ltr> }, { key: 'n', label: L({ en: 'Sales (excl. VAT)', ar: 'المبيعات (بدون ضريبة)' }), align: 'end', render: (x) => <Amount fils={x.net_fils} /> }]} />
        <DataTable caption={L({ en: 'Sales by emirate', ar: 'المبيعات حسب الإمارة' })} rows={d.by_emirate} rowKey={(x) => x.emirate} columns={[{ key: 'e', label: L({ en: 'Emirate', ar: 'الإمارة' }), primary: true, render: (x) => <Text weight="600">{x.emirate in EMIRATE_LABEL ? L(EMIRATE_LABEL[x.emirate as Emirate]) : x.emirate}</Text> }, { key: 'o', label: L({ en: 'Orders', ar: 'الطلبات' }), align: 'end', render: (x) => <Ltr>{x.orders}</Ltr> }, { key: 'n', label: L({ en: 'Sales', ar: 'المبيعات' }), align: 'end', render: (x) => <Amount fils={x.net_fils} /> }]} empty={<Text tone="text-muted">–</Text>} />
        <Card style={{ gap: 4 }}><Text variant="h3" level={2}>{L({ en: 'Low or out of stock', ar: 'منخفض أو نافد' })}</Text>{d.low_stock.length ? d.low_stock.map((x) => <HRow key={x.sku} gap={3}><Ltr weight="600">{x.sku}</Ltr><Badge tone={x.available <= 0 ? 'danger' : 'warning'} label={x.available <= 0 ? L({ en: 'Out', ar: 'نفد' }) : `${x.available} ${L({ en: 'left', ar: 'متبقي' })}`} /></HRow>) : <Text tone="text-muted">{L({ en: 'Nothing is low.', ar: 'لا شيء منخفض.' })}</Text>}</Card>
        <Text variant="caption" tone="text-muted">{L({ en: 'Sales count orders when the payment was confirmed. Refunds are shown separately and are taken out of sales. Share these figures with your accountant before relying on them for VAT returns.', ar: 'تُحتسب المبيعات عند تأكيد الدفع. وتظهر المستردات منفصلة وتُخصم من المبيعات. شارك هذه الأرقام مع محاسبك قبل الاعتماد عليها في الإقرارات الضريبية.' })}</Text>
      </> : r.loading ? <Text tone="text-muted">…</Text> : null}
    </Page>
  );
}
void EmptyState; void Stack;

const IMPORT_PROBLEM = { unknown_sku: { en: 'unknown SKU or missing columns', ar: 'رمز غير معروف أو أعمدة ناقصة' }, bad_number: { en: 'not a whole number', ar: 'ليس عددًا صحيحًا' }, duplicate: { en: 'SKU repeated', ar: 'رمز مكرر' } } as const;
/** A count sheet (sku, on_hand): shows what would change and what is wrong, and applies it only when you confirm. Each change is a stock move marked as an adjustment. */
function ImportStock({ rows, onClose, onDone }: { rows: InventoryRow[]; onClose: () => void; onDone: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [csv, setCsv] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const plan = csv.trim() ? planStockImport(csv, rows) : null;
  const apply = async () => { if (!plan) return; setBusy(true); setErr(null); try { for (const c of plan.changes) await shop.adjustStock(c.variant_id, c.delta, 'adjust', 'CSV count sheet'); onDone(); } catch (e) { setErr(errText(e)); onDone(); } finally { setBusy(false); } };
  const pick = (f: File | undefined) => { if (f) void f.text().then(setCsv); };
  return (
    <Dialog title={L({ en: 'Import a count sheet', ar: 'استيراد ورقة جرد' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Apply changes', ar: 'تطبيق التغييرات' })} onPress={() => void apply()} loading={busy} disabled={!plan || plan.changes.length === 0 || plan.problems.length > 0} testID="inv-apply" /></>}>
      <Stack gap={3}>
        {err ? <Banner tone="danger" body={err} /> : null}
        <Text tone="text-muted">{L({ en: 'Columns: sku and on_hand (the count you made). Export first to get a sheet in the right shape.', ar: 'الأعمدة: sku و on_hand (العدد الذي أجريته). صدّر أولًا للحصول على ورقة بالشكل الصحيح.' })}</Text>
        {typeof document !== 'undefined' ? <input type="file" accept=".csv,text/csv" aria-label={L({ en: 'Choose a CSV file', ar: 'اختر ملف CSV' })} data-testid="inv-file" onChange={(e) => pick(e.target.files?.[0])} /> : null}
        <TextField label={L({ en: 'Or paste it here', ar: 'أو الصقه هنا' })} value={csv} onChangeText={setCsv} multiline testID="inv-paste" />
        {plan ? <Stack gap={1}>
          <Text weight="600">{plan.changes.length} {L({ en: 'to change', ar: 'للتغيير' })} · {plan.unchanged} {L({ en: 'unchanged', ar: 'دون تغيير' })} · {plan.problems.length} {L({ en: 'problems', ar: 'مشكلات' })}</Text>
          {plan.problems.slice(0, 10).map((p) => <Text key={`${p.line}${p.problem}`} tone="danger">{L({ en: 'Line', ar: 'السطر' })} {p.line}: {L(IMPORT_PROBLEM[p.problem])}</Text>)}
          {plan.changes.slice(0, 20).map((c) => <Text key={c.variant_id}><Ltr>{c.sku}</Ltr>: {c.from} → {c.to}</Text>)}
        </Stack> : null}
      </Stack>
    </Dialog>
  );
}
