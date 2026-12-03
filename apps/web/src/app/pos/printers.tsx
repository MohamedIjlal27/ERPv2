import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { EscPos, PayError } from '@app/core';
import { pos, type PrinterConfig } from '@app/api';
import { Banner, Button, Card, ChoiceGrid, Pill, Row, Stack, Text, TextField, radius, space, useTheme } from '@app/ui';
import { PosShell, errText, useL, usePosLoad, usePosSession } from '@/features/pos/kit';
import { kickDrawer, onPrintLog, printLog, sendToPrinter, type PrintJob } from '@/features/pos/printing';

const BLANK: PrinterConfig = { id: '', name: '', role: 'receipt', connection: 'virtual', address: null, width: 42, drawer: false, autoPrint: true };

/** Printers for this venue: receipt, kitchen and bar; test print; the virtual printer's paper. */
export default function Printers() {
  const L = useL();
  const { c } = useTheme();
  const { session } = usePosSession();
  const list = usePosLoad(() => pos.printers(), []);
  const [edit, setEdit] = useState<PrinterConfig | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  useEffect(() => { setJobs(printLog()); return onPrintLog(() => setJobs(printLog())); }, []);
  const canEdit = session?.role === 'owner' || session?.role === 'manager';
  const conn: Record<PrinterConfig['connection'], { en: string; ar: string }> = {
    virtual: { en: 'On screen (demo)', ar: 'على الشاشة (تجريبي)' }, browser: { en: 'System print dialog', ar: 'نافذة الطباعة' },
    usb: { en: 'USB (Chrome)', ar: 'USB (كروم)' }, serial: { en: 'Serial (Chrome)', ar: 'تسلسلي (كروم)' }, epos: { en: 'Network (Epson ePOS)', ar: 'شبكة (Epson ePOS)' },
  };
  const role: Record<PrinterConfig['role'], { en: string; ar: string }> = { receipt: { en: 'Receipts', ar: 'الإيصالات' }, kitchen: { en: 'Kitchen', ar: 'المطبخ' }, bar: { en: 'Bar', ar: 'البار' } };

  const test = async (p: PrinterConfig) => {
    const b = new EscPos(p.width).align('center').bold(true).line('Halabill test print').bold(false).line(p.name).line(new Date().toLocaleString('en-GB'))
      .rule().cols('Left', 'Right').rule().feed(3).cut().bytes();
    const j = await sendToPrinter(p, b);
    setMsg(j.ok ? { tone: 'success', text: L({ en: `Printed on ${p.name}.`, ar: `تمت الطباعة على ${p.name}.` }) } : { tone: 'danger', text: `${p.name}: ${j.error}` });
  };
  const save = async () => {
    if (!edit) return;
    try { await pos.savePrinter(edit); setEdit(null); list.reload(); setMsg({ tone: 'success', text: L({ en: 'Printer saved.', ar: 'تم حفظ الطابعة.' }) }); }
    catch (e) { setMsg({ tone: 'danger', text: errText(L, e instanceof PayError ? e.code : 'UNKNOWN') ?? '' }); }
  };

  return (
    <PosShell title={L({ en: 'Printers', ar: 'الطابعات' })}
      right={canEdit ? <Button label={L({ en: 'Add printer', ar: 'إضافة طابعة' })} onPress={() => setEdit({ ...BLANK })} /> : undefined}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4], alignItems: 'flex-start' }}>
        <Stack gap={3} style={{ flexBasis: 420, flexGrow: 1 }}>
          {msg ? <Banner tone={msg.tone} body={msg.text} /> : null}
          {(list.data ?? []).map((p) => (
            <Card key={p.id}>
              <Stack gap={2}>
                <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <Text variant="h3">{p.name}</Text>
                  <Row gap={1}>
                    <Pill tone="info" label={L(role[p.role])} />
                    {p.drawer ? <Pill tone="success" label={L({ en: 'Cash drawer', ar: 'درج النقد' })} /> : null}
                    {!p.autoPrint ? <Pill tone="neutral" label={L({ en: 'Manual only', ar: 'يدوي فقط' })} /> : null}
                  </Row>
                </Row>
                <Text variant="caption" tone="text-muted">{`${L(conn[p.connection])}${p.address ? ` · ${p.address}` : ''} · ${p.width} ${L({ en: 'chars', ar: 'حرف' })}`}</Text>
                <Row gap={2} style={{ flexWrap: 'wrap' }}>
                  <Button size="sm" variant="secondary" label={L({ en: 'Test print', ar: 'طباعة تجريبية' })} accessibilityLabel={L({ en: `Test print on ${p.name}`, ar: `طباعة تجريبية على ${p.name}` })} onPress={() => void test(p)} />
                  {p.drawer ? <Button size="sm" variant="secondary" label={L({ en: 'Test drawer', ar: 'تجربة الدرج' })} onPress={() => void kickDrawer([p])} /> : null}
                  {canEdit ? <Button size="sm" variant="ghost" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={L({ en: `Edit ${p.name}`, ar: `تعديل ${p.name}` })} onPress={() => setEdit({ ...p })} /> : null}
                </Row>
              </Stack>
            </Card>
          ))}
          {edit ? (
            <Card>
              <Stack gap={3}>
                <Text variant="h3">{edit.id ? L({ en: 'Edit printer', ar: 'تعديل الطابعة' }) : L({ en: 'New printer', ar: 'طابعة جديدة' })}</Text>
                <TextField label={L({ en: 'Name', ar: 'الاسم' })} value={edit.name} onChangeText={(name) => setEdit({ ...edit, name })} />
                <ChoiceGrid label={L({ en: 'Prints', ar: 'يطبع' })} columns={3} value={edit.role} onChange={(r) => setEdit({ ...edit, role: r })}
                  options={(['receipt', 'kitchen', 'bar'] as const).map((r) => ({ value: r, label: L(role[r]) }))} />
                <ChoiceGrid label={L({ en: 'Connection', ar: 'الاتصال' })} columns={2} value={edit.connection} onChange={(v) => setEdit({ ...edit, connection: v })}
                  options={(Object.keys(conn) as PrinterConfig['connection'][]).map((k) => ({ value: k, label: L(conn[k]) }))} />
                {edit.connection === 'epos' ? <TextField ltr label={L({ en: 'Printer IP address', ar: 'عنوان IP للطابعة' })} value={edit.address ?? ''} onChangeText={(address) => setEdit({ ...edit, address })} hint={L({ en: 'Enable ePOS-Print in the printer’s web settings.', ar: 'فعّل ePOS-Print في إعدادات الطابعة.' })} /> : null}
                <ChoiceGrid label={L({ en: 'Paper width', ar: 'عرض الورق' })} columns={3} value={String(edit.width) as '32' | '42' | '48'} onChange={(w) => setEdit({ ...edit, width: Number(w) as 32 | 42 | 48 })}
                  options={[{ value: '32', label: '58 mm', sublabel: '32' }, { value: '42', label: '80 mm', sublabel: '42' }, { value: '48', label: '80 mm', sublabel: '48' }]} />
                <ChoiceGrid label={L({ en: 'Options', ar: 'خيارات' })} columns={2} value={null}
                  onChange={(k) => setEdit({ ...edit, [k]: !edit[k as 'drawer' | 'autoPrint'] })}
                  options={[{ value: 'autoPrint', label: L({ en: 'Print automatically', ar: 'طباعة تلقائية' }), sublabel: edit.autoPrint ? '✓' : '–' }, { value: 'drawer', label: L({ en: 'Cash drawer attached', ar: 'درج نقد متصل' }), sublabel: edit.drawer ? '✓' : '–' }]} />
                <Row gap={2}>
                  <Button label={L({ en: 'Save printer', ar: 'حفظ الطابعة' })} disabled={!edit.name.trim()} onPress={() => void save()} />
                  {edit.id ? <Button variant="danger" label={L({ en: 'Remove', ar: 'إزالة' })} onPress={() => void pos.removePrinter(edit.id).then(() => { setEdit(null); list.reload(); })} /> : null}
                  <Button variant="ghost" label={L({ en: 'Cancel', ar: 'إلغاء' })} onPress={() => setEdit(null)} />
                </Row>
              </Stack>
            </Card>
          ) : null}
          <Banner tone="info" body={L({ en: 'USB, serial and network printing run from this device and are written to the printers’ public command sets; they have not been tested on physical printers yet.', ar: 'تعمل طباعة USB والتسلسلي والشبكة من هذا الجهاز ومكتوبة وفق أوامر الطابعات المعلنة؛ لم تُختبر بعد على طابعات فعلية.' })} />
        </Stack>
        <Stack gap={2} style={{ flexBasis: 340, flexGrow: 1 }}>
          <Text variant="h3">{L({ en: 'Printed (this device)', ar: 'المطبوع (هذا الجهاز)' })}</Text>
          {jobs.length === 0 ? <Text variant="body" tone="text-muted">{L({ en: 'Nothing printed yet.', ar: 'لم تتم الطباعة بعد.' })}</Text> : null}
          <View role="log" aria-label={L({ en: 'Print log', ar: 'سجل الطباعة' })} style={{ gap: space[3] }}>
            {jobs.slice(0, 8).map((j, i) => (
              <View key={i} style={{ backgroundColor: '#FFFFFF', borderRadius: radius.md, borderWidth: 1, borderColor: c.border, padding: space[3] }}>
                <Text variant="caption" weight="semibold" style={{ color: '#475569' }}>{`${j.printer} · ${new Date(j.at).toLocaleTimeString('en-GB')}${j.drawerKicked ? ' · drawer opened' : ''}${j.ok ? '' : ` · FAILED: ${j.error}`}`}</Text>
                <ScrollView horizontal>
                  <Text variant="caption" style={{ fontFamily: 'ui-monospace, Menlo, monospace', color: '#0F172A', marginTop: 6 }}>{j.text.trim() || '(drawer pulse)'}</Text>
                </ScrollView>
              </View>
            ))}
          </View>
        </Stack>
      </View>
    </PosShell>
  );
}
