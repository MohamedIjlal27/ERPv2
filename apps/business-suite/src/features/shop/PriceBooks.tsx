import { useState } from 'react';
import { filsToInput, parseAmount } from '@/core/money';
import { shop, type PriceBook, type ShopProduct } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Checkbox, DataTable, DeniedState, Dialog, Row as HRow, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';
import { Ltr } from '../hr/Hr1';

/** Named sets of prices. A customer assigned to a book pays its price for each product it lists, and the normal price for the rest, while the book is on and inside its dates. */
export function PriceBooks() {
  const { L } = useI18n(); const title = L({ en: 'Price books', ar: 'قوائم الأسعار' }); const list = useLoad(() => shop.priceBooks(), []); const [edit, setEdit] = useState<PriceBook | 'new' | null>(null);
  if (list.error === 'FORBIDDEN') return <Page title={title}><DeniedState /></Page>;
  return (
    <Page title={title} actions={<Button label={L({ en: 'New price book', ar: 'قائمة أسعار جديدة' })} onPress={() => setEdit('new')} testID="new-book" />}>
      <Banner tone="info" body={L({ en: 'Use a price book for trade customers or members. Give a customer a book on the Customers page; they see and pay its prices after they sign in. Prices are per product variant, in AED before VAT. Anything the book does not list is sold at the normal price.', ar: 'استخدم قائمة الأسعار لعملاء الجملة أو الأعضاء. عيّن القائمة للعميل من صفحة العملاء؛ يرى أسعارها ويدفعها بعد تسجيل الدخول. الأسعار لكل متغير منتج بالدرهم قبل الضريبة. وما لا تذكره القائمة يُباع بالسعر العادي.' })} />
      <DataTable caption={title} rows={list.data ?? []} rowKey={(b) => b.id} loading={list.loading} onRowPress={setEdit} rowLabel={(b) => b.name} empty={L({ en: 'No price books yet.', ar: 'لا توجد قوائم أسعار بعد.' })} columns={[
        { key: 'n', label: L({ en: 'Book', ar: 'القائمة' }), primary: true, render: (b) => <Text weight="600" tone="accent">{b.name}</Text> }, { key: 'e', label: L({ en: 'Prices', ar: 'الأسعار' }), align: 'end', render: (b) => <Ltr>{b.entries}</Ltr> },
        { key: 'c', label: L({ en: 'Customers', ar: 'العملاء' }), align: 'end', hideOnPhone: true, render: (b) => <Ltr>{b.customers}</Ltr> }, { key: 'd', label: L({ en: 'Dates', ar: 'التواريخ' }), hideOnPhone: true, render: (b) => <Text>{b.starts_on || b.ends_on ? `${b.starts_on ?? '…'} → ${b.ends_on ?? '…'}` : L({ en: 'Always', ar: 'دائمًا' })}</Text> },
        { key: 's', label: '', render: (b) => <Badge tone={b.active ? 'success' : undefined} label={b.active ? L({ en: 'On', ar: 'يعمل' }) : L({ en: 'Off', ar: 'موقوف' })} /> }]} />
      {edit ? <BookDialog book={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); list.reload(); }} /> : null}
    </Page>
  );
}

function BookDialog({ book, onClose, onDone }: { book: PriceBook | null; onClose: () => void; onDone: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const products = useLoad(() => shop.products(), []); const existing = useLoad(() => (book ? shop.priceBookEntries(book.id) : Promise.resolve([])), [book?.id]);
  const [v, setV] = useState({ name: book?.name ?? '', active: book?.active ?? true, starts_on: book?.starts_on ?? '', ends_on: book?.ends_on ?? '', note: book?.note ?? '' }); const [prices, setPrices] = useState<Record<string, string> | null>(null); const [err, setErr] = useState<string | null>(null);
  if (existing.data && prices === null) setPrices(Object.fromEntries(existing.data.map((e) => [e.variant_id, filsToInput(e.price_fils)])));
  const cur = prices ?? {}; const variants = (products.data ?? []).flatMap((p: ShopProduct) => p.variants.map((x) => ({ ...x, product: p.name_en })));
  const bad = Object.entries(cur).some(([, t]) => t.trim() !== '' && parseAmount(t) === null);
  const save = async () => {
    setErr(null);
    try {
      const entries = Object.entries(cur).filter(([, t]) => t.trim() !== '').map(([variant_id, t]) => ({ variant_id, price_fils: parseAmount(t) ?? 0 }));
      await shop.savePriceBook(book?.id ?? null, { name: v.name, active: v.active, starts_on: v.starts_on || null, ends_on: v.ends_on || null, note: v.note }, entries); onDone();
    } catch (e) { setErr(errText(e)); }
  };
  const del = async () => { if (!book) return; try { await shop.deletePriceBook(book.id); onDone(); } catch (e) { setErr(errText(e)); } };
  return (
    <Dialog title={book ? book.name : L({ en: 'New price book', ar: 'قائمة أسعار جديدة' })} size="lg" onClose={onClose} footer={<>{book ? <Button variant="danger" label={L({ en: 'Delete', ar: 'حذف' })} onPress={del} /> : null}<Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={onClose} /><Button label={L({ en: 'Save book', ar: 'حفظ القائمة' })} onPress={save} disabled={!v.name.trim() || bad} testID="save-book" /></>}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <TextField label={L({ en: 'Name (for example Wholesale)', ar: 'الاسم (مثل الجملة)' })} value={v.name} onChangeText={(x) => setV({ ...v, name: x })} required />
      <Checkbox label={L({ en: 'The book is on', ar: 'القائمة تعمل' })} checked={v.active} onChange={(x) => setV({ ...v, active: x })} />
      <HRow gap={3} wrap><TextField label={L({ en: 'From (optional)', ar: 'من (اختياري)' })} value={v.starts_on} onChangeText={(x) => setV({ ...v, starts_on: x })} ltr hint="YYYY-MM-DD" /><TextField label={L({ en: 'Until (optional)', ar: 'حتى (اختياري)' })} value={v.ends_on} onChangeText={(x) => setV({ ...v, ends_on: x })} ltr hint="YYYY-MM-DD" /></HRow>
      <Text weight="600">{L({ en: 'Prices (AED, before VAT). Leave empty to keep the normal price.', ar: 'الأسعار (درهم، قبل الضريبة). اتركها فارغة للإبقاء على السعر العادي.' })}</Text>
      <Stack gap={2}>{variants.map((x) => (
        <HRow key={x.id} gap={2} wrap align="flex-end" justify="space-between"><Text style={{ flexBasis: 220, flexGrow: 1 }}>{x.product} <Text tone="text-muted" variant="caption">{x.sku} · {L({ en: 'normal', ar: 'العادي' })} {filsToInput(x.price_fils)}</Text></Text>
          <TextField label={`${L({ en: 'Book price for', ar: 'سعر القائمة لـ' })} ${x.sku}`} value={cur[x.id] ?? ''} onChangeText={(t) => setPrices({ ...cur, [x.id]: t })} ltr inputMode="decimal" error={cur[x.id] && parseAmount(cur[x.id]!) === null ? L({ en: 'Enter an amount', ar: 'أدخل مبلغًا' }) : undefined} /></HRow>))}</Stack>
    </Dialog>
  );
}
