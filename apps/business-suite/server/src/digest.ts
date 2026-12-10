import type { Db } from './db.ts';
import { runRpc, type Catalog } from './query.ts';

// money columns of the report fields (stored in fils); kept in step with src/core/reports.ts by a test
export const MONEY_FIELDS = new Set(['annual_revenue', 'amount', 'expected_revenue', 'net', 'vat', 'grand_total']);
const aed = (fils: number) => `AED ${(fils / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export interface ReportDefLite { object: string; columns: string[]; group_by?: string; aggregate?: { fn: string; field?: string } }
export interface ReportOut { rows?: Record<string, unknown>[]; groups?: { key: string; count: number; value: number }[] }
const cell = (field: string, v: unknown) => (v === null || v === undefined || v === '' ? '–' : MONEY_FIELDS.has(field) && typeof v === 'number' ? aed(v) : String(v).replace(/[\r\n]+/g, ' ').slice(0, 80));

/** A plain-text digest: the first 20 groups or 15 rows, and a line saying how much more there is. No links, no attachments. */
export function renderDigest(name: string, def: ReportDefLite, out: ReportOut, labels: Record<string, string>, site: string): { subject: string; body: string } {
  const lines: string[] = [];
  if (out.groups) {
    const money = def.aggregate?.fn !== 'count' && !!def.aggregate?.field && MONEY_FIELDS.has(def.aggregate.field);
    for (const g of out.groups.slice(0, 20)) lines.push(`${(labels[g.key] ?? g.key ?? '–') || '–'}: ${g.count} record(s)${def.aggregate && def.aggregate.fn !== 'count' ? `, ${money ? aed(Number(g.value)) : g.value}` : ''}`);
    if (out.groups.length > 20) lines.push(`… and ${out.groups.length - 20} more group(s)`);
    if (!out.groups.length) lines.push('No records match this report.');
  } else {
    const rows = out.rows ?? []; for (const r of rows.slice(0, 15)) lines.push(def.columns.map((c) => cell(c, r[c])).join(' | '));
    if (rows.length > 15) lines.push(`… and ${rows.length - 15} more row(s)`); if (!rows.length) lines.push('No records match this report.');
  }
  return { subject: `Your report: ${name}`, body: `${name}\n${'-'.repeat(Math.min(60, name.length))}\n${lines.join('\n')}\n\n${site ? `Open it in the app: ${site}/crm/reports\n` : ''}You get this because you subscribed. To stop, open Reports and press Unsubscribe.` };
}

interface Due { id: string; frequency: 'weekly' | 'monthly'; name: string; definition: Record<string, unknown>; auth_user_id: string; email: string; company_id: string }
/** Sends every due subscription once (a week or 28 days after the last), running the report as the subscriber so their own limits apply. */
export async function sendDueDigests(db: Db, cat: Catalog, site = ''): Promise<string> {
  const due = await db.owner(async (q) => (await q(`select s.id, s.frequency, r.name, r.definition, p.auth_user_id, p.email, s.company_id from report_subscription s join report r on r.id = s.report_id join user_profile p on p.id = s.user_id and p.active
    where s.last_sent_on is null or (now() at time zone 'Asia/Dubai')::date - s.last_sent_on >= case s.frequency when 'weekly' then 7 else 28 end`)).rows as Due[]);
  let sent = 0, failed = 0;
  for (const s of due) {
    try {
      const { on_dashboard: _d, ...def } = s.definition as Record<string, unknown> & { on_dashboard?: boolean }; const out = (await runRpc(db, cat, { role: 'authenticated', sub: s.auth_user_id }, 'run_report', { p_def: def })) as ReportOut; const d = def as unknown as ReportDefLite;
      const labels = await db.owner(async (q) => {
        const m: Record<string, string> = {}; const g = d.group_by?.split(':')[0];
        if (g === 'stage_id') for (const r of (await q('select id, name_en from stage_def where company_id = $1', [s.company_id])).rows) m[r.id] = r.name_en;
        if (g?.endsWith('owner_id')) for (const r of (await q('select id, name from user_profile where company_id = $1', [s.company_id])).rows) m[r.id] = r.name;
        if (g === 'account_id') for (const r of (await q('select id, name from account where company_id = $1', [s.company_id])).rows) m[r.id] = r.name;
        return m;
      });
      const mail = renderDigest(s.name, d, out, labels, site);
      await db.owner(async (q) => { await q("insert into email_event (company_id, kind, to_email, payload) values ($1, 'report_digest', $2, $3)", [s.company_id, s.email, { subject: mail.subject, body: mail.body }]); await q("update report_subscription set last_sent_on = (now() at time zone 'Asia/Dubai')::date where id = $1", [s.id]); });
      sent++;
    } catch { failed++; }
  }
  return `${sent} queued, ${failed} failed`;
}
