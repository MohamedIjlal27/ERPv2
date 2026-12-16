import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync } from 'node:fs';
import { Readable } from 'node:stream';
import { unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { HttpError } from './shared/handlers.ts';
import type { Actor, Db } from './db.ts';
import { runRpc, type Catalog } from './query.ts';

export const MAX_FILE = 10 * 1024 * 1024;
const OFFICE = ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
export const ALLOWED = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/csv', ...OFFICE];

/** What the bytes really are, whatever the name or the declared type says. Anything else (scripts, pages, SVG, programs) is refused. */
export function sniff(b: Buffer): string | null {
  if (b.length < 4) return null;
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'application/zip';        // an Office file is a zip: checked against its parts below
  if (!b.includes(0) && !/^\s*<(!doctype|html|svg|script|\?xml)/i.test(b.subarray(0, 200).toString('utf8')) && Buffer.from(b.toString('utf8'), 'utf8').equals(b)) return 'text/plain';
  return null;
}
export function checkType(declared: string, b: Buffer): void {
  if (!ALLOWED.includes(declared)) throw new HttpError(415, 'FILE_TYPE_NOT_ALLOWED');
  const real = sniff(b); if (!real) throw new HttpError(415, 'FILE_TYPE_NOT_ALLOWED');
  const ok = real === declared || (real === 'text/plain' && declared === 'text/csv') || (real === 'application/zip' && OFFICE.includes(declared) && b.includes(Buffer.from(declared.includes('word') ? 'word/' : 'xl/')));
  if (!ok) throw new HttpError(415, 'FILE_TYPE_MISMATCH');
}

/** Where the bytes live. The database keeps the rules (who may see a file); a store only keeps and returns bytes by key. */
export interface FileStore { put(key: string, b: Buffer): Promise<void>; remove(key: string): Promise<void>; has(key: string): Promise<boolean>; stream(key: string): Promise<Readable> }
/** Files on local disk under one folder. For several servers or a host with no disk, use DbFileStore (or object storage). */
export class DiskFileStore implements FileStore {
  readonly root: string;
  constructor(root: string) { this.root = resolve(root); mkdirSync(this.root, { recursive: true }); }
  private path(key: string) { const p = resolve(join(this.root, key)); if (!p.startsWith(this.root + sep)) throw new HttpError(400, 'INVALID_INPUT', 'key'); return p; }
  async put(key: string, b: Buffer) { const p = this.path(key); mkdirSync(dirname(p), { recursive: true }); await writeFile(p, b, { flag: 'wx', mode: 0o600 }); }
  async remove(key: string) { await unlink(this.path(key)).catch(() => undefined); }
  async has(key: string) { return existsSync(this.path(key)); }
  async stream(key: string) { return createReadStream(this.path(key)); }
}
/** Files in PostgreSQL (server.file_blob): nothing on disk, so it works on serverless hosts. Each file is read whole, so keep the upload limit small (MAX_FILE_MB). */
export class DbFileStore implements FileStore {
  constructor(private db: Db) {}
  async put(key: string, b: Buffer) { await this.db.owner((q) => q('insert into server.file_blob (key, data) values ($1, $2)', [key, b])); }
  async remove(key: string) { await this.db.owner((q) => q('delete from server.file_blob where key = $1', [key])); }
  async has(key: string) { return (await this.db.owner((q) => q('select 1 from server.file_blob where key = $1', [key]))).rowCount === 1; }
  async stream(key: string) { const r = await this.db.owner((q) => q('select data from server.file_blob where key = $1', [key])); if (!r.rowCount) throw new HttpError(404, 'NOT_FOUND'); return Readable.from([r.rows[0].data as Buffer]); }
}

const asRows = (x: unknown) => (Array.isArray(x) ? x : []) as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
export async function upload(db: Db, cat: Catalog, store: FileStore, actor: Actor, q: { type: string; id: string; name: string; mime: string }, body: Buffer, maxFile = MAX_FILE): Promise<string> {
  if (!body.length) throw new HttpError(400, 'INVALID_INPUT', 'empty file'); if (body.length > maxFile) throw new HttpError(413, 'TOO_LARGE');
  checkType(q.mime, body);
  const key = `${randomUUID().slice(0, 2)}/${randomUUID()}`; const sha = createHash('sha256').update(body).digest('hex');
  const id = (await runRpc(db, cat, actor, 'attachment_add', { p_type: q.type, p_id: q.id, p_name: q.name.replace(/[\u0000-\u001f\\/]/g, '_').slice(0, 200) || 'file', p_mime: q.mime, p_size: body.length, p_sha: sha, p_key: key })) as string;
  try { await store.put(key, body); } catch (e) { await runRpc(db, cat, actor, 'attachment_remove', { p_id: id }).catch(() => undefined); throw e; }
  return id;
}
/** a product photo anyone may see: the first image of an active product in an open shop (the database decides; nothing else is reachable this way) */
export async function openProductImage(db: Db, cat: Catalog, store: FileStore, slug: string, productId: string) {
  if (!/^[a-z0-9-]{3,40}$/.test(slug) || !/^[0-9a-f-]{36}$/.test(productId)) throw new HttpError(404, 'NOT_FOUND');
  const row = asRows(await runRpc(db, cat, { role: 'anon' }, 'shop_product_image', { p_shop: slug, p_product: productId }).catch(() => []))[0];   // a closed or unknown shop is just "not found" here
  if (!row || !(await store.has(row.storage_key))) throw new HttpError(404, 'NOT_FOUND');
  return { mime: String(row.mime), size: Number(row.size_bytes), stream: await store.stream(row.storage_key) };
}
export async function open(db: Db, cat: Catalog, store: FileStore, actor: Actor, id: string) {
  const row = asRows(await runRpc(db, cat, actor, 'attachment_get', { p_id: id }))[0]; if (!row || !(await store.has(row.storage_key))) throw new HttpError(404, 'NOT_FOUND');
  return { name: String(row.name), mime: String(row.mime), size: Number(row.size_bytes), stream: await store.stream(row.storage_key) };
}
export async function remove(db: Db, cat: Catalog, store: FileStore, actor: Actor, id: string): Promise<void> {
  const key = (await runRpc(db, cat, actor, 'attachment_remove', { p_id: id })) as string; await store.remove(key);
}

/** a customer adds a file to their own help request: the private link is the credential, the database checks it (and the daily limit), the server checks type and size */
export async function portalUpload(db: Db, cat: Catalog, store: FileStore, q: { slug: string; number: number; token: string; name: string; mime: string }, body: Buffer, maxFile = MAX_FILE): Promise<string> {
  if (!body.length) throw new HttpError(400, 'INVALID_INPUT', 'empty file'); if (body.length > maxFile) throw new HttpError(413, 'TOO_LARGE');
  checkType(q.mime, body);
  const t = (await runRpc(db, cat, { role: 'service_role' }, 'portal_ticket_file_target', { p_slug: q.slug, p_number: q.number, p_token: q.token })) as { company_id: string; ticket_id: string };
  const key = `${randomUUID().slice(0, 2)}/${randomUUID()}`; const sha = createHash('sha256').update(body).digest('hex'); await store.put(key, body);
  try { return String(await runRpc(db, cat, { role: 'service_role' }, 'inbound_attachment_add', { p_company: t.company_id, p_ticket: t.ticket_id, p_name: q.name.replace(/[\u0000-\u001f\\/]/g, '_').slice(0, 200) || 'file', p_mime: q.mime, p_size: body.length, p_sha: sha, p_key: key })); }
  catch (e) { await store.remove(key).catch(() => undefined); throw e; }
}
