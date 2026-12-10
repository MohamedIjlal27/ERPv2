import { View } from 'react-native';
import { Link } from 'expo-router';
import { dubaiDate } from '@kit/dates';
import { crmOverview, changePct } from '@/core/overview';
import { addDaysIso } from '@/core/hr';
import { api, hr, shop } from '@/data';
import { useI18n } from '@/i18n';
import { Amount, BarChart, Card, Row as HRow, Text } from '@/ui';
import { Page, useLoad } from './common';
import { useSession } from './session';
import { Ltr } from './hr/Hr1';

const safe = <T,>(f: () => Promise<T>): Promise<T | null> => f().catch(() => null);
function Tile({ label, value, href, sub, tone }: { label: string; value: React.ReactNode; href: string; sub?: string; tone?: 'danger' }) {
  return <Link href={href as never}><Card style={{ flexBasis: 200, flexGrow: 1, gap: 2, minHeight: 88 }}><Text variant="caption" tone="text-muted">{label}</Text><Text variant="h2" level={3} tone={tone}>{value}</Text>{sub ? <Text variant="caption" tone="text-muted">{sub}</Text> : null}</Card></Link>;
}

/** One page for the whole business. Each section appears only if the signed-in person may use that module, and shows only what they may see. */
export function Overview() {
  const { L, locale, money } = useI18n(); const { session } = useSession(); const today = dubaiDate(new Date());
  const crm = useLoad(async () => {
    const [opps, stages, leads, acts] = await Promise.all([safe(() => api.list('opportunity')), safe(() => api.stages()), safe(() => api.list('lead')), safe(() => api.list('activity'))]);
    return opps && stages ? crmOverview(opps, stages, leads ?? [], acts ?? [], session?.user.id ?? '', today) : null;
  }, [session?.user.id]);
  const shopData = useLoad(async () => {
    const [cur, prev, orders] = await Promise.all([safe(() => shop.report(addDaysIso(today, -29), today)), safe(() => shop.report(addDaysIso(today, -59), addDaysIso(today, -30))), safe(() => shop.orders())]);
    return cur ? { cur, prev, toShip: orders ? orders.filter((o) => o.status === 'paid' || o.status === 'packed').length : null } : null;
  }, []);
  const people = useLoad(async () => {
    const me = await safe(() => hr.me()); if (!me) return null;
    const [reqs, emps, exp, openings] = await Promise.all([safe(() => hr.leaveRequests()), me.isHr ? safe(() => hr.employees()) : Promise.resolve(null), me.isHr ? safe(() => hr.expiryOverview()) : Promise.resolve(null), me.canRecruit ? safe(() => hr.openings()) : Promise.resolve(null)]);
    return { me, pending: (reqs ?? []).filter((r) => r.status === 'pending' && r.approver_id === me.employeeId).length, headcount: emps ? emps.filter((e) => e.status !== 'left' && !e.anonymised_at).length : null, expiring: exp ? exp.filter((e) => e.days_left <= 30).length : null, openJobs: openings ? openings.filter((o) => o.status === 'open').length : null };
  }, []);
  const c = crm.data; const s = shopData.data; const p = people.data; const nothing = !crm.loading && !shopData.loading && !people.loading && !c && !s && !p;
  const pct = s ? changePct(s.cur.revenue_net_fils, s.prev?.revenue_net_fils ?? 0) : null;
  return (
    <Page title={L({ en: 'Business overview', ar: 'نظرة عامة على العمل' })}>
      {c ? <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Sales', ar: 'المبيعات' })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Tile label={L({ en: 'Open pipeline', ar: 'المسار المفتوح' })} value={<Amount fils={c.open_pipeline_fils} variant="h2" />} sub={`${c.open_deals} ${L({ en: 'open deals', ar: 'صفقات مفتوحة' })}`} href="/crm/opportunities" />
          <Tile label={L({ en: 'Weighted by win chance', ar: 'مرجّح باحتمال الفوز' })} value={<Amount fils={c.weighted_fils} variant="h2" />} href="/crm/forecast" />
          <Tile label={L({ en: 'Won, last 90 days', ar: 'المكسوب، آخر 90 يومًا' })} value={<Amount fils={c.won_90d_fils} variant="h2" />} sub={`${c.won_90d} ${L({ en: 'deals', ar: 'صفقات' })}`} href="/crm/reports" />
          <Tile label={L({ en: 'New leads this week', ar: 'عملاء محتملون جدد هذا الأسبوع' })} value={<Ltr>{c.new_leads_7d}</Ltr>} href="/crm/leads" />
          <Tile label={L({ en: 'My tasks due', ar: 'مهامي المستحقة' })} value={<Ltr>{c.tasks_due}</Ltr>} tone={c.tasks_due ? 'danger' : undefined} href="/crm/today" />
        </View>
        <BarChart title={L({ en: 'Open pipeline by stage', ar: 'المسار المفتوح حسب المرحلة' })} data={c.by_stage.map((x) => ({ label: locale === 'ar' ? x.name_ar : x.name_en, value: x.amount }))} display={money} /></Card> : null}
      {s ? <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'Shop, last 30 days', ar: 'المتجر، آخر 30 يومًا' })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Tile label={L({ en: 'Sales (before VAT)', ar: 'المبيعات (قبل الضريبة)' })} value={<Amount fils={s.cur.revenue_net_fils} variant="h2" />} sub={pct === null ? undefined : `${pct >= 0 ? '+' : ''}${pct}% ${L({ en: 'vs the 30 days before', ar: 'مقارنة بالـ 30 يومًا السابقة' })}`} href="/shop/reports" />
          <Tile label={L({ en: 'Orders paid', ar: 'طلبات مدفوعة' })} value={<Ltr>{s.cur.orders}</Ltr>} href="/shop" />
          {s.toShip !== null ? <Tile label={L({ en: 'To pack or ship', ar: 'للتجهيز أو الشحن' })} value={<Ltr>{s.toShip}</Ltr>} tone={s.toShip ? 'danger' : undefined} href="/shop" /> : null}
          <Tile label={L({ en: 'Low or out of stock', ar: 'منخفض أو نافد' })} value={<Ltr>{s.cur.low_stock.length}</Ltr>} href="/shop/inventory" />
        </View>
        <BarChart title={L({ en: 'Sales by day', ar: 'المبيعات يوميًا' })} data={s.cur.by_day.slice(-14).map((x) => ({ label: x.day.slice(5), value: x.net_fils }))} display={money} /></Card> : null}
      {p ? <Card style={{ gap: 10 }}><Text variant="h3" level={2}>{L({ en: 'People', ar: 'الموظفون' })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Tile label={L({ en: 'Leave waiting for my decision', ar: 'إجازات بانتظار قراري' })} value={<Ltr>{p.pending}</Ltr>} tone={p.pending ? 'danger' : undefined} href="/hr/leave" />
          {p.headcount !== null ? <Tile label={L({ en: 'People now', ar: 'الموظفون الآن' })} value={<Ltr>{p.headcount}</Ltr>} href="/hr/reports" /> : null}
          {p.expiring !== null ? <Tile label={L({ en: 'Documents expiring in 30 days', ar: 'مستندات تنتهي خلال 30 يومًا' })} value={<Ltr>{p.expiring}</Ltr>} tone={p.expiring ? 'danger' : undefined} href="/hr/expiry" /> : null}
          {p.openJobs !== null ? <Tile label={L({ en: 'Open jobs', ar: 'وظائف مفتوحة' })} value={<Ltr>{p.openJobs}</Ltr>} href="/hr/recruitment" /> : null}
        </View></Card> : null}
      {nothing ? <Card><Text tone="text-muted">{L({ en: 'There is nothing to show yet. Ask your administrator for access to a module.', ar: 'لا يوجد ما يُعرض بعد. اطلب من المسؤول صلاحية الوصول إلى وحدة.' })}</Text></Card> : null}
      <HRow gap={2}><Text variant="caption" tone="text-muted">{L({ en: 'Numbers are read when you open this page. Money is in AED.', ar: 'تُقرأ الأرقام عند فتح الصفحة. المبالغ بالدرهم.' })}</Text></HRow>
    </Page>
  );
}
