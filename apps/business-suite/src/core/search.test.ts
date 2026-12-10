import { describe, expect, it } from 'vitest';
import { searchSources, type Source } from './search';

const src = (rows: Record<string, unknown>[]): Source => ({ kind: 'lead', rows, fields: ['first_name', 'last_name', 'company_name', 'email', 'phone'], title: (r) => `${r.first_name} ${r.last_name}`, detail: (r) => String(r.company_name), href: (r) => `/crm/leads/${r.id}` });
const rows = [{ id: '1', first_name: 'Sara', last_name: 'Al Mansoori', company_name: 'Desert Rose Trading', email: 'sara@desertrose.example', phone: '050 123 4567' }, { id: '2', first_name: 'Ahmed', last_name: 'Ali', company_name: 'Falcon Logistics', email: 'a@falcon.example', phone: '' }];
describe('global search', () => {
  it('every word must match; names, company, email; case and spacing do not matter', () => {
    expect(searchSources('sara desert', [src(rows)])[0]!.hits.map((h) => h.id)).toEqual(['1']); expect(searchSources('FALCON', [src(rows)])[0]!.hits[0]!.href).toBe('/crm/leads/2');
    expect(searchSources('sara falcon', [src(rows)])).toEqual([]); expect(searchSources('  ', [src(rows)])).toEqual([]);
  });
  it('a phone number is found whatever the spacing', () => { expect(searchSources('0501234567', [src(rows)])[0]!.hits[0]!.id).toBe('1'); expect(searchSources('9999', [src(rows)])).toEqual([]); });
  it('Arabic spellings are made comparable, and long lists are cut with a count', () => {
    const ar = [{ id: 'a', first_name: 'أحمد', last_name: 'المنصوري', company_name: 'شركة', email: '', phone: '' }]; expect(searchSources('احمد', [src(ar)])[0]!.hits[0]!.id).toBe('a');
    const many = Array.from({ length: 12 }, (_, i) => ({ id: String(i), first_name: 'Test', last_name: String(i), company_name: '', email: '', phone: '' })); const g = searchSources('test', [src(many)])[0]!; expect([g.hits.length, g.more]).toEqual([8, 4]);
  });
});
