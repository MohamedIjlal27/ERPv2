import { isValidYmd, westernDigits } from '@kit/dates';
import { normalizeEmail } from './leads';
import { parseAmount } from './money';

/** RFC 4180 CSV: quotes, escaped quotes, CR/LF/CRLF, a leading BOM; the delimiter (comma, semicolon or tab) is detected from the header line. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r\n|\r|\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Spreadsheet programs run cells that start with = + - @ as formulas. Exports prefix such cells with an apostrophe so imported data cannot attack whoever opens the file. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: unknown[][]): string => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

export interface ImportField { key: string; label: { en: string; ar: string }; required: boolean; type: 'text' | 'email' | 'phone' | 'number' | 'money' | 'date' | 'bool'; synonyms: string[]; max?: number }
export const IMPORT_FIELDS: Record<string, ImportField[]> = {
  lead: [
    { key: 'first_name', label: { en: 'First name', ar: 'الاسم الأول' }, required: false, type: 'text', synonyms: ['first name', 'firstname', 'given name', 'الاسم الاول', 'الاسم الأول'] },
    { key: 'last_name', label: { en: 'Last name', ar: 'اسم العائلة' }, required: true, type: 'text', synonyms: ['last name', 'lastname', 'surname', 'family name', 'اسم العائلة', 'الاسم الاخير'] },
    { key: 'company_name', label: { en: 'Company', ar: 'الشركة' }, required: true, type: 'text', synonyms: ['company', 'organisation', 'organization', 'company name', 'الشركة', 'اسم الشركة'] },
    { key: 'email', label: { en: 'Email', ar: 'البريد' }, required: false, type: 'email', synonyms: ['email', 'e-mail', 'email address', 'البريد', 'البريد الإلكتروني'] },
    { key: 'phone', label: { en: 'Phone', ar: 'الهاتف' }, required: false, type: 'phone', synonyms: ['phone', 'telephone', 'tel', 'الهاتف'] },
    { key: 'mobile', label: { en: 'Mobile', ar: 'الجوال' }, required: false, type: 'phone', synonyms: ['mobile', 'cell', 'whatsapp', 'الجوال', 'موبايل'] },
    { key: 'title', label: { en: 'Title', ar: 'المسمى' }, required: false, type: 'text', synonyms: ['title', 'job title', 'position', 'المسمى'] },
    { key: 'source', label: { en: 'Source', ar: 'المصدر' }, required: false, type: 'text', synonyms: ['source', 'lead source', 'المصدر'] },
    { key: 'industry', label: { en: 'Industry', ar: 'القطاع' }, required: false, type: 'text', synonyms: ['industry', 'sector', 'القطاع'] },
    { key: 'city', label: { en: 'City', ar: 'المدينة' }, required: false, type: 'text', synonyms: ['city', 'emirate', 'المدينة'] },
    { key: 'employees', label: { en: 'Employees', ar: 'الموظفون' }, required: false, type: 'number', synonyms: ['employees', 'headcount', 'size', 'الموظفون'] },
    { key: 'annual_revenue', label: { en: 'Annual revenue (AED)', ar: 'الإيرادات السنوية (درهم)' }, required: false, type: 'money', synonyms: ['annual revenue', 'revenue', 'الإيرادات'] },
  ],
  contact: [
    { key: 'first_name', label: { en: 'First name', ar: 'الاسم الأول' }, required: false, type: 'text', synonyms: ['first name', 'firstname', 'الاسم الأول'] },
    { key: 'last_name', label: { en: 'Last name', ar: 'اسم العائلة' }, required: true, type: 'text', synonyms: ['last name', 'lastname', 'surname', 'اسم العائلة'] },
    { key: 'email', label: { en: 'Email', ar: 'البريد' }, required: false, type: 'email', synonyms: ['email', 'e-mail', 'البريد'] },
    { key: 'phone', label: { en: 'Phone', ar: 'الهاتف' }, required: false, type: 'phone', synonyms: ['phone', 'tel', 'الهاتف'] },
    { key: 'mobile', label: { en: 'Mobile', ar: 'الجوال' }, required: false, type: 'phone', synonyms: ['mobile', 'cell', 'الجوال'] },
    { key: 'title', label: { en: 'Title', ar: 'المسمى' }, required: false, type: 'text', synonyms: ['title', 'job title', 'المسمى'] },
  ],
  account: [
    { key: 'name', label: { en: 'Account name', ar: 'اسم الحساب' }, required: true, type: 'text', synonyms: ['name', 'account', 'company', 'account name', 'اسم الحساب', 'الشركة'] },
    { key: 'industry', label: { en: 'Industry', ar: 'القطاع' }, required: false, type: 'text', synonyms: ['industry', 'sector', 'القطاع'] },
    { key: 'website', label: { en: 'Website', ar: 'الموقع' }, required: false, type: 'text', synonyms: ['website', 'web', 'url', 'الموقع'] },
    { key: 'phone', label: { en: 'Phone', ar: 'الهاتف' }, required: false, type: 'phone', synonyms: ['phone', 'tel', 'الهاتف'] },
    { key: 'billing_city', label: { en: 'City', ar: 'المدينة' }, required: false, type: 'text', synonyms: ['city', 'billing city', 'المدينة'] },
    { key: 'trn', label: { en: 'TRN', ar: 'الرقم الضريبي' }, required: false, type: 'text', synonyms: ['trn', 'tax registration number', 'vat number', 'الرقم الضريبي'] },
  ],
};

const norm = (s: string) => westernDigits(s).toLowerCase().replace(/[\s_\-.]+/g, ' ').trim();
/** Suggest a column mapping from header names (English or Arabic synonyms). Each file column maps to at most one field and vice versa. */
export function autoMap(header: string[], fields: ImportField[]): (string | null)[] {
  const used = new Set<string>();
  return header.map((h) => {
    const n = norm(h);
    const f = fields.find((x) => !used.has(x.key) && (norm(x.key) === n || norm(x.label.en) === n || norm(x.label.ar) === n || x.synonyms.some((s) => norm(s) === n)));
    if (f) used.add(f.key);
    return f?.key ?? null;
  });
}

export type ImportErrorCode = 'REQUIRED' | 'BAD_EMAIL' | 'BAD_NUMBER' | 'BAD_DATE' | 'BAD_PHONE' | 'TOO_LONG' | 'DUPLICATE_IN_FILE' | 'DUPLICATE_EXISTING';
export interface ImportReport { valid: { line: number; values: Record<string, unknown> }[]; errors: { line: number; field: string; code: ImportErrorCode }[]; total: number }
export const MAX_IMPORT_ROWS = 5000;

/**
 * Dry run: map, convert and check every row without writing anything. `line` is the 1-based line in the file (header is line 1).
 * A row with any error is excluded; the file's errors can be downloaded and fixed. Duplicate emails inside the file or already in the system are flagged.
 */
export function validateImport(object: string, header: string[], rows: string[][], mapping: (string | null)[], existingEmails: Set<string>): ImportReport {
  const fields = IMPORT_FIELDS[object] ?? [];
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const report: ImportReport = { valid: [], errors: [], total: Math.min(rows.length, MAX_IMPORT_ROWS) };
  const seen = new Set<string>();
  rows.slice(0, MAX_IMPORT_ROWS).forEach((cells, idx) => {
    const line = idx + 2; const values: Record<string, unknown> = {}; const errs: ImportReport['errors'] = [];
    mapping.forEach((key, c) => {
      if (!key) return;
      const f = byKey.get(key); if (!f) return;
      const raw = (cells[c] ?? '').trim();
      if (!raw) return;
      if (raw.length > (f.max ?? 255)) { errs.push({ line, field: key, code: 'TOO_LONG' }); return; }
      switch (f.type) {
        case 'email': if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw)) errs.push({ line, field: key, code: 'BAD_EMAIL' }); else values[key] = normalizeEmail(raw); break;
        case 'phone': if (westernDigits(raw).replace(/\D/g, '').length < 7) errs.push({ line, field: key, code: 'BAD_PHONE' }); else values[key] = raw; break;
        case 'number': { const n = Number(westernDigits(raw).replace(/,/g, '')); if (!Number.isInteger(n) || n < 0) errs.push({ line, field: key, code: 'BAD_NUMBER' }); else values[key] = n; break; }
        case 'money': { const m = parseAmount(raw); if (m === null) errs.push({ line, field: key, code: 'BAD_NUMBER' }); else values[key] = m; break; }
        case 'date': { const d = westernDigits(raw); if (!isValidYmd(d)) errs.push({ line, field: key, code: 'BAD_DATE' }); else values[key] = d; break; }
        case 'bool': values[key] = ['1', 'true', 'yes', 'y', 'نعم'].includes(raw.toLowerCase()); break;
        default: values[key] = raw;
      }
    });
    for (const f of fields) if (f.required && !(f.key in values) && !errs.some((e) => e.field === f.key)) errs.push({ line, field: f.key, code: 'REQUIRED' });
    const email = typeof values.email === 'string' ? values.email : '';
    if (email) {
      if (seen.has(email)) errs.push({ line, field: 'email', code: 'DUPLICATE_IN_FILE' });
      else if (existingEmails.has(email)) errs.push({ line, field: 'email', code: 'DUPLICATE_EXISTING' });
      seen.add(email);
    }
    if (errs.length) report.errors.push(...errs); else report.valid.push({ line, values });
  });
  return report;
}
export const errorFile = (r: ImportReport): string => toCsv([['line', 'field', 'problem'], ...r.errors.map((e) => [e.line, e.field, e.code])]);
