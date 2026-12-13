import type { Action, Grants } from '@/core/permissions';
import { ApiError, MODULES, OBJECTS, type SessionInfo } from '../types';
import type { Sb, SbError, SbQuery } from './types';

/** Turns what the database or API said into the one error type the screens understand. */
export function sbError(e: SbError): ApiError {
  const m = e.message ?? '';
  if (/^[A-Z][A-Z0-9_]+$/.test(m)) return new ApiError(m, e.details ?? undefined);
  if (/permission denied|row-level security|not authorized|jwt/i.test(m)) return new ApiError('FORBIDDEN', m);
  if (/signups not allowed|invalid login|token has expired|invalid/i.test(m) && /otp|token|login|signup/i.test(m)) return new ApiError('BAD_CODE', m);
  return new ApiError('UNKNOWN', m);
}

type Raw = { user: SessionInfo['user']; role_name: string; company: SessionInfo['company']; set_grants: Record<string, Grants>[]; field_grants: { object: string; field: string; can_read: boolean; can_edit: boolean }[]; employee_id: string | null };
const raw0 = (r: { data: unknown; error: unknown }) => (r.error ? null : (r.data as Access | null));
const ALL_ON = Object.fromEntries(MODULES.map((m) => [m, { web: true, mobile: true, desktop: true }])) as SessionInfo['modules'];
type Access = { can_manage: boolean; modules: SessionInfo['modules'] };

/** Everything the three adapters share: the client, who is signed in, what they may do, and who to tell when something changed. */
export class SbCtx {
  session: SessionInfo | null = null; employeeId: string | null = null; grants: Record<string, Grants> = {};
  private listeners = new Set<() => void>();
  constructor(readonly sb: Sb) {}
  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  changed() { this.listeners.forEach((f) => f()); }
  get isAdmin() { return !!this.session?.isAdmin; }
  get canManage() { return !!this.session?.canManageAccess; }
  /** same rule as the database: an administrator may do everything, others only what one of their permission sets grants */
  can(object: string, action: Action): boolean { return this.isAdmin || this.grants[object]?.[action] === true; }
  need(object: string, action: Action) { if (!this.session) throw new ApiError('FORBIDDEN', 'signed_out'); if (!this.can(object, action)) throw new ApiError('FORBIDDEN'); }
  me() { if (!this.session) throw new ApiError('FORBIDDEN', 'signed_out'); return this.session; }

  async refresh(): Promise<SessionInfo | null> {
    const { data, error } = await this.sb.rpc('session_info', {});
    if (error) throw sbError(error);
    const acc = raw0(await this.sb.rpc('access_info', {}));
    const raw = data as Raw | null;
    if (!raw) { this.session = null; this.employeeId = null; this.grants = {}; this.fieldGrants = []; this.changed(); return null; }
    const merged: Record<string, Grants> = {};
    for (const g of raw.set_grants) for (const [obj, acts] of Object.entries(g)) merged[obj] = { ...merged[obj], ...Object.fromEntries(Object.entries(acts).filter(([, v]) => v === true)) };
    this.grants = merged; this.employeeId = raw.employee_id; this.fieldGrants = raw.field_grants;
    const can = {} as SessionInfo['can'];
    for (const o of OBJECTS) can[o] = raw.user.is_admin ? { read: true, create: true, edit: true, delete: true, view_all: true, modify_all: true } : { ...merged[o] };
    this.session = { user: raw.user, roleName: raw.role_name, isAdmin: raw.user.is_admin, company: raw.company, can, canManageAccess: raw.user.is_admin || !!acc?.can_manage, modules: acc?.modules ?? ALL_ON };
    this.changed(); return this.session;
  }
  fieldGrants: Raw['field_grants'] = [];
  /** may this person see a protected custom field? (an administrator may) */
  canSeeField(object: string, field: string) { return this.isAdmin || this.fieldGrants.some((f) => f.object === object && f.field === field && (f.can_read || f.can_edit)); }

  async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args); if (error) throw sbError(error); return data as T;
  }
  async q<T = unknown>(query: SbQuery): Promise<T> { const { data, error } = await query; if (error) throw sbError(error); return data as T; }
  /** a write: runs it, then tells the screens to reload */
  async write<T>(f: () => Promise<T>): Promise<T> { const r = await f(); this.changed(); return r; }
  /** an server function; its error body ({ error: CODE, detail }) is turned back into an ApiError */
  async invoke<T = unknown>(name: string, body?: unknown): Promise<T> {
    const { data, error } = await this.sb.functions.invoke(name, { body });
    if (error) {
      let message = error.message; let detail: string | undefined = error.details ?? undefined; const c = (error as { context?: { json?: () => Promise<{ error?: string; detail?: string }> } }).context;
      if (c && typeof c.json === 'function') { try { const j = await c.json(); if (j.error) { message = j.error; detail = j.detail; } } catch { /* keep the generic message */ } }
      throw /^[A-Z][A-Z0-9_]+$/.test(message) ? new ApiError(message, detail) : new ApiError('UNKNOWN', detail ?? message);
    }
    return data as T;
  }
}
