/**
 * Object permissions, record visibility and field-level security. Same rules as the SQL functions
 * has_perm(), can_see() and fls_can_read(); both sides are tested with the same cases.
 */
export type Action = 'read' | 'create' | 'edit' | 'delete' | 'view_all' | 'modify_all' | 'refund' | 'receive' | 'pay' | 'post' | 'admin' | 'complete' | 'log' | 'send' | 'issue';
export type Grants = Partial<Record<Action, boolean>>;
export interface PermissionSet {
  id: string;
  name: string;
  /** per object */
  grants: Record<string, Grants>;
  /** per "object.field" for securable fields */
  fields: Record<string, { read: boolean; edit: boolean }>;
}
export interface Role { id: string; name: string; parentId: string | null }
export interface Principal { id: string; roleId: string | null; isAdmin: boolean; setIds: string[]; active?: boolean }
export interface AccessContext {
  roles: Role[]; sets: PermissionSet[]; users: Pick<Principal, 'id' | 'roleId'>[];
  /** teams whose members share CRM records (see TEAM_OBJECTS) */
  teams?: { id: string; sharing: boolean; memberIds: string[] }[];
  /** per-company securable fields (the base list plus custom fields flagged sensitive); defaults to SECURABLE */
  securable?: Record<string, string[]>;
}

export const ACTIONS: Action[] = ['read', 'create', 'edit', 'delete', 'view_all', 'modify_all'];

/** Fields that can be hidden. Everything else on an object is open to anyone who can read the object. */
export const SECURABLE: Record<string, string[]> = {
  lead: ['annual_revenue', 'rating', 'score'],
  account: ['annual_revenue', 'trn'],
  opportunity: ['amount', 'expected_revenue'],
  quote: ['grand_total', 'discount_bp'],
  product: ['cost'],
};

export function can(user: Principal, ctx: AccessContext, object: string, action: Action): boolean {
  if (user.active === false) return false;
  if (user.isAdmin) return true;
  return ctx.sets.some((s) => user.setIds.includes(s.id) && s.grants[object]?.[action] === true);
}

/** The user's role and every role below it in the hierarchy. */
export function roleSubtree(roles: Role[], roleId: string | null): Set<string> {
  const out = new Set<string>();
  if (!roleId) return out;
  const walk = (id: string) => { if (out.has(id)) return; out.add(id); roles.filter((r) => r.parentId === id).forEach((r) => walk(r.id)); };
  walk(roleId);
  return out;
}

/** the objects whose records team members share; HR, accounting and the rest never use teams */
export const TEAM_OBJECTS = ['lead', 'account', 'contact', 'opportunity', 'quote', 'activity'];
/** Can this user see a record owned by `ownerId`? Own records, subordinates' records, or view_all. Peers and managers' records are private. */
export function canSeeRecord(user: Principal, ctx: AccessContext, object: string, ownerId: string | null): boolean {
  if (!can(user, ctx, object, 'read')) return false;
  if (user.isAdmin || can(user, ctx, object, 'view_all') || can(user, ctx, object, 'modify_all')) return true;
  if (ownerId === null) return false;
  if (ownerId === user.id) return true;
  if (TEAM_OBJECTS.includes(object) && ctx.teams?.some((t) => t.sharing && t.memberIds.includes(user.id) && t.memberIds.includes(ownerId))) return true;
  const owner = ctx.users.find((u) => u.id === ownerId);
  if (!owner?.roleId || !user.roleId) return false;
  const below = roleSubtree(ctx.roles, user.roleId);
  below.delete(user.roleId); // same-role peers are not subordinates
  return below.has(owner.roleId);
}
export function canEditRecord(user: Principal, ctx: AccessContext, object: string, ownerId: string | null): boolean {
  if (!can(user, ctx, object, 'edit')) return false;
  return can(user, ctx, object, 'modify_all') || canSeeRecord(user, ctx, object, ownerId);
}
export function canDeleteRecord(user: Principal, ctx: AccessContext, object: string, ownerId: string | null): boolean {
  if (!can(user, ctx, object, 'delete')) return false;
  return can(user, ctx, object, 'modify_all') || canSeeRecord(user, ctx, object, ownerId);
}

export function fieldAccess(user: Principal, ctx: AccessContext, object: string, field: string): { read: boolean; edit: boolean } {
  if (user.isAdmin) return { read: true, edit: true };
  if (!(ctx.securable ?? SECURABLE)[object]?.includes(field)) return { read: true, edit: true };
  const rules = ctx.sets.filter((s) => user.setIds.includes(s.id)).map((s) => s.fields[`${object}.${field}`]).filter(Boolean);
  const edit = rules.some((r) => r!.edit);
  return { read: edit || rules.some((r) => r!.read), edit };
}

/** Remove fields the user may not read (custom fields are keyed `custom.<key>`). Returns a new object. */
export function maskRecord<T extends Record<string, unknown>>(record: T, object: string, user: Principal, ctx: AccessContext): Partial<T> {
  const out: Record<string, unknown> = { ...record };
  for (const f of (ctx.securable ?? SECURABLE)[object] ?? []) if (!f.startsWith('custom.') && !fieldAccess(user, ctx, object, f).read) delete out[f];
  const custom = out.custom as Record<string, unknown> | undefined;
  if (custom) {
    const keep: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(custom)) if (fieldAccess(user, ctx, object, `custom.${k}`).read) keep[k] = v;
    out.custom = keep;
  }
  return out as Partial<T>;
}

/** Which of the changed fields may this user not write? */
export function forbiddenWrites(changed: string[], object: string, user: Principal, ctx: AccessContext): string[] {
  return changed.filter((f) => !fieldAccess(user, ctx, object, f.startsWith('custom.') ? f : f).edit);
}

/** Securable custom fields are the ones flagged sensitive; they join SECURABLE per company at runtime. */
export function withCustomSecurable(base: Record<string, string[]>, defs: { object: string; key: string; sensitive: boolean }[]): Record<string, string[]> {
  const out: Record<string, string[]> = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, [...v]]));
  for (const d of defs) if (d.sensitive) (out[d.object] ??= []).push(`custom.${d.key}`);
  return out;
}
