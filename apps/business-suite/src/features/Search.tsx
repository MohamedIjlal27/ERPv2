import { useState } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import { Pressable, View } from 'react-native';
import { searchSources, type Hit, type Source } from '@/core/search';
import { api, hr, shop } from '@/data';
import { useI18n, type Pair } from '@/i18n';
import { Badge, Card, EmptyState, Skeleton, Stack, Text, TextField } from '@/ui';
import { Page, useLoad } from './common';

const KIND: Record<string, Pair> = { lead: { en: 'Leads', ar: 'العملاء المحتملون' }, account: { en: 'Accounts', ar: 'الحسابات' }, contact: { en: 'Contacts', ar: 'جهات الاتصال' }, opportunity: { en: 'Opportunities', ar: 'الفرص' }, order: { en: 'Shop orders', ar: 'طلبات المتجر' }, customer: { en: 'Shop customers', ar: 'عملاء المتجر' }, employee: { en: 'People', ar: 'الموظفون' }, ticket: { en: 'Tickets', ar: 'التذاكر' }, article: { en: 'Knowledge base', ar: 'قاعدة المعرفة' }, invoice: { en: 'Invoices', ar: 'الفواتير' }, supplier: { en: 'Suppliers', ar: 'الموردون' } };
const HREF: Record<string, (id: string) => string> = { lead: (id) => `/crm/leads/${id}`, account: (id) => `/crm/accounts/${id}`, contact: (id) => `/crm/contacts/${id}`, opportunity: (id) => `/crm/opportunities/${id}`, ticket: () => '/desk', article: () => '/desk/kb', invoice: () => '/books/invoices', order: (id) => `/shop/orders/${id}`, customer: () => '/shop/customers', supplier: () => '/buy' };
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const person = (r: Record<string, unknown>) => [s(r.first_name), s(r.last_name)].filter(Boolean).join(' ');

/** One box over everything the person may see: leads, accounts, contacts, deals, shop orders and customers, people. Each source applies its own access rules, so nothing here can show more than the lists do. */
export function Search() {
  const { L } = useI18n(); const params = useLocalSearchParams<{ q?: string }>(); const [q, setQ] = useState(params.q ?? ''); const title = L({ en: 'Search', ar: 'بحث' });
  const data = useLoad(async () => {
    if (api.searchServer) return [] as Source[];
    const t = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
    const [lead, account, contact, opportunity, orders, customers, people] = await Promise.all([t(api.list('lead')), t(api.list('account')), t(api.list('contact')), t(api.list('opportunity')), t(shop.orders()), t(shop.customers()), t(hr.directory())]);
    const rows = (x: unknown[]) => x as Record<string, unknown>[];
    const src: Source[] = [
      { kind: 'lead', rows: rows(lead), fields: ['first_name', 'last_name', 'company_name', 'email', 'phone', 'mobile'], title: person, detail: (r) => s(r.company_name), href: (r) => `/crm/leads/${r.id}` },
      { kind: 'account', rows: rows(account), fields: ['name', 'website', 'phone', 'trn'], title: (r) => s(r.name), detail: (r) => s(r.industry), href: (r) => `/crm/accounts/${r.id}` },
      { kind: 'contact', rows: rows(contact), fields: ['first_name', 'last_name', 'email', 'phone', 'mobile', 'title'], title: person, detail: (r) => s(r.email), href: (r) => `/crm/contacts/${r.id}` },
      { kind: 'opportunity', rows: rows(opportunity), fields: ['name'], title: (r) => s(r.name), detail: () => '', href: (r) => `/crm/opportunities/${r.id}` },
      { kind: 'order', rows: rows(orders), fields: ['number', 'note'], title: (r) => s(r.number), detail: (r) => s(r.status), href: (r) => `/shop/orders/${r.id}` },
      { kind: 'customer', rows: rows(customers), fields: ['name', 'email', 'phone'], title: (r) => s(r.name), detail: (r) => s(r.email), href: () => '/shop/customers' },
      { kind: 'employee', rows: rows(people), fields: ['name_en', 'name_ar', 'number', 'work_email'], title: (r) => s(r.name_en), detail: (r) => s(r.work_email), href: (r) => `/hr/employees/${r.id}` },
    ];
    return src;
  }, []);
  // database mode: the server finds and ranks; the demo store keeps the in-browser search above
  const server = useLoad(async () => (api.searchServer && q.trim() ? api.searchServer(q) : null), [q]);
  const serverGroups = server.data ? Object.values(server.data.reduce<Record<string, { kind: string; hits: Hit[]; more: number }>>((m, h) => { (m[h.kind] ??= { kind: h.kind, hits: [], more: 0 }).hits.push({ ...h, href: (HREF[h.kind] ?? (() => '/'))(h.id) }); return m; }, {})) : null;
  const groups = serverGroups ?? (data.data ? searchSources(q, data.data) : []);
  return (
    <Page title={title} narrow>
      <TextField label={L({ en: 'Search people, companies, leads, orders…', ar: 'ابحث عن أشخاص وشركات وعملاء محتملين وطلبات…' })} value={q} onChangeText={setQ} testID="global-search" />
      {data.loading && !api.searchServer ? <Skeleton height={120} /> : !q.trim() ? <Text tone="text-muted">{L({ en: 'Type a name, an email, a phone number or an order number. You only find what you are allowed to see.', ar: 'اكتب اسمًا أو بريدًا أو رقم هاتف أو رقم طلب. لا تجد إلا ما يُسمح لك برؤيته.' })}</Text> : groups.length ? (
        <Stack gap={3}>{groups.map((g) => (
          <Card key={g.kind} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><Text variant="h3" level={2}>{L(KIND[g.kind] ?? { en: g.kind, ar: g.kind })}</Text>{g.more ? <Badge label={`+${g.more}`} /> : null}</View>
            {g.hits.map((h) => <Link key={h.id} href={h.href as never} asChild><Pressable role="link" style={{ minHeight: 44, justifyContent: 'center' }}><Text weight="600" tone="accent">{h.title}</Text>{h.detail ? <Text variant="caption" tone="text-muted">{h.detail}</Text> : null}</Pressable></Link>)}
          </Card>))}</Stack>
      ) : <EmptyState title={L({ en: 'Nothing found', ar: 'لا نتائج' })} body={L({ en: 'Check the spelling, or try fewer words.', ar: 'تحقق من الإملاء أو جرّب كلمات أقل.' })} />}
    </Page>
  );
}
