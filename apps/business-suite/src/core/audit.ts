export interface AuditEntry {
  id: string; at: string; actorId: string | null; action: 'create' | 'update' | 'delete' | 'read' | 'convert' | 'move_stage' | 'import' | 'export' | 'login' | 'permission_change' | 'privacy';
  object: string; recordId: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null; note?: string;
}
const IGNORED = new Set(['updated_at', 'version']);
/** Field-by-field changes between two versions of a record. Only changed fields are kept, so the log stays small and readable. */
export function diffRecords(before: Record<string, unknown> | null, after: Record<string, unknown> | null): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b: Record<string, unknown> = {}; const a: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const k of keys) {
    if (IGNORED.has(k)) continue;
    const x = before?.[k]; const y = after?.[k];
    if (JSON.stringify(x) !== JSON.stringify(y)) { if (before && k in before) b[k] = x; if (after && k in after) a[k] = y; }
  }
  return { before: b, after: a };
}
