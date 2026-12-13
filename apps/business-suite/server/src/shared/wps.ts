// Draft WPS salary file (SIF) builder for the server function. A standalone copy of the builder in src/core/hr.ts (functions are bundled on their own);
// a unit test checks the two give the same file. FORMAT TO VERIFY with your bank and MOHRE before anyone uploads it.
export interface SifLine { labour_card: string; bank_routing: string; iban: string; basic_fils: number; allowances_fils: number; deductions_fils: number; unpaid_days: number }
export interface SifInput { establishment_id: string; employer_routing: string; month: string; lines: SifLine[]; now: Date; reference?: string }
export interface SifProblem { line: number; field: string; code: 'REQUIRED' | 'BAD_IBAN' | 'BAD_CARD' | 'BAD_ROUTING' | 'NEGATIVE' }

const parse = (d: string) => { const [y, m, day] = d.split('-').map(Number) as [number, number, number]; return Date.UTC(y, m - 1, day); };
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((parse(b) - parse(a)) / 86_400_000);
const addDays = (d: string, n: number) => fmt(parse(d) + n * 86_400_000);
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const addMonth = (d: string) => { const [y, m] = d.split('-').map(Number) as [number, number]; return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };
const aed = (fils: number) => (fils / 100).toFixed(2);

export function validateSif(i: SifInput): SifProblem[] {
  const out: SifProblem[] = [];
  if (!/^\d{1,13}$/.test(i.establishment_id)) out.push({ line: 0, field: 'establishment_id', code: 'REQUIRED' });
  if (!/^\d{9}$/.test(i.employer_routing)) out.push({ line: 0, field: 'employer_routing', code: 'BAD_ROUTING' });
  i.lines.forEach((l, n) => {
    if (!/^\d{14}$/.test(l.labour_card)) out.push({ line: n + 1, field: 'labour_card', code: l.labour_card ? 'BAD_CARD' : 'REQUIRED' });
    if (!/^AE\d{21}$/.test(l.iban.replace(/\s/g, ''))) out.push({ line: n + 1, field: 'iban', code: l.iban ? 'BAD_IBAN' : 'REQUIRED' });
    if (!/^\d{9}$/.test(l.bank_routing)) out.push({ line: n + 1, field: 'bank_routing', code: l.bank_routing ? 'BAD_ROUTING' : 'REQUIRED' });
    if (l.basic_fils + l.allowances_fils - l.deductions_fils < 0) out.push({ line: n + 1, field: 'net', code: 'NEGATIVE' });
  });
  return out;
}
export function buildSif(i: SifInput): { file: string; total_fils: number; count: number } {
  const problems = validateSif(i); if (problems.length) throw Object.assign(new Error('INVALID_SIF'), { problems });
  const start = monthStart(i.month); const end = addDays(addMonth(start), -1); const period = daysBetween(start, end) + 1; let total = 0;
  const rows = i.lines.map((l) => { const net = l.basic_fils + l.allowances_fils - l.deductions_fils; total += net; return ['EDR', l.labour_card, l.bank_routing, l.iban.replace(/\s/g, ''), start, end, String(period), aed(net), '0.00', String(l.unpaid_days)].join(','); });
  const iso = i.now.toISOString();
  const scr = ['SCR', i.establishment_id, i.employer_routing, iso.slice(0, 10), iso.slice(11, 13) + iso.slice(14, 16), `${start.slice(5, 7)}${start.slice(0, 4)}`, String(rows.length), aed(total), 'AED', i.reference ?? ''].join(',');
  return { file: [...rows, scr].join('\n') + '\n', total_fils: total, count: rows.length };
}
