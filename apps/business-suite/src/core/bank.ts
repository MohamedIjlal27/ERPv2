import { parseCsv } from './csv';
import { parseAmount } from './money';

export interface BankRow { date: string; description: string; reference: string; amount_fils: number }
const H = { date: /date|تاريخ/i, desc: /desc|detail|narrat|memo|particular|بيان|تفاصيل/i, ref: /ref|cheque|check|رقم/i, amount: /^amount|^value|مبلغ/i, out: /debit|withdraw|paid out|مدين|سحب/i, in: /credit|deposit|paid in|دائن|إيداع/i };

function isoDate(s: string): string | null {
  const t = s.trim(); const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(t); const b = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  const [y, mo, d] = a ? [a[1]!, a[2]!, a[3]!] : b ? [b[3]!, b[2]!, b[1]!] : []; if (!y || !mo || !d) return null;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`; const dt = new Date(`${iso}T00:00:00Z`); return Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso ? null : iso;
}
function signed(s: string): number | null {
  const t = s.trim(); if (!t) return null; const neg = /^\(.*\)$/.test(t) || t.startsWith('-') || /-$/.test(t) || /\bDR\b/i.test(t); const v = parseAmount(t.replace(/[()\-+]|\b(DR|CR)\b/gi, '').trim()); return v === null ? null : neg ? -v : v;
}

/** A bank statement as a CSV: a date column, a description, and either one signed amount column or separate paid-out and paid-in columns. Positive means money in. */
export function parseBankCsv(text: string): { rows: BankRow[]; errors: { line: number; reason: string }[] } {
  const all = parseCsv(text).filter((r) => r.some((c) => c.trim())); const errors: { line: number; reason: string }[] = []; const rows: BankRow[] = [];
  if (all.length < 2) return { rows, errors: [{ line: 1, reason: 'no_rows' }] };
  const head = all[0]!.map((h) => h.trim()); const col = (re: RegExp, skip: number[] = []) => head.findIndex((h, i) => re.test(h) && !skip.includes(i));
  const cd = col(H.date), cs = col(H.desc), cr = col(H.ref, [cd]), ca = col(H.amount), co = ca < 0 ? col(H.out) : -1, ci = ca < 0 ? col(H.in) : -1;
  if (cd < 0 || (ca < 0 && co < 0 && ci < 0)) return { rows, errors: [{ line: 1, reason: 'columns' }] };
  all.slice(1).forEach((r, i) => {
    const line = i + 2; const date = isoDate(r[cd] ?? ''); if (!date) { errors.push({ line, reason: 'date' }); return; }
    let amt: number | null;
    if (ca >= 0) amt = signed(r[ca] ?? ''); else { const o = signed(r[co] ?? '') ?? 0, n = signed(r[ci] ?? '') ?? 0; amt = (r[co] ?? '').trim() || (r[ci] ?? '').trim() ? Math.abs(n) - Math.abs(o) : null; }
    if (amt === null || amt === 0) { errors.push({ line, reason: 'amount' }); return; }
    rows.push({ date, description: (r[cs] ?? '').trim().slice(0, 200), reference: (cr >= 0 ? r[cr] ?? '' : '').trim().slice(0, 80), amount_fils: amt });
  });
  return { rows, errors };
}
