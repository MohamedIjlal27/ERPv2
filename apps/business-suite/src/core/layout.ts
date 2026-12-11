import type { FieldDef } from '@/features/crm/config';

/** one line of a saved layout: the field, whether it is hidden or required, and a heading that starts a section above it */
export interface LayoutField { key: string; hidden?: boolean; required?: boolean; heading_en?: string; heading_ar?: string }
export interface Layout { id?: string; object: string; role_id: string | null; fields: LayoutField[]; version?: number }

/** the layout a person gets: their role's, else the default, else none (the built-in order) */
export function pickLayout(layouts: Layout[], object: string, roleId: string | null): Layout | undefined {
  const mine = layouts.filter((l) => l.object === object);
  return (roleId ? mine.find((l) => l.role_id === roleId) : undefined) ?? mine.find((l) => l.role_id === null);
}

/**
 * Order, hide, require and headline the built-in fields. Fields the layout does not mention keep their built-in order after the listed ones, so a new field is never lost.
 * A field that is required by the built-in form cannot be hidden or made optional here: that would let a form save with nothing in it that the system needs.
 */
export function applyLayout(fields: FieldDef[], layout: Layout | undefined): FieldDef[] {
  if (!layout) return fields;
  const byKey = new Map(fields.map((f) => [f.key, f])); const out: FieldDef[] = []; const used = new Set<string>();
  const put = (f: FieldDef, l?: LayoutField) => {
    const base = f.required === true; if (l?.hidden && !base) return;
    out.push({ ...f, required: base || l?.required === true, ...(l && (l.heading_en || l.heading_ar) ? { heading: { en: l.heading_en || l.heading_ar || '', ar: l.heading_ar || l.heading_en || '' } } : {}) });
  };
  for (const l of layout.fields) { const f = byKey.get(l.key); if (f && !used.has(l.key)) { used.add(l.key); put(f, l); } }
  for (const f of fields) if (!used.has(f.key)) put(f);
  return out;
}
