import { describe, expect, it } from 'vitest';
import { applyLayout, pickLayout, type Layout } from './layout';
import type { FieldDef } from '@/features/crm/config';

const f = (key: string, required = false): FieldDef => ({ key, label: { en: key, ar: key }, type: 'text', required });
const fields = [f('last_name', true), f('email'), f('city'), f('notes')];
describe('page layouts', () => {
  it('orders, hides, requires and headlines; unlisted fields follow; built-in required fields cannot be hidden or relaxed', () => {
    const l: Layout = { object: 'lead', role_id: null, fields: [{ key: 'email', required: true, heading_en: 'Contact', heading_ar: 'التواصل' }, { key: 'last_name', hidden: true }, { key: 'city', hidden: true }] };
    const out = applyLayout(fields, l);
    expect(out.map((x) => x.key)).toEqual(['email', 'last_name', 'notes']); expect(out[0]!.required).toBe(true); expect(out[0]!.heading).toEqual({ en: 'Contact', ar: 'التواصل' }); expect(out[1]!.required).toBe(true);
    expect(applyLayout(fields, undefined)).toBe(fields); expect(applyLayout(fields, { object: 'lead', role_id: null, fields: [{ key: 'ghost' }, { key: 'notes' }] }).map((x) => x.key)).toEqual(['notes', 'last_name', 'email', 'city']);
  });
  it('a role layout wins over the default', () => {
    const ls: Layout[] = [{ object: 'lead', role_id: null, fields: [] }, { object: 'lead', role_id: 'r1', fields: [] }, { object: 'account', role_id: 'r1', fields: [] }];
    expect(pickLayout(ls, 'lead', 'r1')?.role_id).toBe('r1'); expect(pickLayout(ls, 'lead', 'r2')?.role_id).toBeNull(); expect(pickLayout(ls, 'contact', 'r1')).toBeUndefined(); expect(pickLayout(ls, 'lead', null)?.role_id).toBeNull();
  });
});
