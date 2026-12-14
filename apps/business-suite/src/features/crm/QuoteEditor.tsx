import { QuoteApprovalBar } from './Approvals';
import { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { useLocalSearchParams, useRouter, Link } from 'expo-router';
import { westernDigits } from '@kit/dates';
import { filsToInput, parseAmount } from '@/core/money';
import { canMoveQuote, quoteEditable, quoteTotals, validateQuote } from '@/core/quote';
import { api, extras, type Row } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, Badge, Banner, Button, Card, DeniedState, Row as HRow, Select, Skeleton, Stack, Text, TextField, useWide } from '@/ui';
import { Page, useErrorText, useLoad, useLookups } from '../common';
import { statusTone } from './RecordList';
import { useSession } from '../session';

interface Line { product_id: string; description: string; qty: string; price: string; disc: string }
const blank = (): Line => ({ product_id: '', description: '', qty: '1', price: '', disc: '0' });
const esc = (x: string) => x.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const pct = (s: string): number | null => { const n = Number(westernDigits(s).replace(',', '.')); return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) : null; };

export function QuoteEditor() {
  const { id, opportunity } = useLocalSearchParams<{ id: string; opportunity?: string }>();
  const { L, locale, money } = useI18n(); const router = useRouter(); const { session } = useSession(); const errText = useErrorText(); const lk = useLookups(); const wide = useWide();
  const isNew = id === 'new';
  const q = useLoad(() => (isNew ? Promise.resolve(null) : api.get('quote', String(id))), [id]);
  const oppId = isNew ? String(opportunity ?? '') : String(q.data?.opportunity_id ?? '');
  const opp = useLoad(() => (oppId ? api.get('opportunity', oppId) : Promise.resolve(null)), [oppId]);
  const saved = useLoad(() => (isNew ? Promise.resolve([]) : api.quoteLines(String(id))), [id]);
  const [lines, setLines] = useState<Line[]>([blank()]); const [disc, setDisc] = useState('0'); const [ship, setShip] = useState('0'); const [notes, setNotes] = useState(''); const [lang, setLang] = useState('both'); const [expires, setExpires] = useState(''); const [contact, setContact] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [ok, setOk] = useState<string | null>(null); const [init, setInit] = useState(false);
  useEffect(() => {
    if (init || (!isNew && (!q.data || !saved.data))) return;
    if (q.data) {
      setDisc(String(((q.data.discount_bp as number | undefined) ?? 0) / 100)); setShip(filsToInput(q.data.shipping_fils as number)); setNotes(String(q.data.notes ?? '')); setLang(String(q.data.language)); setExpires(String(q.data.expires_on)); setContact(String(q.data.contact_id ?? ''));
      setLines(saved.data!.length ? saved.data!.map((l) => ({ product_id: l.product_id ?? '', description: l.description, qty: String(l.qty), price: typeof l.unit_price === 'number' ? filsToInput(l.unit_price) : '', disc: String(l.discount_bp / 100) })) : [blank()]);
    }
    setInit(true);
  }, [q.data, saved.data, isNew, init]);

  const status = String(q.data?.status ?? 'draft'); const editable = isNew || quoteEditable(status as 'draft'); const moneyVisible = isNew || !!q.data && 'grand_total' in q.data;
  const parsed = useMemo(() => {
    const out = lines.map((l) => ({ product_id: l.product_id || null, description: l.description, qty: Number(westernDigits(l.qty)), unit_price: parseAmount(l.price), discount_bp: pct(l.disc) }));
    const d = pct(disc); const s = parseAmount(ship);
    if (out.some((l) => l.unit_price === null || l.discount_bp === null || !Number.isInteger(l.qty)) || d === null || s === null) return null;
    return { lines: out.map((l) => ({ ...l, unit_price: l.unit_price!, discount_bp: l.discount_bp! })), discount_bp: d, shipping_fils: s };
  }, [lines, disc, ship]);
  const problems = parsed ? validateQuote(parsed) : ['BAD_PRICE' as const];
  const totals = parsed && !problems.length ? quoteTotals(parsed) : null;
  const setLine = (i: number, p: Partial<Line>) => setLines((x) => x.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const pick = (i: number, pid: string) => { const p = lk.products.find((x) => x.id === pid); setLine(i, { product_id: pid, ...(p ? { description: String(p.name_en), price: filsToInput(p.unit_price as number) } : {}) }); };

  const save = async (then?: (qid: string, version: number) => Promise<void>) => {
    if (!parsed || problems.length) { setErr(L({ en: 'Check the lines: every line needs a quantity, a price and a discount from 0 to 100%.', ar: 'تحقق من البنود: يحتاج كل بند إلى كمية وسعر وخصم من 0 إلى 100%.' })); return; }
    setBusy(true); setErr(null); setOk(null);
    try {
      const qid = await api.saveQuote(isNew ? null : String(id), { ...parsed, opportunity_id: oppId, notes, language: lang as 'both', expires_on: expires || undefined, contact_id: contact || null }, q.data?.version);
      const fresh = await api.get('quote', qid);
      if (then) await then(qid, fresh.version);
      setOk(L({ en: 'Saved.', ar: 'تم الحفظ.' }));
      if (isNew) router.replace(`/crm/quotes/${qid}` as never); else { q.reload(); saved.reload(); }
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const setStatus = async (to: 'sent' | 'accepted' | 'rejected' | 'draft') => { if (!q.data) return; setBusy(true); setErr(null); try { await api.setQuoteStatus(String(id), to, q.data.version); q.reload(); opp.reload(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };

  const print = () => {
    if (Platform.OS !== 'web' || !q.data || !totals) return;
    const both = lang === 'both'; const ar = lang === 'ar'; const en = lang === 'en' || both;
    const t = (e: string, a: string) => (both ? `${esc(e)} / ${esc(a)}` : ar ? esc(a) : esc(e));
    const w = window.open('', '_blank', 'width=900,height=1000'); if (!w) return;
    const row = (l: Line, n: number, net: number) => `<tr><td>${n}</td><td>${esc(l.description)}</td><td class="n">${esc(l.qty)}</td><td class="n">${esc(money(parseAmount(l.price) ?? 0))}</td><td class="n">${esc(l.disc)}%</td><td class="n">${esc(money(net))}</td></tr>`;
    w.document.write(`<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(String(q.data.number))}</title><style>body{font:14px system-ui,'IBM Plex Sans Arabic',sans-serif;margin:32px;color:#14181f}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{padding:8px;border-bottom:1px solid #ddd;text-align:start}.n{text-align:end;direction:ltr}h1{font-size:22px;margin:0}small{color:#555}.tot td{border:0;padding:4px 8px}.grand td{font-weight:700;font-size:16px;border-top:2px solid #14181f}</style></head><body>
      <h1>${t('Quotation', 'عرض سعر')} ${esc(String(q.data.number))}</h1><small>${esc(session?.company.name ?? '')} · ${t('TRN', 'الرقم الضريبي')} ${esc(session?.company.trn ?? '')}</small>
      <p>${t('For', 'إلى')}: <b>${esc(lk.account(q.data.account_id))}</b>${lk.contact(q.data.contact_id) ? ` · ${esc(lk.contact(q.data.contact_id))}` : ''}<br>${t('Valid until', 'صالح حتى')}: ${esc(String(q.data.expires_on))}</p>
      <table><thead><tr><th>#</th><th>${t('Item', 'البند')}</th><th class="n">${t('Qty', 'الكمية')}</th><th class="n">${t('Unit price', 'سعر الوحدة')}</th><th class="n">${t('Disc.', 'خصم')}</th><th class="n">${t('Amount', 'المبلغ')}</th></tr></thead><tbody>${lines.map((l, i) => row(l, i + 1, totals.line_nets[i] ?? 0)).join('')}</tbody></table>
      <table class="tot" style="width:320px;margin-inline-start:auto"><tr><td>${t('Subtotal', 'المجموع الفرعي')}</td><td class="n">${esc(money(totals.subtotal))}</td></tr>${totals.discount_total ? `<tr><td>${t('Discount', 'الخصم')}</td><td class="n">-${esc(money(totals.discount_total))}</td></tr>` : ''}${totals.shipping ? `<tr><td>${t('Shipping', 'الشحن')}</td><td class="n">${esc(money(totals.shipping))}</td></tr>` : ''}<tr><td>${t('Total before VAT', 'الإجمالي قبل الضريبة')}</td><td class="n">${esc(money(totals.net))}</td></tr><tr><td>${t('VAT 5%', 'ضريبة القيمة المضافة 5%')}</td><td class="n">${esc(money(totals.vat))}</td></tr><tr class="grand"><td>${t('Total', 'الإجمالي')}</td><td class="n">${esc(money(totals.grand_total))}</td></tr></table>
      ${notes ? `<p><b>${t('Notes', 'ملاحظات')}</b><br>${esc(notes)}</p>` : ''}<small>${en ? 'Prices exclude VAT; 5% VAT is added as shown.' : ''}${both ? ' / ' : ''}${ar || both ? 'الأسعار لا تشمل ضريبة القيمة المضافة؛ تُضاف 5% كما هو موضح.' : ''}</small><script>window.onload=function(){window.print()}</script></body></html>`);
    w.document.close();
  };

  if ((q.error === 'NOT_FOUND') || (isNew && !oppId)) return <Page title={L({ en: 'Quote', ar: 'عرض سعر' })}><Banner tone="warning" title={L({ en: 'Quote not found', ar: 'عرض السعر غير موجود' })} body={L({ en: 'Start a quote from an opportunity.', ar: 'ابدأ عرض السعر من فرصة.' })} /></Page>;
  if (isNew && !session?.can.quote?.create) return <Page title={L({ en: 'New quote', ar: 'عرض سعر جديد' })}><DeniedState /></Page>;
  if (!isNew && !q.data) return <Page title={L({ en: 'Quote', ar: 'عرض سعر' })}><Skeleton height={200} /></Page>;
  const contacts = lk.contacts.filter((c) => c.account_id === (opp.data?.account_id ?? q.data?.account_id));
  const next = (['sent', 'accepted', 'rejected', 'draft'] as const).filter((s) => !isNew && canMoveQuote(status as 'draft', s));
  const NEXT: Record<string, { en: string; ar: string }> = { sent: { en: 'Mark as sent', ar: 'تحديد كمرسل' }, accepted: { en: 'Customer accepted', ar: 'قبل العميل' }, rejected: { en: 'Customer declined', ar: 'رفض العميل' }, draft: { en: 'Back to draft', ar: 'العودة إلى مسودة' } };
  return (
    <Page title={isNew ? L({ en: 'New quote', ar: 'عرض سعر جديد' }) : String(q.data?.number)} actions={<>
      {!isNew ? <Button variant="secondary" label={L({ en: 'Download PDF (English)', ar: 'تنزيل PDF (إنجليزي)' })} onPress={async () => { try { const f = await extras.quotePdf(String(id)); const a = document.createElement('a'); a.href = `data:${f.mime};base64,${f.base64}`; a.download = f.filename; a.click(); } catch (e) { setErr(errText(e)); } }} disabled={!totals} testID="quote-pdf" /> : null}
      {!isNew ? <Button variant="secondary" label={L({ en: 'Print or save as PDF', ar: 'طباعة أو حفظ PDF' })} onPress={print} disabled={!totals} /> : null}
      {editable ? <Button label={L({ en: 'Save quote', ar: 'حفظ عرض السعر' })} onPress={() => void save()} loading={busy} testID="save-quote" /> : null}
    </>}>
      <HRow gap={2} wrap>{opp.data ? <Link href={`/crm/opportunities/${opp.data.id}` as never}><Text variant="caption" tone="accent">{String(opp.data.name)}</Text></Link> : null}{!isNew ? <Badge label={status} tone={statusTone(status)} /> : null}</HRow>
      {err ? <Banner tone="danger" body={err} /> : null}{ok ? <Banner tone="success" body={ok} /> : null}
      {!editable ? <Banner tone="info" body={L({ en: 'This quote is locked because it was sent or answered. Move it back to a draft to edit it (an accepted quote cannot be changed).', ar: 'هذا العرض مقفل لأنه أُرسل أو تم الرد عليه. أعده إلى مسودة لتعديله (لا يمكن تغيير عرض مقبول).' })} /> : null}
      {!isNew && q.data ? <QuoteApprovalBar quoteId={String(id)} canEdit={!!session?.can.quote?.edit} draft={status === 'draft'} onChanged={() => q.reload()} /> : null}
      {!moneyVisible ? <Banner tone="warning" body={L({ en: 'You can see this quote but not its prices.', ar: 'يمكنك رؤية هذا العرض لكن ليس أسعاره.' })} /> : null}
      <Card><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        <View style={{ flexBasis: 240, flexGrow: 1 }}><Select label={L({ en: 'Contact', ar: 'جهة الاتصال' })} value={contact} onChange={setContact} placeholder="" disabled={!editable} options={contacts.map((c) => ({ value: c.id, label: [c.first_name, c.last_name].filter(Boolean).join(' ') }))} /></View>
        <View style={{ flexBasis: 200, flexGrow: 1 }}><TextField label={L({ en: 'Valid until', ar: 'صالح حتى' })} value={expires} onChangeText={setExpires} ltr readOnly={!editable} placeholder="2027-01-31" /></View>
        <View style={{ flexBasis: 200, flexGrow: 1 }}><Select label={L({ en: 'Language on the PDF', ar: 'لغة ملف PDF' })} value={lang} onChange={setLang} disabled={!editable} options={[{ value: 'both', label: L({ en: 'English and Arabic', ar: 'الإنجليزية والعربية' }) }, { value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]} /></View>
      </View></Card>
      {moneyVisible ? (
        <Card><Stack gap={3}>
          <Text variant="h3" level={2}>{L({ en: 'Lines (prices exclude VAT)', ar: 'البنود (الأسعار بدون ضريبة)' })}</Text>
          {lines.map((l, i) => (
            <View key={i} role="group" aria-label={`${L({ en: 'Line', ar: 'بند' })} ${i + 1}`} style={{ gap: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(120,130,150,0.25)' }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                <View style={{ flexBasis: wide ? 220 : '100%', flexGrow: 1 }}><Select label={`${L({ en: 'Product', ar: 'المنتج' })} ${i + 1}`} value={l.product_id} onChange={(v) => pick(i, v)} placeholder={L({ en: 'Custom item', ar: 'بند مخصص' })} disabled={!editable} options={lk.products.filter((p) => p.active !== false).map((p) => ({ value: p.id, label: `${String(p.sku)} · ${locale === 'ar' && p.name_ar ? String(p.name_ar) : String(p.name_en)}` }))} /></View>
                <View style={{ flexBasis: wide ? 220 : '100%', flexGrow: 2 }}><TextField label={`${L({ en: 'Description', ar: 'الوصف' })} ${i + 1}`} value={l.description} onChangeText={(v) => setLine(i, { description: v })} readOnly={!editable} /></View>
                <View style={{ flexBasis: 80 }}><TextField label={`${L({ en: 'Qty', ar: 'الكمية' })} ${i + 1}`} value={l.qty} onChangeText={(v) => setLine(i, { qty: v })} inputMode="numeric" ltr readOnly={!editable} /></View>
                <View style={{ flexBasis: 130 }}><TextField label={`${L({ en: 'Unit price', ar: 'سعر الوحدة' })} ${i + 1}`} value={l.price} onChangeText={(v) => setLine(i, { price: v })} inputMode="decimal" ltr readOnly={!editable} /></View>
                <View style={{ flexBasis: 90 }}><TextField label={`${L({ en: 'Disc. %', ar: 'خصم %' })} ${i + 1}`} value={l.disc} onChangeText={(v) => setLine(i, { disc: v })} inputMode="decimal" ltr readOnly={!editable} /></View>
              </View>
              <HRow justify="space-between"><Text tone="text-muted">{totals ? `${L({ en: 'Line total', ar: 'إجمالي البند' })}: ${money(totals.line_nets[i] ?? 0)}` : ''}</Text>{editable && lines.length > 1 ? <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'حذف' })} accessibilityLabel={`${L({ en: 'Remove line', ar: 'حذف البند' })} ${i + 1}`} onPress={() => setLines((x) => x.filter((_, k) => k !== i))} /> : null}</HRow>
            </View>
          ))}
          {editable ? <Button size="sm" variant="secondary" label={L({ en: 'Add a line', ar: 'إضافة بند' })} onPress={() => setLines((x) => [...x, blank()])} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <View style={{ flexBasis: 160 }}><TextField label={L({ en: 'Order discount %', ar: 'خصم الطلب %' })} value={disc} onChangeText={setDisc} inputMode="decimal" ltr readOnly={!editable} /></View>
            <View style={{ flexBasis: 160 }}><TextField label={L({ en: 'Shipping (AED)', ar: 'الشحن (درهم)' })} value={ship} onChangeText={setShip} inputMode="decimal" ltr readOnly={!editable} /></View>
          </View>
          <TextField label={L({ en: 'Notes on the quote', ar: 'ملاحظات على العرض' })} value={notes} onChangeText={setNotes} multiline readOnly={!editable} />
        </Stack></Card>
      ) : null}
      {totals ? (
        <Card tone="muted"><Stack gap={1} >
          <HRow justify="space-between"><Text>{L({ en: 'Subtotal', ar: 'المجموع الفرعي' })}</Text><Amount fils={totals.subtotal} /></HRow>
          {totals.discount_total ? <HRow justify="space-between"><Text>{L({ en: 'Order discount', ar: 'خصم الطلب' })}</Text><Amount fils={-totals.discount_total} /></HRow> : null}
          {totals.shipping ? <HRow justify="space-between"><Text>{L({ en: 'Shipping', ar: 'الشحن' })}</Text><Amount fils={totals.shipping} /></HRow> : null}
          <HRow justify="space-between"><Text>{L({ en: 'Total before VAT', ar: 'الإجمالي قبل الضريبة' })}</Text><Amount fils={totals.net} /></HRow>
          <HRow justify="space-between"><Text>{L({ en: 'VAT 5%', ar: 'ضريبة القيمة المضافة 5%' })}</Text><Amount fils={totals.vat} /></HRow>
          <HRow justify="space-between"><Text variant="h3">{L({ en: 'Total', ar: 'الإجمالي' })}</Text><View testID="grand-total"><Amount fils={totals.grand_total} variant="h3" /></View></HRow>
          <Text variant="caption" tone="text-muted">{L({ en: 'Calculated the same way on the server when you save. VAT is rounded to the nearest fils, halves to even.', ar: 'يُحسب بالطريقة نفسها على الخادم عند الحفظ. تُقرَّب الضريبة إلى أقرب فلس، والنصف إلى الزوجي.' })}</Text>
        </Stack></Card>
      ) : null}
      {next.length && session?.can.quote?.edit ? <HRow gap={2} wrap>{next.map((s) => <Button key={s} variant={s === 'accepted' ? 'primary' : 'secondary'} label={L(NEXT[s]!)} onPress={() => void setStatus(s)} loading={busy} />)}</HRow> : null}
    </Page>
  );
}
export type { Row };
