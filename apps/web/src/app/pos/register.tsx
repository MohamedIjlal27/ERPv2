import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import QRCode from 'qrcode';
import { ArrowLeft, Plus, ShoppingBag, Zap } from 'lucide-react-native';
import { newIdempotencyKey, orderableNow, parseAmountToMinor, PayError, quickTenders, discountAction, type LineDiscount, activeCurrency } from '@app/core';
import { api, pos, type Menu, type MenuItem, type PosTicket, type PosTicketLine } from '@app/api';
import { useI18n } from '@app/i18n';
import { AmountText, Banner, Button, Card, ChoiceGrid, Pill, Row, Segmented, Stack, Stepper, Text, TextField, radius, space, useTheme } from '@app/ui';
import { Overlay, PosShell, errText, useApproval, useL, usePosLoad, usePosSession } from '@/features/pos/kit';
import { printKitchen, printReceipt } from '@/features/pos/printing';
import { cached, lastIdMap, localTicket, localTickets, outbox, queueAddLine, queueCash, queueOpenTicket, queueSend, remember, useConnectivity } from '@/features/pos/offline';
const pricingCached = () => !!cached().pricing;

/** Register: floor of tables + open takeaway tickets, then the ticket with menu, lines and payment. */
export default function Register() {
  const { ticket } = useLocalSearchParams<{ ticket?: string }>();
  const L = useL();
  return (
    <PosShell title={ticket ? L({ en: 'Ticket', ar: 'التذكرة' }) : L({ en: 'Floor', ar: 'الصالة' })}>
      {ticket ? <TicketView id={String(ticket)} /> : <FloorView />}
    </PosShell>
  );
}

/* ================================================================= floor */
function FloorView() {
  const L = useL();
  const { c } = useTheme();
  const router = useRouter();
  const floor = usePosLoad(() => pos.floor(), []);
  const open = usePosLoad(() => pos.openTickets(), []);
  const [seatFor, setSeatFor] = useState<{ tableId: string; label: string } | null>(null);
  const [guests, setGuests] = useState(2);
  const [takeaway, setTakeaway] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const go = (id: string) => router.setParams({ ticket: id });

  const net = useConnectivity();
  const { session } = usePosSession();
  // keep what offline mode needs on this device: prices and charges, printers, menu
  useEffect(() => {
    if (net.offline) return;
    void (async () => { try { remember({ pricing: await pos.pricing(), printers: await pos.printers(), menu: await api.getMenu(session?.venueId ?? '') }); } catch { /* next time */ } })();
  }, [net.offline, session?.venueId]);
  const start = async (i: Parameters<typeof pos.openTicket>[0]) => {
    if (net.offline) {
      if (i.kind === 'dine_in') { const tile = floor.data?.find((x) => x.tableId === i.tableId); if (tile?.ticketId) { go(tile.ticketId); return; } }
      const label = i.kind === 'takeaway' ? `Takeaway · ${i.name.trim() || 'offline'}` : i.kind === 'quick' ? 'Quick sale (offline)' : `Table ${floor.data?.find((x) => x.tableId === i.tableId)?.label ?? ''}`;
      go(queueOpenTicket(i, label));
      return;
    }
    try { go((await pos.openTicket(i)).id); } catch (e) { setErr(errText(L, e instanceof PayError ? e.code : 'UNKNOWN')); }
  };

  return (
    <Stack gap={5}>
      {err ? <Banner tone="danger" body={err} /> : null}
      <Row gap={2} style={{ flexWrap: 'wrap' }}>
        <Button icon={<ShoppingBag size={18} color={c['on-accent']} />} label={L({ en: 'New takeaway', ar: 'طلب سفري جديد' })} onPress={() => setTakeaway('')} />
        <Button variant="secondary" icon={<Zap size={18} color={c.text} />} label={L({ en: 'Quick sale', ar: 'بيع سريع' })} onPress={() => void start({ kind: 'quick' })} />
      </Row>

      {localTickets().length ? (
        <Stack gap={2}>
          <Text variant="h2">{L({ en: 'Opened offline (waiting to sync)', ar: 'مفتوحة دون اتصال (بانتظار المزامنة)' })}</Text>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {localTickets().map((t) => <Button key={t.id} variant="secondary" label={t.label} onPress={() => go(t.id)} />)}
          </Row>
        </Stack>
      ) : null}
      {open.data?.length ? (
        <Stack gap={2}>
          <Text variant="h2">{L({ en: 'Open takeaway and quick sales', ar: 'طلبات السفري والبيع السريع المفتوحة' })}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
            {open.data.map((t) => (
              <Pressable key={t.id} role="button" onPress={() => go(t.id)}
                style={{ flexBasis: 200, flexGrow: 1, maxWidth: 280, padding: space[4], borderRadius: radius.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: space[1] }}>
                <Text variant="label" weight="semibold">{t.label}</Text>
                <AmountText minor={t.remainingMinor} variant="h3" />
                <Text variant="caption" tone="text-muted">{t.openedBy}</Text>
              </Pressable>
            ))}
          </View>
        </Stack>
      ) : null}

      <Stack gap={2}>
        <Text variant="h2">{L({ en: 'Tables', ar: 'الطاولات' })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
          {(floor.data ?? []).map((t) => {
            const busy = !!t.ticketId;
            return (
              <Pressable key={t.tableId} role="button"
                onPress={() => (busy ? go(t.ticketId!) : (setGuests(2), setSeatFor({ tableId: t.tableId, label: t.label })))}
                style={{ width: 150, minHeight: 112, padding: space[3], borderRadius: radius.lg, backgroundColor: busy ? c['accent-soft'] : c.surface, borderWidth: busy ? 2 : 1, borderColor: busy ? c.accent : c.border, gap: space[1] }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text variant="label" weight="semibold" tone={busy ? 'on-accent-soft' : 'text'} style={{ fontSize: 18 }}>{`${L({ en: 'Table', ar: 'طاولة' })} ${t.label}`}</Text>
                  {t.unsent ? <Pill tone="warning" label={L({ en: `${t.unsent} new`, ar: `${t.unsent} جديد` })} /> : null}
                </Row>
                {busy ? <AmountText minor={t.remainingMinor} variant="label" weight="semibold" tone="on-accent-soft" /> : <Text variant="caption" tone="text-muted">{L({ en: 'Free', ar: 'متاحة' })}</Text>}
                <Text variant="caption" tone={busy ? 'on-accent-soft' : 'text-muted'}>{[t.server, t.minutesOpen !== null ? `${t.minutesOpen} min` : null].filter(Boolean).join(' · ')}</Text>
              </Pressable>
            );
          })}
        </View>
      </Stack>

      {seatFor ? (
        <Overlay title={L({ en: `Seat table ${seatFor.label}`, ar: `فتح الطاولة ${seatFor.label}` })} onClose={() => setSeatFor(null)}>
          <Stepper label={L({ en: 'Guests', ar: 'عدد الضيوف' })} value={guests} min={1} max={30} onChange={setGuests} />
          <Button full label={L({ en: 'Open ticket', ar: 'فتح التذكرة' })} onPress={() => { const s = seatFor; setSeatFor(null); void start({ kind: 'dine_in', tableId: s.tableId, guests }); }} />
        </Overlay>
      ) : null}
      {takeaway !== null ? (
        <Overlay title={L({ en: 'New takeaway', ar: 'طلب سفري جديد' })} onClose={() => setTakeaway(null)}>
          <TextField label={L({ en: 'Name on the order (optional)', ar: 'الاسم على الطلب (اختياري)' })} value={takeaway} onChangeText={setTakeaway} />
          <Button full label={L({ en: 'Start order', ar: 'بدء الطلب' })} onPress={() => { const n = takeaway; setTakeaway(null); void start({ kind: 'takeaway', name: n }); }} />
        </Overlay>
      ) : null}
    </Stack>
  );
}

/* ================================================================ ticket */
function TicketView({ id }: { id: string }) {
  const L = useL();
  const { c } = useTheme();
  const { money, locale } = useI18n();
  const router = useRouter();
  const { session } = usePosSession();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const net = useConnectivity();
  const local = id.startsWith('local-') || net.offline;
  const tk = usePosLoad(async () => {
    if (local) { const lt = localTicket(id); if (!lt) throw new PayError('BILL_NOT_FOUND'); return lt; }
    const fresh = await pos.ticket(id);
    remember({ ticket: fresh });
    if (!pricingCached()) remember({ pricing: await pos.pricing(), printers: await pos.printers() });
    return outbox.pending().some((o) => o.ticketId === id) ? localTicket(id) ?? fresh : fresh;
  }, [id, local, net.pending.length]);
  const menu = usePosLoad(async () => {
    if (net.offline) { const m = cached().menu; if (m) return m; }
    const m = await api.getMenu(session?.venueId ?? '');
    remember({ menu: m });
    return m;
  }, [net.offline]);
  // a ticket opened offline follows its real id once synced
  useEffect(() => { const real = lastIdMap[id]; if (real) router.setParams({ ticket: real }); }, [id, net.pending.length, router]);
  const { guarded, prompt } = useApproval();
  const [cat, setCat] = useState<string>('all');
  const [q, setQ] = useState('');
  const [seat, setSeat] = useState<number | null>(null);
  const [course, setCourse] = useState(1);
  const [picking, setPicking] = useState<MenuItem | null>(null);
  const [lineOpen, setLineOpen] = useState<PosTicketLine | null>(null);
  const [paying, setPaying] = useState(false);
  const [discounting, setDiscounting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null);
  const [mobileTab, setMobileTab] = useState<'menu' | 'ticket'>('menu');
  const t = tk.data;
  const tx = (s: { en: string; ar?: string }) => (locale === 'ar' && s.ar ? s.ar : s.en);
  // phone: reopening a ticket that already has items shows the ticket first; a new one shows the menu
  const landed = useRef(false);
  useEffect(() => {
    if (!t || landed.current) return;
    landed.current = true;
    if (t.lines.length) setMobileTab('ticket');
  }, [t]);

  const fail = (e: unknown) => setMsg({ tone: 'danger', text: errText(L, e instanceof PayError ? e.code : 'UNKNOWN') ?? '' });
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setMsg(null);
    try { await fn(); if (ok) setMsg({ tone: 'success', text: ok }); tk.reload(); } catch (e) { fail(e); }
  };

  const items = useMemo(() => {
    const m: Menu | null = menu.data;
    if (!m) return [];
    const all = m.categories.flatMap((cc) => cc.items.map((i) => ({ ...i, cat: cc.id })));
    const needle = q.trim().toLowerCase();
    return all.filter((i) => (cat === 'all' || i.cat === cat) && (!needle || i.name.en.toLowerCase().includes(needle) || (i.name.ar ?? '').includes(needle)));
  }, [menu.data, cat, q]);

  const stationOf = (itemId: string): 'kitchen' | 'bar' => {
    const catName = menu.data?.categories.find((cc) => cc.items.some((x) => x.id === itemId))?.name.en ?? '';
    return /drink|bar|coffee|juice/i.test(catName) ? 'bar' : 'kitchen';
  };
  const addLine = (item: MenuItem, modifierIds: string[], qty: number, note?: string) => {
    if (!t) return;
    const input = { menuItemId: item.id, modifierIds, qty, note, seat, course };
    if (local) {
      const mods = item.groups.flatMap((g) => g.modifiers).filter((m) => modifierIds.includes(m.id));
      queueAddLine(t.id, input, { name: item.name.en, unitMinor: item.priceMinor + mods.reduce((x, m) => x + m.priceDeltaMinor, 0), modifiers: mods.map((m) => m.name.en), station: stationOf(item.id) });
      tk.reload();
      return;
    }
    void act(() => pos.addLine(t.id, input));
  };
  const add = (item: MenuItem) => {
    if (!t) return;
    if (item.groups.length) { setPicking(item); return; }
    addLine(item, [], 1);
  };

  if (tk.error) return <Banner tone="danger" body={errText(L, tk.error) ?? ''} action={<Button size="sm" variant="secondary" label={L({ en: 'Back to floor', ar: 'العودة للصالة' })} onPress={() => router.setParams({ ticket: undefined as never })} />} />;
  if (!t) return <Text variant="body" tone="text-muted">…</Text>;

  const newCount = t.lines.filter((l) => l.state === 'new').length;
  const held = [...new Set(t.lines.filter((l) => l.state === 'held').map((l) => l.course))].sort();
  const closed = t.status !== 'open';

  const menuPane = (
    <Stack gap={3} style={{ flex: wide ? 3 : undefined }}>
      <TextField label={L({ en: 'Search items', ar: 'ابحث عن صنف' })} value={q} onChangeText={setQ} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View role="tablist" aria-label={L({ en: 'Menu sections', ar: 'أقسام القائمة' })} style={{ flexDirection: 'row', gap: space[2] }}>
          {[{ id: 'all', name: { en: 'All', ar: 'الكل' } }, ...(menu.data?.categories ?? [])].map((cc) => (
            <Pressable key={cc.id} role="tab" aria-selected={cat === cc.id} onPress={() => setCat(cc.id)}
              style={{ minHeight: 44, paddingHorizontal: space[4], justifyContent: 'center', borderRadius: radius.pill, backgroundColor: cat === cc.id ? c.accent : c['surface-2'] }}>
              <Text variant="label" weight="semibold" tone={cat === cc.id ? 'on-accent' : 'text'}>{tx(cc.name)}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {items.map((i) => (
          <Pressable key={i.id} role="button" disabled={!orderableNow(i) || closed} onPress={() => add(i)}
            aria-label={`${tx(i.name)}, ${money(i.priceMinor)}${i.available ? (orderableNow(i) ? '' : ', not on the menu at this time') : ', sold out'}`}
            style={{ flexBasis: wide ? 150 : '45%', flexGrow: 1, maxWidth: wide ? 220 : undefined, minHeight: 88, padding: space[3], borderRadius: radius.lg, backgroundColor: orderableNow(i) ? c.surface : c['surface-2'], borderWidth: 1, borderColor: c.border, justifyContent: 'space-between' }}>
            <Text variant="label" weight="semibold">{tx(i.name)}</Text>
            <Row style={{ justifyContent: 'space-between' }}>
              <AmountText minor={i.priceMinor} variant="caption" />
              {!i.available ? <Text variant="caption" weight="semibold" tone="danger">{L({ en: 'Sold out', ar: 'نفد' })}</Text> : !orderableNow(i) ? <Text variant="caption" weight="semibold" tone="text-muted">{L({ en: 'Not now', ar: 'ليس الآن' })}</Text> : i.groups.length ? <Plus size={14} color={c['text-muted']} /> : null}
            </Row>
          </Pressable>
        ))}
      </View>
    </Stack>
  );

  const stateTone = { new: 'warning', held: 'info', sent: 'success', void: 'neutral' } as const;
  const stateLabel = { new: L({ en: 'New', ar: 'جديد' }), held: L({ en: 'Held', ar: 'مؤجّل' }), sent: L({ en: 'Sent', ar: 'أُرسل' }), void: L({ en: 'Void', ar: 'ملغى' }) };

  const ticketPane = (
    <Card style={{ flex: wide ? 2 : undefined, gap: space[3] }}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Stack gap={0}>
          <Text variant="h2">{t.label}</Text>
          <Text variant="caption" tone="text-muted">{`${t.guests ? `${t.guests} ${L({ en: 'guests', ar: 'ضيوف' })} · ` : ''}${t.openedBy}`}</Text>
        </Stack>
        {t.status === 'paid' ? <Pill tone="success" label={L({ en: 'Paid', ar: 'مدفوعة' })} /> : null}
      </Row>
      {!closed ? (
        <Stack gap={2}>
          <Segmented label={L({ en: 'Seat for new items', ar: 'المقعد للأصناف الجديدة' })} value={seat === null ? 'all' : String(seat)}
            onChange={(v) => setSeat(v === 'all' ? null : Number(v))}
            options={[{ value: 'all', label: L({ en: 'Table', ar: 'الطاولة' }) }, ...Array.from({ length: Math.min(8, Math.max(t.guests, 1)) }, (_, i) => ({ value: String(i + 1), label: `${L({ en: 'Seat', ar: 'مقعد' })} ${i + 1}` }))]} />
          <Segmented label={L({ en: 'Course for new items', ar: 'الطبق للأصناف الجديدة' })} value={String(course)} onChange={(v) => setCourse(Number(v))}
            options={[1, 2, 3].map((n) => ({ value: String(n), label: `${L({ en: 'Course', ar: 'طبق' })} ${n}` }))} />
        </Stack>
      ) : null}
      <View role="list" aria-label={L({ en: 'Ticket lines', ar: 'أصناف التذكرة' })} style={{ gap: space[1] }}>
        {t.lines.length === 0 ? <Text variant="body" tone="text-muted">{L({ en: 'Tap items to add them.', ar: 'اضغط على الأصناف لإضافتها.' })}</Text> : null}
        {t.lines.map((l) => (
          <Pressable key={l.id} role="listitem" onPress={() => !closed && !local && l.state !== 'void' && setLineOpen(l)}
            aria-label={`${l.qty} × ${l.name}, ${money(l.netMinor)}, ${stateLabel[l.state]}`}
            style={{ paddingVertical: space[2], paddingHorizontal: space[2], borderRadius: radius.md, backgroundColor: l.state === 'new' ? c['warning-soft'] : 'transparent', opacity: l.state === 'void' ? 0.6 : 1 }}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text variant="body" weight="medium" style={l.state === 'void' ? { textDecorationLine: 'line-through' } : undefined}>{`${l.qty} × ${l.name}`}</Text>
                {[...l.modifiers, l.note ? `“${l.note}”` : null, l.discount ? `${l.discount.kind === 'comp' ? L({ en: 'On the house', ar: 'على حساب المحل' }) : L({ en: 'Discount', ar: 'خصم' })}: ${l.discount.reason}` : null]
                  .filter(Boolean).map((x, k) => <Text key={k} variant="caption" tone="text-muted">{x}</Text>)}
                <Row gap={1} style={{ marginTop: 2, flexWrap: 'wrap' }}>
                  <Pill tone={stateTone[l.state]} label={stateLabel[l.state]} />
                  {l.seat ? <Pill tone="neutral" label={`${L({ en: 'Seat', ar: 'مقعد' })} ${l.seat}`} /> : null}
                  {l.course > 1 ? <Pill tone="neutral" label={`${L({ en: 'Course', ar: 'طبق' })} ${l.course}`} /> : null}
                  {l.external ? <Pill tone="info" label={L({ en: 'Guest order', ar: 'طلب ضيف' })} /> : null}
                  {l.pending ? <Pill tone="neutral" label={L({ en: 'Waiting to sync', ar: 'بانتظار المزامنة' })} /> : null}
                </Row>
              </View>
              <AmountText minor={l.netMinor} variant="body" weight="semibold" />
            </Row>
          </Pressable>
        ))}
      </View>
      <Stack gap={1}>
        {[
          [L({ en: 'Items', ar: 'الأصناف' }), t.subtotalMinor],
          ...(t.discountMinor ? [[`${L({ en: 'Discount', ar: 'خصم' })}${t.orderDiscount ? ` (${t.orderDiscount.reason})` : ''}`, -t.discountMinor] as [string, number]] : []),
          [L({ en: 'Service charge', ar: 'رسوم الخدمة' }), t.chargesMinor],
          [L({ en: 'Includes VAT 5%', ar: 'شامل ضريبة القيمة المضافة 5%' }), t.vatMinor],
        ].map(([k, v]) => (
          <Row key={String(k)} style={{ justifyContent: 'space-between' }}><Text variant="label" tone="text-muted">{String(k)}</Text><AmountText minor={Number(v)} variant="label" /></Row>
        ))}
        <Row style={{ justifyContent: 'space-between' }}><Text variant="h3">{L({ en: 'Total', ar: 'الإجمالي' })}</Text><AmountText minor={t.totalMinor} variant="h3" /></Row>
        {t.paidMinor ? <Row style={{ justifyContent: 'space-between' }}><Text variant="label" tone="success">{L({ en: 'Paid', ar: 'مدفوع' })}</Text><AmountText minor={t.paidMinor} variant="label" tone="success" /></Row> : null}
        {t.reservedMinor ? <Text variant="caption" tone="info">{L({ en: `A guest is paying ${money(t.reservedMinor)} by QR right now.`, ar: `ضيف يدفع ${money(t.reservedMinor)} عبر QR الآن.` })}</Text> : null}
        <Row style={{ justifyContent: 'space-between' }}><Text variant="h3">{L({ en: 'Left to pay', ar: 'المتبقي' })}</Text><AmountText minor={t.remainingMinor} variant="h3" /></Row>
      </Stack>
      {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
      {!closed ? (
        <Stack gap={2}>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <Button label={newCount ? L({ en: `Send ${newCount} to kitchen`, ar: `أرسل ${newCount} للمطبخ` }) : L({ en: 'Nothing to send', ar: 'لا شيء للإرسال' })} disabled={!newCount}
              onPress={() => void act(async () => {
                if (local) { await queueSend(t.id, t.label, session?.name ?? ''); setMsg({ tone: 'info', text: L({ en: 'Printed in the kitchen. The register will record it when it reconnects.', ar: 'طُبعت في المطبخ. سيسجلها الكاشير عند عودة الاتصال.' }) }); return; }
                const r = await pos.send(t.id); void printKitchen(await pos.printers(), r.printed); setMsg({ tone: 'success', text: L({ en: `Sent: ${r.kitchenTickets} kitchen ticket(s).`, ar: `أُرسلت ${r.kitchenTickets} تذكرة للمطبخ.` }) });
              })} />
            {!local && held.map((n) => (
              <Button key={n} variant="secondary" label={L({ en: `Fire course ${n}`, ar: `أطلق الطبق ${n}` })} onPress={() => void act(async () => { const r = await pos.fireCourse(t.id, n); void printKitchen(await pos.printers(), r.printed); return r; }, L({ en: `Course ${n} fired.`, ar: `تم إطلاق الطبق ${n}.` }))} />
            ))}
            <Button variant="primary" label={`${L({ en: 'Pay', ar: 'ادفع' })} · ${money(t.remainingMinor)}`} disabled={t.remainingMinor <= 0} onPress={() => setPaying(true)} />
          </Row>
          {local ? <Text variant="caption" tone="text-muted">{L({ en: 'Offline: discounts, voids, moving tables, cards and guest QR wait for the connection. Cash works.', ar: 'دون اتصال: الخصومات والإلغاء ونقل الطاولات والبطاقات وQR الضيف تنتظر الاتصال. النقد يعمل.' })}</Text> : null}
          {!local ? <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <Button size="sm" variant="ghost" label={L({ en: 'Discount ticket', ar: 'خصم على التذكرة' })} onPress={() => setDiscounting(true)} />
            <Button size="sm" variant="ghost" label={L({ en: 'Move table', ar: 'نقل الطاولة' })} onPress={() => setMoving(true)} />
            <Button size="sm" variant="ghost" label={L({ en: 'Print bill', ar: 'طباعة الفاتورة' })} onPress={() => void act(async () => { await printReceipt(await pos.printers(), await pos.receipt(t.id), { manual: true }); }, L({ en: 'Sent to the receipt printer.', ar: 'أُرسلت إلى طابعة الإيصالات.' }))} />
          </Row> : null}
        </Stack>
      ) : null}
      <Button variant="secondary" icon={<ArrowLeft size={16} color={c.text} />} label={L({ en: 'Back to floor', ar: 'العودة للصالة' })} onPress={() => router.setParams({ ticket: undefined as never })} />
    </Card>
  );

  return (
    <View style={{ gap: space[4] }}>
      {!wide ? (
        <Segmented label={L({ en: 'Show', ar: 'عرض' })} value={mobileTab} onChange={setMobileTab}
          options={[{ value: 'menu', label: L({ en: 'Menu', ar: 'القائمة' }) }, { value: 'ticket', label: `${L({ en: 'Ticket', ar: 'التذكرة' })} (${t.lines.filter((l) => l.state !== 'void').length})` }]} />
      ) : null}
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: space[4], alignItems: wide ? 'flex-start' : 'stretch' }}>
        {wide || mobileTab === 'menu' ? menuPane : null}
        {wide || mobileTab === 'ticket' ? ticketPane : null}
      </View>

      {picking ? <ModifierSheet item={picking} onClose={() => setPicking(null)} tx={tx}
        onAdd={(modifierIds, qty, note) => { const it = picking; setPicking(null); addLine(it, modifierIds, qty, note); }} /> : null}
      {lineOpen ? <LineSheet ticket={t} line={lineOpen} onClose={() => setLineOpen(null)} guarded={guarded} onDone={(ok) => { setLineOpen(null); tk.reload(); if (ok) setMsg({ tone: 'success', text: ok }); }} onError={fail} /> : null}
      {discounting ? <DiscountSheet title={L({ en: 'Discount the whole ticket', ar: 'خصم على التذكرة كاملة' })} current={t.orderDiscount} onClose={() => setDiscounting(false)}
        onApply={async (d) => {
          setDiscounting(false);
          try { await guarded(L({ en: `Approve a ${d ? describe(d, money) : 'removed'} discount on ${t.label}`, ar: `الموافقة على خصم على ${t.label}` }), d ? discountAction(d) : 'discount.small', (pin) => pos.discountTicket(t.id, d, pin)); tk.reload(); } catch (e) { fail(e); }
        }} /> : null}
      {moving ? <MoveSheet onClose={() => setMoving(false)} onMove={(tableId) => { setMoving(false); void act(() => pos.moveTicket(t.id, tableId), L({ en: 'Moved.', ar: 'تم النقل.' })); }} /> : null}
      {paying ? <PaySheet offline={local} ticket={t} onClose={() => setPaying(false)} onPaid={(text) => { setPaying(false); setMsg({ tone: 'success', text }); tk.reload(); }} /> : null}
      {prompt}
    </View>
  );
}

const describe = (d: LineDiscount, money: (m: number) => string) => (d.kind === 'pct' ? `${d.value / 100}%` : d.kind === 'comp' ? 'comp' : money(d.value));

/* ------------------------------------------------------------ sheets */
function ModifierSheet({ item, onClose, onAdd, tx }: { item: MenuItem; onClose: () => void; onAdd: (ids: string[], qty: number, note: string) => void; tx: (s: { en: string; ar?: string }) => string }) {
  const L = useL();
  const { money } = useI18n();
  const [picked, setPicked] = useState<Record<string, string[]>>(() => Object.fromEntries(item.groups.map((g) => [g.id, g.min > 0 ? [g.modifiers.find((m) => m.available)?.id ?? ''] : []])));
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const valid = item.groups.every((g) => (picked[g.id] ?? []).length >= g.min && (picked[g.id] ?? []).length <= g.max);
  return (
    <Overlay title={tx(item.name)} onClose={onClose}>
      {item.groups.map((g) => (
        <Stack key={g.id} gap={2}>
          <Text variant="label" weight="semibold">{`${tx(g.name)}${g.min ? ` · ${L({ en: 'required', ar: 'إلزامي' })}` : ''}`}</Text>
          <ChoiceGrid label={tx(g.name)} columns={2} value={g.max === 1 ? (picked[g.id]?.[0] ?? null) : null}
            options={g.modifiers.filter((m) => m.available).map((m) => ({ value: m.id, label: tx(m.name), sublabel: m.priceDeltaMinor ? `+ ${money(m.priceDeltaMinor)}` : (picked[g.id] ?? []).includes(m.id) && g.max > 1 ? '✓' : undefined }))}
            onChange={(v) => setPicked((p) => {
              const cur = p[g.id] ?? [];
              if (g.max === 1) return { ...p, [g.id]: [v] };
              return { ...p, [g.id]: cur.includes(v) ? cur.filter((x) => x !== v) : cur.length < g.max ? [...cur, v] : cur };
            })} />
        </Stack>
      ))}
      <Stepper label={L({ en: 'Quantity', ar: 'الكمية' })} value={qty} min={1} max={20} onChange={setQty} />
      <TextField label={L({ en: 'Note for the kitchen (optional)', ar: 'ملاحظة للمطبخ (اختياري)' })} value={note} onChangeText={setNote} />
      <Button full label={L({ en: 'Add to ticket', ar: 'أضف إلى التذكرة' })} disabled={!valid} onPress={() => onAdd(Object.values(picked).flat().filter(Boolean), qty, note)} />
    </Overlay>
  );
}

function LineSheet({ ticket, line, onClose, onDone, onError, guarded }: {
  ticket: PosTicket; line: PosTicketLine; onClose: () => void; onDone: (msg?: string) => void; onError: (e: unknown) => void;
  guarded: ReturnType<typeof useApproval>['guarded'];
}) {
  const L = useL();
  const { money } = useI18n();
  const [qty, setQty] = useState(line.qty);
  const [note, setNote] = useState(line.note ?? '');
  const [reason, setReason] = useState('');
  const [disc, setDisc] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); onDone(ok); } catch (e) { onError(e); onClose(); } };
  if (disc) {
    return <DiscountSheet title={L({ en: `Discount ${line.name}`, ar: `خصم على ${line.name}` })} current={line.discount} onClose={onClose}
      onApply={(d) => run(() => guarded(L({ en: `Approve ${d ? describe(d, money) : 'removing the'} discount on ${line.name}`, ar: `الموافقة على خصم ${line.name}` }), d ? discountAction(d) : 'discount.small', (pin) => pos.discountLine(ticket.id, line.id, d, pin)))} />;
  }
  return (
    <Overlay title={`${line.qty} × ${line.name}`} onClose={onClose}>
      {line.external ? <Banner tone="info" body={L({ en: 'This line came from a guest order and is already with the kitchen. You can void it with a manager.', ar: 'هذا الصنف من طلب ضيف وأُرسل للمطبخ. يمكنك إلغاؤه بموافقة المدير.' })} /> : (
        <>
          <Stepper label={L({ en: 'Quantity', ar: 'الكمية' })} value={qty} min={line.state === 'sent' ? line.qty : 1} max={20} onChange={setQty} />
          {line.state === 'sent' ? <Text variant="caption" tone="text-muted">{L({ en: 'Already sent: adding more sends the extra; to remove, void with a reason.', ar: 'أُرسل بالفعل: الزيادة تُرسل الإضافي؛ للإزالة ألغِه مع ذكر السبب.' })}</Text> : null}
          <TextField label={L({ en: 'Note for the kitchen', ar: 'ملاحظة للمطبخ' })} value={note} onChangeText={setNote} />
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <Button label={L({ en: 'Save', ar: 'حفظ' })} onPress={() => void run(async () => {
              if (qty !== line.qty) await pos.setQty(ticket.id, line.id, qty);
              if ((note.trim() || null) !== line.note && line.state !== 'sent') await pos.setLineMeta(ticket.id, line.id, { note });
            })} />
            <Button variant="secondary" label={L({ en: 'Discount', ar: 'خصم' })} onPress={() => setDisc(true)} />
          </Row>
        </>
      )}
      <Stack gap={2}>
        <TextField label={L({ en: 'Reason to void', ar: 'سبب الإلغاء' })} value={reason} onChangeText={setReason} hint={L({ en: 'Shown in the audit log.', ar: 'يظهر في سجل التدقيق.' })} />
        <Button variant="danger" label={L({ en: 'Void line', ar: 'إلغاء الصنف' })} disabled={reason.trim().length < 3}
          onPress={() => void run(() => guarded(L({ en: `Approve voiding ${line.qty} × ${line.name} (${reason.trim()})`, ar: `الموافقة على إلغاء ${line.name}` }), line.state === 'new' ? 'line.void_unsent' : 'line.void_sent', (pin) => pos.voidLine(ticket.id, line.id, reason, pin)), L({ en: 'Voided.', ar: 'تم الإلغاء.' }))} />
      </Stack>
    </Overlay>
  );
}

function DiscountSheet({ title, current, onClose, onApply }: { title: string; current: LineDiscount | null; onClose: () => void; onApply: (d: LineDiscount | null) => void }) {
  const L = useL();
  const [kind, setKind] = useState<'10' | '20' | 'amount' | 'comp'>('10');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const d: LineDiscount | null = kind === 'amount'
    ? (parseAmountToMinor(amount) ? { kind: 'amount', value: parseAmountToMinor(amount)!, reason } : null)
    : kind === 'comp' ? { kind: 'comp', value: 0, reason } : { kind: 'pct', value: Number(kind) * 100, reason };
  return (
    <Overlay title={title} onClose={onClose}>
      <ChoiceGrid label={L({ en: 'Discount', ar: 'الخصم' })} columns={2} value={kind} onChange={setKind}
        options={[{ value: '10', label: '10%' }, { value: '20', label: '20%', sublabel: L({ en: 'manager', ar: 'مدير' }) }, { value: 'amount', label: L({ en: 'Amount', ar: 'مبلغ' }), sublabel: L({ en: 'manager', ar: 'مدير' }) }, { value: 'comp', label: L({ en: 'On the house', ar: 'على حساب المحل' }), sublabel: L({ en: 'manager', ar: 'مدير' }) }]} />
      {kind === 'amount' ? <TextField ltr inputMode="decimal" label={`${L({ en: 'Amount', ar: 'المبلغ' })} (${activeCurrency()})`} value={amount} onChangeText={setAmount} /> : null}
      <TextField label={L({ en: 'Reason', ar: 'السبب' })} value={reason} onChangeText={setReason} hint={L({ en: 'Shown on the guest bill and in the audit log.', ar: 'يظهر في فاتورة الضيف وسجل التدقيق.' })} />
      <Button full label={L({ en: 'Apply', ar: 'تطبيق' })} disabled={!d || reason.trim().length < 3} onPress={() => onApply(d)} />
      {current ? <Button full variant="ghost" label={L({ en: 'Remove discount', ar: 'إزالة الخصم' })} onPress={() => onApply(null)} /> : null}
    </Overlay>
  );
}

function MoveSheet({ onClose, onMove }: { onClose: () => void; onMove: (tableId: string) => void }) {
  const L = useL();
  const floor = usePosLoad(() => pos.floor(), []);
  const free = (floor.data ?? []).filter((t) => !t.ticketId);
  return (
    <Overlay title={L({ en: 'Move to a free table', ar: 'النقل إلى طاولة متاحة' })} onClose={onClose}>
      <ChoiceGrid label={L({ en: 'Free tables', ar: 'الطاولات المتاحة' })} columns={4} value={null} onChange={onMove}
        options={free.map((t) => ({ value: t.tableId, label: t.label }))} />
    </Overlay>
  );
}

function GuestQr({ path }: { path: string }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    const origin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://example.invalid';
    QRCode.toDataURL(`${origin}${path}`, { margin: 3, width: 360, errorCorrectionLevel: 'M' }).then(setUri).catch(() => setUri(null));
  }, [path]);
  return uri ? <Image source={{ uri }} style={{ width: 180, height: 180, alignSelf: 'center' }} accessibilityLabel={`QR code for ${path}`} /> : null;
}

function PaySheet({ ticket, onClose, onPaid, offline = false }: { ticket: PosTicket; onClose: () => void; onPaid: (msg: string) => void; offline?: boolean }) {
  const L = useL();
  const { money } = useI18n();
  const [method, setMethod] = useState<'cash' | 'card' | 'qr'>('cash');
  const [split, setSplit] = useState(1);
  const share = split > 1 ? Math.ceil(ticket.remainingMinor / split) : ticket.remainingMinor;
  const [amountText, setAmountText] = useState('');
  const amount = Math.min(ticket.remainingMinor, amountText ? (parseAmountToMinor(amountText) ?? 0) : share);
  const [tendered, setTendered] = useState<number | null>(null);
  const [tipBp, setTipBp] = useState<'0' | '1000' | '1500'>('0');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [idem] = useState(() => ({ k: newIdempotencyKey() }));
  const tip = Math.round((amount * Number(tipBp)) / 10_000);

  const go = async (fn: () => Promise<string>) => {
    setBusy(true);
    setErr(null);
    try { onPaid(await fn()); } catch (e) {
      const code = e instanceof PayError ? e.code : 'UNKNOWN';
      setErr(code === 'FORBIDDEN' && (e as PayError).detail?.reason === 'no_open_shift' ? L({ en: 'Open a shift (Shift & cash) before taking cash.', ar: 'افتح وردية (الوردية والنقد) قبل استلام النقد.' }) : errText(L, code));
      idem.k = newIdempotencyKey();
    } finally { setBusy(false); }
  };

  return (
    <Overlay title={`${L({ en: 'Pay', ar: 'الدفع' })} · ${ticket.label}`} onClose={onClose} wide>
      <Row style={{ justifyContent: 'space-between' }}><Text variant="h3">{L({ en: 'Left to pay', ar: 'المتبقي' })}</Text><AmountText minor={ticket.remainingMinor} variant="h2" /></Row>
      <Stepper label={L({ en: 'Split evenly between', ar: 'التقسيم بالتساوي على' })} value={split} min={1} max={12} onChange={(n) => { setSplit(n); setAmountText(''); setTendered(null); }} />
      <TextField ltr inputMode="decimal" label={`${L({ en: 'This payment', ar: 'هذه الدفعة' })} (${activeCurrency()})`} value={amountText || (amount / 100).toFixed(2)} onChangeText={(v) => { setAmountText(v); setTendered(null); }} />
      <Segmented label={L({ en: 'Payment method', ar: 'طريقة الدفع' })} value={method} onChange={setMethod}
        options={[{ value: 'cash', label: L({ en: 'Cash', ar: 'نقدًا' }) }, { value: 'card', label: L({ en: 'Card (terminal)', ar: 'بطاقة (جهاز)' }) }, { value: 'qr', label: L({ en: 'Guest QR', ar: 'QR الضيف' }) }]} />
      {err ? <Banner tone="danger" body={err} /> : null}

      {method === 'cash' ? (
        <Stack gap={3}>
          <Text variant="label" weight="semibold">{L({ en: 'Cash given', ar: 'المبلغ المستلم' })}</Text>
          <View role="radiogroup" aria-label={L({ en: 'Cash given', ar: 'المبلغ المستلم' })} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {quickTenders(amount).map((v) => (
              <Button key={v} variant={tendered === v ? 'primary' : 'secondary'} label={v === amount ? L({ en: `Exact ${money(v)}`, ar: `المبلغ بالضبط ${money(v)}` }) : money(v)} onPress={() => setTendered(v)} />
            ))}
          </View>
          {tendered !== null ? <Row style={{ justifyContent: 'space-between' }}><Text variant="h3">{L({ en: 'Change', ar: 'الباقي' })}</Text><AmountText minor={tendered - amount} variant="h2" /></Row> : null}
          <Button full size="lg" label={L({ en: 'Take cash', ar: 'استلام النقد' })} disabled={tendered === null || amount <= 0} loading={busy}
            onPress={() => void go(async () => {
              if (offline) { await queueCash(ticket, amount, tendered!); return L({ en: `Took ${money(amount)} cash offline. Change ${money(tendered! - amount)}. It syncs when the connection is back.`, ar: `تم استلام ${money(amount)} نقدًا دون اتصال. الباقي ${money(tendered! - amount)}. تتم المزامنة عند عودة الاتصال.` }); }
              const r = await pos.payCash(ticket.id, amount, tendered!, idem.k); void printReceipt(await pos.printers(), r.receipt, { cash: true }); return L({ en: `Paid ${money(amount)} cash. Change ${money(r.changeMinor)}. Receipt ${r.receiptNo}.`, ar: `تم دفع ${money(amount)} نقدًا. الباقي ${money(r.changeMinor)}. الإيصال ${r.receiptNo}.` }); })} />
        </Stack>
      ) : offline ? (
        <Banner tone="warning" body={L({ en: 'Card and guest QR payments need a connection. Take cash, or wait until the register is back online.', ar: 'تتطلب البطاقة وQR الضيف اتصالًا. استلم نقدًا أو انتظر عودة الاتصال.' })} />
      ) : method === 'card' ? (
        <Stack gap={3}>
          <ChoiceGrid label={L({ en: 'Tip (guest chooses)', ar: 'الإكرامية (يختارها الضيف)' })} columns={3} value={tipBp} onChange={setTipBp}
            options={[{ value: '0', label: L({ en: 'No tip', ar: 'بدون' }) }, { value: '1000', label: '10%', sublabel: money(Math.round(amount * 0.1)) }, { value: '1500', label: '15%', sublabel: money(Math.round(amount * 0.15)) }]} />
          <Banner tone="info" body={L({ en: 'Simulated terminal: no card is charged. A real card reader needs a certified payment partner.', ar: 'جهاز محاكاة: لا يتم خصم أي بطاقة. يتطلب القارئ الحقيقي شريك دفع معتمدًا.' })} />
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <Button size="lg" label={`${L({ en: 'Charge', ar: 'خصم' })} ${money(amount + tip)}`} disabled={amount <= 0} loading={busy}
              onPress={() => void go(async () => {
                const r = await pos.payCard(ticket.id, amount, tip, idem.k, 'approved');
                if (r.receipt) void printReceipt(await pos.printers(), r.receipt);
                return L({ en: `Card approved: ${money(amount + tip)}. Receipt ${r.receiptNo}.`, ar: `تمت الموافقة على البطاقة: ${money(amount + tip)}. الإيصال ${r.receiptNo}.` });
              })} />
            <Button variant="ghost" label={L({ en: 'Simulate decline', ar: 'محاكاة الرفض' })} disabled={busy}
              onPress={() => { setBusy(true); void pos.payCard(ticket.id, amount, tip, newIdempotencyKey(), 'declined').then(() => setErr(L({ en: 'Card declined. Nothing was charged.', ar: 'تم رفض البطاقة. لم يُخصم أي مبلغ.' }))).finally(() => setBusy(false)); }} />
          </Row>
        </Stack>
      ) : ticket.guestPayPath ? (
        <Stack gap={3}>
          <Text variant="body">{L({ en: 'Guests scan this (or the table’s own QR) and pay on their phone. This ticket updates by itself.', ar: 'يمسح الضيوف هذا الرمز (أو رمز الطاولة) ويدفعون من هواتفهم. تتحدث هذه التذكرة تلقائيًا.' })}</Text>
          <GuestQr path={ticket.guestPayPath} />
          <Text variant="caption" tone="text-muted" align="center">{ticket.guestPayPath}</Text>
        </Stack>
      ) : (
        <Banner tone="info" body={L({ en: 'Guest QR payment needs a table. Move this ticket to a table first.', ar: 'يتطلب دفع الضيف عبر QR طاولة. انقل التذكرة إلى طاولة أولًا.' })} />
      )}
    </Overlay>
  );
}
