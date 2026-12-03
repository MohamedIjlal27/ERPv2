import { useState } from 'react';
import { View } from 'react-native';
import { can, PayError, type RecipeLine, type StockUnit } from '@app/core';
import { dashboard, type StockItem } from '@app/api';
import { Banner, Button, Card, ChoiceGrid, Pill, Row, Stack, Text, TextField, space } from '@app/ui';
import { DashShell, DataTable, LoadState, useL, useLoad, useSession } from '@/features/dashboard/kit';

/** Stock: what's on hand, receive / waste / count, recipes that deduct stock and switch dishes off when they run out. */
export default function Stock() {
  const L = useL();
  const { session } = useSession();
  const s = useLoad(() => dashboard.stock(), []);
  const canEdit = can(session?.role, 'menu.manage');
  const [sel, setSel] = useState<StockItem | null>(null);
  const [kind, setKind] = useState<'receive' | 'waste' | 'count'>('receive');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [recipeFor, setRecipeFor] = useState<string | null>(null);
  const [draft, setDraft] = useState<RecipeLine[]>([]);
  const [newItem, setNewItem] = useState<{ name: string; unit: StockUnit; par: string } | null>(null);

  const tone = { ok: 'success', low: 'warning', out: 'danger' } as const;
  const word = { ok: L({ en: 'OK', ar: 'متوفر' }), low: L({ en: 'Low', ar: 'منخفض' }), out: L({ en: 'Out', ar: 'نفد' }) };
  const fail = (e: unknown) => setMsg({ tone: 'danger', text: e instanceof PayError && e.code === 'INVALID_INPUT' ? L({ en: 'Check the number and give a reason for waste and counts.', ar: 'تحقق من الرقم واذكر سببًا للهدر والجرد.' }) : `${L({ en: 'That did not work', ar: 'لم ينجح ذلك' })}${e instanceof PayError ? ` (${e.code})` : ''}` });

  const adjust = async () => {
    if (!sel) return;
    try {
      await dashboard.stockAdjust(sel.id, kind, Number(qty), reason);
      setMsg({ tone: 'success', text: L({ en: `${sel.name} updated.`, ar: `تم تحديث ${sel.name}.` }) });
      setSel(null); setQty(''); setReason(''); s.reload();
    } catch (e) { fail(e); }
  };

  return (
    <DashShell title={{ en: 'Stock', ar: 'المخزون' }} requires="menu.toggle_availability"
      action={canEdit ? <Button variant="secondary" label={L({ en: 'Add stock item', ar: 'إضافة صنف مخزون' })} onPress={() => setNewItem({ name: '', unit: 'pcs', par: '0' })} /> : undefined}>
      <LoadState state={s}>
        {s.data ? (
          <Stack gap={5}>
            {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
            {newItem ? (
              <Card>
                <Stack gap={3}>
                  <Text variant="h3">{L({ en: 'New stock item', ar: 'صنف مخزون جديد' })}</Text>
                  <TextField label={L({ en: 'Name', ar: 'الاسم' })} value={newItem.name} onChangeText={(name) => setNewItem({ ...newItem, name })} />
                  <ChoiceGrid label={L({ en: 'Unit', ar: 'الوحدة' })} columns={4} value={newItem.unit} onChange={(unit) => setNewItem({ ...newItem, unit })}
                    options={[{ value: 'pcs', label: L({ en: 'pieces', ar: 'قطع' }) }, { value: 'g', label: 'g' }, { value: 'ml', label: 'ml' }, { value: 'portion', label: L({ en: 'portions', ar: 'حصص' }) }]} />
                  <View style={{ maxWidth: 200 }}><TextField ltr inputMode="tel" label={L({ en: 'Reorder when at or below', ar: 'أعد الطلب عند أو أقل من' })} value={newItem.par} onChangeText={(par) => setNewItem({ ...newItem, par: par.replace(/\D/g, '') })} /></View>
                  <Row gap={2}>
                    <Button label={L({ en: 'Save', ar: 'حفظ' })} disabled={newItem.name.trim().length < 2} onPress={() => void dashboard.saveStockItem({ name: newItem.name, unit: newItem.unit, par: Number(newItem.par) || 0 }).then(() => { setNewItem(null); s.reload(); }).catch(fail)} />
                    <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setNewItem(null)} />
                  </Row>
                </Stack>
              </Card>
            ) : null}

            <DataTable<StockItem> caption={L({ en: 'Stock on hand', ar: 'المخزون المتوفر' })} rows={s.data.items} rowKey={(r) => r.id}
              onRowPress={canEdit ? (r) => { setSel(r); setKind('receive'); setQty(''); setReason(''); setMsg(null); } : undefined}
              empty={L({ en: 'No stock items yet.', ar: 'لا توجد أصناف مخزون بعد.' })}
              columns={[
                { key: 'name', label: L({ en: 'Item', ar: 'الصنف' }), width: 200, render: (r) => <Text variant="label" weight="medium">{r.name}</Text> },
                { key: 'on', label: L({ en: 'On hand', ar: 'المتوفر' }), width: 120, end: true, render: (r) => <Text variant="label" weight="semibold">{`${r.onHand.toLocaleString('en')} ${r.unit}`}</Text> },
                { key: 'par', label: L({ en: 'Reorder at', ar: 'إعادة الطلب عند' }), width: 120, end: true, render: (r) => <Text variant="label" tone="text-muted">{`${r.par.toLocaleString('en')} ${r.unit}`}</Text> },
                { key: 'st', label: L({ en: 'Status', ar: 'الحالة' }), width: 100, render: (r) => <Pill tone={tone[r.status]} label={word[r.status]} /> },
              ]} />

            {sel ? (
              <Card>
                <Stack gap={3}>
                  <Text variant="h3">{`${sel.name} · ${sel.onHand.toLocaleString('en')} ${sel.unit}`}</Text>
                  <ChoiceGrid label={L({ en: 'What happened', ar: 'ما الذي حدث' })} columns={3} value={kind} onChange={setKind}
                    options={[{ value: 'receive', label: L({ en: 'Delivery in', ar: 'استلام' }) }, { value: 'waste', label: L({ en: 'Waste', ar: 'هدر' }) }, { value: 'count', label: L({ en: 'Counted', ar: 'جرد' }) }]} />
                  <Row gap={2} style={{ flexWrap: 'wrap' }}>
                    <View style={{ flexBasis: 160, flexGrow: 1 }}><TextField ltr inputMode="tel" label={kind === 'count' ? L({ en: `Actual amount (${sel.unit})`, ar: `الكمية الفعلية (${sel.unit})` }) : L({ en: `Amount (${sel.unit})`, ar: `الكمية (${sel.unit})` })} value={qty} onChangeText={(v) => setQty(v.replace(/\D/g, ''))} /></View>
                    <View style={{ flexBasis: 240, flexGrow: 2 }}><TextField label={L({ en: kind === 'receive' ? 'Note (optional)' : 'Reason', ar: kind === 'receive' ? 'ملاحظة (اختياري)' : 'السبب' })} value={reason} onChangeText={setReason} /></View>
                  </Row>
                  <Row gap={2}>
                    <Button label={L({ en: 'Save', ar: 'حفظ' })} disabled={qty === ''} onPress={() => void adjust()} />
                    <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setSel(null)} />
                  </Row>
                </Stack>
              </Card>
            ) : null}

            <Card>
              <Stack gap={3}>
                <Text variant="h3">{L({ en: 'Recipes', ar: 'الوصفات' })}</Text>
                <Text variant="caption" tone="text-muted">{L({ en: 'Each dish uses these amounts when it is sent to the kitchen or a guest order is accepted. When a dish can’t be made, it is switched off for guests and the register, and back on when stock arrives. Dishes you switch off by hand stay off.', ar: 'يستهلك كل طبق هذه الكميات عند إرساله للمطبخ أو قبول طلب ضيف. عندما يتعذر تحضير طبق، يُوقف للضيوف والكاشير ويعود عند وصول المخزون. الأطباق التي توقفها يدويًا تبقى متوقفة.' })}</Text>
                {s.data.dishes.map((dsh) => (
                  <Stack key={dsh.menuItemId} gap={1} style={{ paddingVertical: space[2], borderTopWidth: 1, borderColor: '#E4E7EC' }}>
                    <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                      <Text variant="label" weight="semibold">{dsh.name}</Text>
                      <Row gap={1}>
                        {dsh.autoSoldOut ? <Pill tone="danger" label={L({ en: 'Sold out (stock)', ar: 'نفد (المخزون)' })} /> : null}
                        <Pill tone={dsh.portionsLeft === null ? 'neutral' : dsh.portionsLeft === 0 ? 'danger' : dsh.portionsLeft < 5 ? 'warning' : 'success'}
                          label={dsh.portionsLeft === null ? L({ en: 'No recipe', ar: 'بلا وصفة' }) : L({ en: `${dsh.portionsLeft} left`, ar: `متبقٍ ${dsh.portionsLeft}` })} />
                      </Row>
                    </Row>
                    <Text variant="caption" tone="text-muted">{dsh.recipe.map((r) => { const it = s.data!.items.find((x) => x.id === r.stockItemId); return `${r.qty} ${it?.unit ?? ''} ${it?.name ?? r.stockItemId}`; }).join(' · ') || '–'}</Text>
                    {canEdit && recipeFor !== dsh.menuItemId ? <View style={{ alignSelf: 'flex-start' }}><Button size="sm" variant="ghost" label={L({ en: 'Edit recipe', ar: 'تعديل الوصفة' })} accessibilityLabel={L({ en: `Edit recipe for ${dsh.name}`, ar: `تعديل وصفة ${dsh.name}` })} onPress={() => { setRecipeFor(dsh.menuItemId); setDraft(dsh.recipe.map((r) => ({ ...r }))); }} /></View> : null}
                    {recipeFor === dsh.menuItemId ? (
                      <Stack gap={2}>
                        {draft.map((r, i) => (
                          <Row key={i} gap={2} style={{ flexWrap: 'wrap' }}>
                            <Text variant="label" style={{ minWidth: 160 }}>{s.data!.items.find((x) => x.id === r.stockItemId)?.name}</Text>
                            <View style={{ width: 120 }}><TextField ltr inputMode="tel" label={L({ en: 'Amount', ar: 'الكمية' })} value={String(r.qty)} onChangeText={(v) => setDraft(draft.map((x, k) => (k === i ? { ...x, qty: Number(v.replace(/\D/g, '')) || 0 } : x)))} /></View>
                            <Button size="sm" variant="ghost" label={L({ en: 'Remove', ar: 'إزالة' })} onPress={() => setDraft(draft.filter((_, k) => k !== i))} />
                          </Row>
                        ))}
                        <ChoiceGrid label={L({ en: 'Add ingredient', ar: 'إضافة مكوّن' })} columns={3} value={null}
                          onChange={(id) => setDraft([...draft, { stockItemId: id, qty: 1 }])}
                          options={s.data!.items.filter((x) => !draft.some((r) => r.stockItemId === x.id)).map((x) => ({ value: x.id, label: x.name, sublabel: x.unit }))} />
                        <Row gap={2}>
                          <Button size="sm" label={L({ en: 'Save recipe', ar: 'حفظ الوصفة' })} disabled={draft.some((r) => r.qty <= 0)} onPress={() => void dashboard.setRecipe(dsh.menuItemId, draft).then(() => { setRecipeFor(null); s.reload(); }).catch(fail)} />
                          <Button size="sm" variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setRecipeFor(null)} />
                        </Row>
                      </Stack>
                    ) : null}
                  </Stack>
                ))}
              </Stack>
            </Card>

            <Card>
              <Stack gap={2}>
                <Text variant="h3">{L({ en: 'Recent movements', ar: 'الحركات الأخيرة' })}</Text>
                {s.data.moves.length === 0 ? <Text variant="body" tone="text-muted">{L({ en: 'Nothing yet.', ar: 'لا شيء بعد.' })}</Text> : null}
                {s.data.moves.slice(0, 15).map((m, i) => (
                  <Row key={i} style={{ justifyContent: 'space-between' }}>
                    <Text variant="caption" style={{ flex: 1 }}>{`${new Date(m.at).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', dateStyle: 'short', timeStyle: 'short' })} · ${m.itemName} · ${m.kind}${m.reason ? ` · ${m.reason}` : ''} · ${m.by}`}</Text>
                    <Text variant="caption" weight="semibold" tone={m.delta < 0 ? 'danger' : 'success'}>{`${m.delta > 0 ? '+' : ''}${m.delta}`}</Text>
                  </Row>
                ))}
              </Stack>
            </Card>
          </Stack>
        ) : null}
      </LoadState>
    </DashShell>
  );
}
