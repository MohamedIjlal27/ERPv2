import { useMemo, useState } from 'react';
import { desk, portal, type KbArticle } from '@/data';
import { useI18n } from '@/i18n';
import { Badge, Banner, Button, Card, DeniedState, Dialog, EmptyState, Row as HRow, Select, Stack, Text, TextField } from '@/ui';
import { Page, useErrorText, useLoad } from '../common';

type Pub = Pick<KbArticle, 'id' | 'title_en' | 'title_ar' | 'body_en' | 'body_ar' | 'category'>;
const pick = (locale: string, en: string, ar: string) => (locale === 'ar' && ar.trim() ? ar : en);
const match = (a: Pub, q: string) => !q.trim() || [a.title_en, a.title_ar, a.body_en, a.body_ar, a.category].some((s) => s.toLowerCase().includes(q.trim().toLowerCase()));

/** Articles on the public help page: search, then open one. Nothing here needs a sign-in. */
export function PublicArticles({ slug }: { slug: string }) {
  const { L, locale } = useI18n(); const list = useLoad(() => portal.articles(slug).catch(() => [] as Pub[]), [slug]); const [q, setQ] = useState(''); const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(() => (list.data ?? []).filter((a) => match(a, q)), [list.data, q]);
  if (!list.data?.length) return null;
  return (
    <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Answers', ar: 'الإجابات' })}</Text><TextField label={L({ en: 'Search the answers', ar: 'ابحث في الإجابات' })} value={q} onChangeText={setQ} testID="help-search" />
      {shown.length === 0 ? <Text tone="text-muted">{L({ en: 'Nothing matches. You can open a request below.', ar: 'لا توجد نتائج. يمكنك فتح طلب أدناه.' })}</Text> : shown.map((a) => (
        <Stack key={a.id} gap={1}><Button variant="ghost" label={pick(locale, a.title_en, a.title_ar)} accessibilityLabel={pick(locale, a.title_en, a.title_ar)} onPress={() => setOpen(open === a.id ? null : a.id)} />{open === a.id ? <Text>{pick(locale, a.body_en, a.body_ar)}</Text> : null}</Stack>))}
    </Card>
  );
}

/** Staff: read the knowledge base; editors write, publish and delete. */
export function Kb() {
  const { L, locale } = useI18n(); const title = L({ en: 'Knowledge base', ar: 'قاعدة المعرفة' }); const me = useLoad(() => desk.kbRights(), []); const list = useLoad(() => desk.articles().catch(() => [] as KbArticle[]), []);
  const [q, setQ] = useState(''); const [open, setOpen] = useState<KbArticle | 'new' | null>(null);
  if (me.data && !me.data.canRead) return <Page title={title}><DeniedState /></Page>;
  const shown = (list.data ?? []).filter((a) => match(a, q));
  return (
    <Page title={title} actions={me.data?.canCreate ? <Button label={L({ en: 'New article', ar: 'مقال جديد' })} onPress={() => setOpen('new')} testID="new-article" /> : undefined}>
      <TextField label={L({ en: 'Search', ar: 'بحث' })} value={q} onChangeText={setQ} />
      {shown.length === 0 ? <EmptyState title={L({ en: 'No articles yet', ar: 'لا توجد مقالات بعد' })} /> : shown.map((a) => (
        <Card key={a.id} style={{ gap: 6 }}><Text variant="h3">{pick(locale, a.title_en, a.title_ar)}</Text><HRow gap={1} wrap><Badge tone={a.status === 'published' ? 'success' : 'neutral'} label={a.status === 'published' ? L({ en: 'Published', ar: 'منشور' }) : L({ en: 'Draft', ar: 'مسودة' })} /><Badge tone="info" label={a.audience === 'public' ? L({ en: 'Public', ar: 'عام' }) : L({ en: 'Staff', ar: 'الموظفون' })} />{a.category ? <Badge tone="neutral" label={a.category} /> : null}</HRow>
          <Text>{pick(locale, a.body_en, a.body_ar)}</Text>{me.data?.canEdit ? <Button size="sm" variant="secondary" label={L({ en: 'Edit', ar: 'تعديل' })} accessibilityLabel={`${L({ en: 'Edit', ar: 'تعديل' })} ${a.title_en}`} onPress={() => setOpen(a)} /> : null}</Card>))}
      {open ? <ArticleDialog a={open === 'new' ? null : open} canEdit={!!me.data?.canEdit} onClose={() => setOpen(null)} onChanged={() => list.reload()} /> : null}
    </Page>
  );
}

function ArticleDialog({ a, canEdit, onClose, onChanged }: { a: KbArticle | null; canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const { L } = useI18n(); const errText = useErrorText(); const [f, setF] = useState({ title_en: a?.title_en ?? '', title_ar: a?.title_ar ?? '', body_en: a?.body_en ?? '', body_ar: a?.body_ar ?? '', category: a?.category ?? '', audience: a?.audience ?? 'staff', status: a?.status ?? 'draft' });
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const go = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await fn(); onChanged(); onClose(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  return (
    <Dialog title={a ? L({ en: 'Edit article', ar: 'تعديل المقال' }) : L({ en: 'New article', ar: 'مقال جديد' })} size="lg" onClose={onClose} footer={<><Button variant="ghost" label={L({ en: 'Close', ar: 'إغلاق' })} onPress={onClose} />
      {a && canEdit ? <Button variant="ghost" label={L({ en: 'Delete', ar: 'حذف' })} onPress={() => void go(() => desk.deleteArticle(a.id))} /> : null}
      <Button label={L({ en: 'Save', ar: 'حفظ' })} loading={busy} disabled={!f.title_en.trim() || !f.body_en.trim()} onPress={() => void go(() => desk.saveArticle(a?.id ?? null, f, a?.version))} testID="save-article" /></>}>
      <Stack gap={3}>{err ? <Banner tone="danger" body={err} /> : null}
        <TextField label={L({ en: 'Title (English)', ar: 'العنوان (إنجليزي)' })} value={f.title_en} onChangeText={(v) => set({ title_en: v })} /><TextField label={L({ en: 'Title (Arabic)', ar: 'العنوان (عربي)' })} value={f.title_ar} onChangeText={(v) => set({ title_ar: v })} />
        <TextField label={L({ en: 'Text (English)', ar: 'النص (إنجليزي)' })} value={f.body_en} onChangeText={(v) => set({ body_en: v })} multiline /><TextField label={L({ en: 'Text (Arabic)', ar: 'النص (عربي)' })} value={f.body_ar} onChangeText={(v) => set({ body_ar: v })} multiline />
        <TextField label={L({ en: 'Category', ar: 'التصنيف' })} value={f.category} onChangeText={(v) => set({ category: v })} />
        <Select label={L({ en: 'Who can read it', ar: 'من يستطيع قراءته' })} value={f.audience} onChange={(v) => set({ audience: v as 'staff' | 'public' })} options={[{ value: 'staff', label: L({ en: 'Staff only', ar: 'الموظفون فقط' }) }, { value: 'public', label: L({ en: 'Staff and the public help page', ar: 'الموظفون وصفحة المساعدة العامة' }) }]} />
        {canEdit ? <Select label={L({ en: 'Status', ar: 'الحالة' })} value={f.status} onChange={(v) => set({ status: v as 'draft' | 'published' })} options={[{ value: 'draft', label: L({ en: 'Draft (only editors see it)', ar: 'مسودة (للمحررين فقط)' }) }, { value: 'published', label: L({ en: 'Published', ar: 'منشور' }) }]} /> : null}
      </Stack>
    </Dialog>
  );
}
