/** The small part of a PostgREST-style client the adapter uses. The Node server client satisfies it; tests use a stand-in that talks to a real Postgres. */
export interface SbError { message: string; details?: string | null; code?: string | null; hint?: string | null }
export interface SbResult<T = unknown> { data: T | null; error: SbError | null }
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface SbQuery extends PromiseLike<SbResult<any>> {
  select(columns?: string): SbQuery;
  insert(rows: object | object[]): SbQuery;
  update(patch: object): SbQuery;
  delete(): SbQuery;
  eq(column: string, value: unknown): SbQuery;
  neq(column: string, value: unknown): SbQuery;
  in(column: string, values: unknown[]): SbQuery;
  order(column: string, opts?: { ascending?: boolean }): SbQuery;
  limit(n: number): SbQuery;
  maybeSingle(): SbQuery;
}
export interface SbAuth {
  /** shoppers' sign-in (only the Node server has it) */
  customer?: { requestCode(slug: string, email: string): Promise<{ error: SbError | null }>; verifyCode(slug: string, email: string, token: string): Promise<{ data: { user: { id: string } | null }; error: SbError | null }> };
  signInWithOtp(args: { email: string; options?: { shouldCreateUser?: boolean } }): Promise<{ error: SbError | null }>;
  verifyOtp(args: { email: string; token: string; type: 'email' }): Promise<{ data: { user: { id: string } | null }; error: SbError | null }>;
  getSession(): Promise<{ data: { session: { user: { id: string } } | null } }>;
  signOut(): Promise<{ error: SbError | null }>;
}
export interface SbFiles {
  put(q: { type: string; id: string; name: string; mime: string }, body: ArrayBuffer): Promise<SbResult<{ id: string }>>;
  get(id: string): Promise<{ data: { name: string; blob: Blob } | null; error: SbError | null }>;
  remove(id: string): Promise<SbResult>;
  /** a customer's file on their own help request (no sign-in; the private link is the credential) */
  putPortal(q: { slug: string; number: number; token: string; name: string; mime: string }, body: ArrayBuffer): Promise<SbResult<{ id: string }>>;
}
export interface Sb {
  /** only the Node server has file storage */
  files?: SbFiles;
  from(table: string): SbQuery;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<SbResult<any>>;
  auth: SbAuth;
  functions: { invoke(name: string, opts?: { body?: unknown }): Promise<SbResult<any>> };
}
