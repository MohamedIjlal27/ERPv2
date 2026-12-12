import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { pageToSvg, resizeScene, SIZES, type Scene } from '@/core/studio';
import { mergeScene, mirrorScene, PACKS, translateKnown, TOKEN_RE } from '@/core/studioChecks';
import { api, type Design } from '@/data';
import { useI18n } from '@/i18n';
import { Banner, Button, Checkbox, Dialog, Row as HRow, Stack, Text, TextField } from '@/ui';
import { useErrorText, useLoad } from '../common';
import { Chip } from './controls';
import { canExport, exportMerged } from './exportDesign';
import { qrMatrix } from './qr';
import { SvgView } from './SvgView';

const has = (s: Scene) => s.pages.some((p) => p.els.some((e) => { TOKEN_RE.lastIndex = 0; const a = TOKEN_RE.test(e.text ?? ''); TOKEN_RE.lastIndex = 0; const b = TOKEN_RE.test(e.data ?? ''); TOKEN_RE.lastIndex = 0; return a || b; }));
const person = (c: Record<string, unknown>) => { const f = String(c.first_name ?? ''); const l = String(c.last_name ?? ''); return { first_name: f, last_name: l, full_name: `${f} ${l}`.trim(), email: String(c.email ?? ''), phone: String(c.mobile || c.phone || ''), company: String(c.company_name ?? c.account_name ?? '') }; };

export function MergeDlg({ scene, pi, w, h, name, onClose, onErr }: { scene: Scene; pi: number; w: number; h: number; name: string; onClose: () => void; onErr: (m: string | null) => void }) {
  const { L } = useI18n(); const contacts = useLoad(() => api.list('contact'), []); const [picked, setPicked] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const rows = (contacts.data ?? []).slice(0, 60); const sel = rows.filter((r) => picked.includes(String(r.id))); const first = sel[0] ? mergeScene(scene, person(sel[0])) : null;
  const xml = useMemo(() => (first ? pageToSvg(first.pages[pi]!, w, h, qrMatrix) : ''), [first, pi, w, h]); const k = Math.min(1, 220 / w);
  const go = async (kind: 'png' | 'pdf') => { setBusy(true); onErr(null); try { await exportMerged(kind, sel.map((r) => ({ scene: mergeScene(scene, person(r)), name: `${name}-${person(r).full_name || r.id}` })), pi, w, h); onClose(); } catch (e) { onErr(String((e as Error).message ?? e)); } finally { setBusy(false); } };
  return (
    <Dialog title={L({ en: 'Personalise for customers', ar: 'تخصيص للعملاء' })} size="md" onClose={onClose} footer={<Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />}>
      <Stack gap={3}>{!has(scene) ? <Banner tone="warning" body={L({ en: 'This design has no personal fields yet. Add text like {{first_name|there}} from the Smart tools tab.', ar: 'لا توجد حقول شخصية في هذا التصميم بعد. أضف نصا مثل {{first_name|there}} من تبويب الأدوات الذكية.' })} /> : null}
        <Text tone="text-muted">{L({ en: 'Choose customers from your CRM. You get one version each, with their name and details filled in.', ar: 'اختر عملاء من CRM. تحصل على نسخة لكل واحد باسمه وتفاصيله.' })}</Text>
        <HRow gap={2}><Button size="sm" variant="secondary" label={L({ en: 'Select all', ar: 'تحديد الكل' })} onPress={() => setPicked(rows.map((r) => String(r.id)))} /><Button size="sm" variant="ghost" label={L({ en: 'Clear', ar: 'مسح' })} onPress={() => setPicked([])} /><Text tone="text-muted">{sel.length} {L({ en: 'chosen', ar: 'محدد' })}</Text></HRow>
        <View style={{ maxHeight: 240, overflow: 'scroll' as never, gap: 2 }}>{rows.map((r) => { const p = person(r); return <Checkbox key={String(r.id)} label={`${p.full_name || p.email || r.id}${p.email ? ` · ${p.email}` : ''}`} checked={picked.includes(String(r.id))} onChange={(v) => setPicked(v ? [...picked, String(r.id)] : picked.filter((x) => x !== String(r.id)))} />; })}{rows.length === 0 ? <Text tone="text-muted">{L({ en: 'No contacts you can see.', ar: 'لا توجد جهات اتصال متاحة.' })}</Text> : null}</View>
        {first ? <View style={{ gap: 4 }}><Text variant="caption" tone="text-muted">{L({ en: 'Preview of the first one', ar: 'معاينة الأولى' })}</Text><View style={{ width: w * k, height: h * k, borderWidth: 1, borderColor: '#d4d4d8' }}><SvgView xml={xml} width={w * k} height={h * k} thumb /></View></View> : null}
        <HRow gap={2} wrap><Button label={L({ en: 'Download one image each', ar: 'نزّل صورة لكل عميل' })} disabled={!sel.length || busy || !canExport()} onPress={() => void go('png')} testID="merge-png" /><Button variant="secondary" label={L({ en: 'Download one PDF', ar: 'نزّل ملف PDF واحدا' })} disabled={!sel.length || busy || !canExport()} onPress={() => void go('pdf')} testID="merge-pdf" /></HRow>
        <Text variant="caption" tone="text-muted">{L({ en: 'Your browser may ask to allow several downloads. Nothing is sent to the customers; you share the files yourself.', ar: 'قد يطلب المتصفح السماح بعدة تنزيلات. لا يُرسل شيء للعملاء؛ تشارك الملفات بنفسك.' })}</Text></Stack>
    </Dialog>
  );
}

export function ArabicDlg({ design, scene, onClose, onErr }: { design: Design; scene: Scene; onClose: () => void; onErr: (m: string | null) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const router = useRouter(); const [tr, setTr] = useState(true); const preview = useMemo(() => (tr ? translateKnown(scene) : { done: 0, left: 0 }), [tr, scene]);
  const go = async () => { try { const m = mirrorScene(tr ? translateKnown(scene).scene : scene, design.w); const r = await api.studio.save(null, { name: `${design.name.slice(0, 100)} (العربية)`, w: design.w, h: design.h, kit_id: design.kit_id, scene: m }, null); router.push(`/crm/studio/${r.id}` as never); } catch (e) { onErr(errText(e)); onClose(); } };
  return (
    <Dialog title={L({ en: 'Arabic version', ar: 'النسخة العربية' })} size="sm" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button label={L({ en: 'Make Arabic copy', ar: 'أنشئ نسخة عربية' })} onPress={() => void go()} testID="do-arabic" /></>}>
      <Stack gap={3}><Text tone="text-muted">{L({ en: 'Makes a new design with the layout mirrored for right-to-left reading and every text set to right-to-left. Your original stays as it is.', ar: 'ينشئ تصميما جديدا بتخطيط معكوس للقراءة من اليمين لليسار وكل نص باتجاه يمين-يسار. يبقى الأصل كما هو.' })}</Text>
        <Checkbox label={L({ en: 'Swap common words using the small glossary', ar: 'بدّل الكلمات الشائعة باستخدام القاموس الصغير' })} checked={tr} onChange={setTr} />
        <Banner tone="warning" body={tr ? L({ en: `${preview.done} text(s) matched the glossary. ${preview.left} still need Arabic wording from a person.`, ar: `${preview.done} نص مطابق للقاموس. ${preview.left} ما زالت تحتاج صياغة عربية من شخص.` }) : L({ en: 'Text is not translated. Write the Arabic wording yourself.', ar: 'النص غير مترجم. اكتب الصياغة العربية بنفسك.' })} /></Stack>
    </Dialog>
  );
}

export function PackDlg({ design, scene, onClose, onErr }: { design: Design; scene: Scene; onClose: () => void; onErr: (m: string | null) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const router = useRouter(); const [pack, setPack] = useState('social'); const [picked, setPicked] = useState<string[]>(PACKS[0]!.sizes); const [busy, setBusy] = useState(false); const [made, setMade] = useState<number | null>(null);
  const choose = (k: string) => { setPack(k); setPicked(PACKS.find((p) => p.key === k)!.sizes); };
  const go = async () => { setBusy(true); let n = 0; try { for (const key of picked) { const sz = SIZES.find((x) => x.key === key)!; if (sz.w === design.w && sz.h === design.h) continue; await api.studio.save(null, { name: `${design.name.slice(0, 90)} · ${sz.en}`, w: sz.w, h: sz.h, kit_id: design.kit_id, scene: resizeScene(scene, design.w, design.h, sz.w, sz.h) }, null); n++; } setMade(n); } catch (e) { onErr(errText(e)); } finally { setBusy(false); } };
  return (
    <Dialog title={L({ en: 'Campaign pack', ar: 'حزمة الحملة' })} size="sm" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />{made !== null ? <Button label={L({ en: 'See my designs', ar: 'عرض تصاميمي' })} onPress={() => router.push('/crm/studio' as never)} /> : <Button label={L({ en: 'Make the pack', ar: 'أنشئ الحزمة' })} disabled={!picked.length || busy} onPress={() => void go()} testID="do-pack" />}</>}>
      <Stack gap={3}>{made !== null ? <Banner tone="success" body={L({ en: `${made} designs were made. Open each one to fine-tune it.`, ar: `تم إنشاء ${made} تصاميم. افتح كل واحد لضبطه.` })} /> : <>
        <Text tone="text-muted">{L({ en: 'Each size becomes its own design, scaled and centred from this one. Your original stays as it is.', ar: 'كل مقاس يصبح تصميما مستقلا بالتحجيم والتوسيط من هذا. يبقى الأصل كما هو.' })}</Text>
        <HRow gap={1} wrap>{PACKS.map((p) => <Chip key={p.key} label={L({ en: p.en, ar: p.ar })} on={pack === p.key} onPress={() => choose(p.key)} />)}</HRow>
        {PACKS.find((p) => p.key === pack)!.sizes.map((key) => { const sz = SIZES.find((x) => x.key === key)!; return <Checkbox key={key} label={`${L({ en: sz.en, ar: sz.ar })} (${sz.w}×${sz.h})`} checked={picked.includes(key)} onChange={(v) => setPicked(v ? [...picked, key] : picked.filter((x) => x !== key))} />; })}</>}</Stack>
    </Dialog>
  );
}

export function ReviewDlg({ id, onClose, onDone, onErr }: { id: string; onClose: () => void; onDone: () => void; onErr: (m: string | null) => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [note, setNote] = useState('');
  const go = async (ok: boolean) => { try { await api.studio.decide(id, ok, note); onDone(); } catch (e) { onErr(errText(e)); onClose(); } };
  return (
    <Dialog title={L({ en: 'Review this design', ar: 'مراجعة هذا التصميم' })} size="sm" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} /><Button variant="secondary" label={L({ en: 'Ask for changes', ar: 'اطلب تعديلات' })} disabled={!note.trim()} onPress={() => void go(false)} testID="review-changes" /><Button label={L({ en: 'Approve', ar: 'اعتمد' })} onPress={() => void go(true)} testID="review-approve" /></>}>
      <Stack gap={2}><Text tone="text-muted">{L({ en: 'Approving says the design is ready to go out. Asking for changes needs a note for the designer.', ar: 'الاعتماد يعني أن التصميم جاهز للنشر. طلب التعديل يحتاج ملاحظة للمصمم.' })}</Text><TextField label={L({ en: 'Note', ar: 'ملاحظة' })} value={note} onChangeText={setNote} multiline testID="review-note" /></Stack>
    </Dialog>
  );
}
