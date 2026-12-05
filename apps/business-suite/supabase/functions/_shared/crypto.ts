/**
 * Generic field-encryption helpers (no product logic). AES-256-GCM through Web Crypto, so it runs in Node 20+, Edge Functions and browsers.
 * Envelope idea: a random 32-byte DATA key per tenant encrypts fields; a MASTER key (held in a vault or KMS, never in a client)
 * wraps the data key for storage. The `aad` string (for example "employee:<id>:salary") is authenticated: a ciphertext copied to another
 * record or field fails to decrypt.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();
const VERSION = 'v1';

export const b64u = {
  encode(bytes: Uint8Array): string {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  decode(text: string): Uint8Array {
    const pad = text.length % 4 === 0 ? '' : '='.repeat(4 - (text.length % 4));
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + pad);
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

const subtle = () => {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.subtle) throw new Error('CRYPTO_UNAVAILABLE');
  return c;
};

export function randomKey(): Uint8Array {
  return subtle().getRandomValues(new Uint8Array(32));
}

async function aesKey(raw: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  if (raw.length !== 32) throw new Error('KEY_LENGTH');
  return subtle().subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, usage);
}

/** Returns "v1.<iv>.<ciphertext+tag>" (url-safe base64). A fresh random IV every call: equal inputs give different outputs. */
export async function encryptField(plaintext: string, key: Uint8Array, aad: string): Promise<string> {
  const iv = subtle().getRandomValues(new Uint8Array(12));
  const ct = await subtle().subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: enc.encode(aad) as BufferSource }, await aesKey(key, ['encrypt']), enc.encode(plaintext) as BufferSource);
  return `${VERSION}.${b64u.encode(iv)}.${b64u.encode(new Uint8Array(ct))}`;
}

/** Throws `DECRYPT_FAILED` for a wrong key, a changed ciphertext or a different `aad`. Never returns partial data. */
export async function decryptField(token: string, key: Uint8Array, aad: string): Promise<string> {
  const [v, iv, ct] = token.split('.');
  if (v !== VERSION || !iv || !ct) throw new Error('DECRYPT_FAILED');
  try {
    const pt = await subtle().subtle.decrypt({ name: 'AES-GCM', iv: b64u.decode(iv) as BufferSource, additionalData: enc.encode(aad) as BufferSource }, await aesKey(key, ['decrypt']), b64u.decode(ct) as BufferSource);
    return dec.decode(pt);
  } catch {
    throw new Error('DECRYPT_FAILED');
  }
}

/** Wrap a tenant data key with the master key for storage. */
export const wrapKey = (dataKey: Uint8Array, masterKey: Uint8Array, tenantId: string) => encryptField(b64u.encode(dataKey), masterKey, `datakey:${tenantId}`);
export async function unwrapKey(wrapped: string, masterKey: Uint8Array, tenantId: string): Promise<Uint8Array> {
  return b64u.decode(await decryptField(wrapped, masterKey, `datakey:${tenantId}`));
}

/** Keyed hash for exact-match search on an encrypted field (for example "does this Emirates ID already exist"). Normalises case and spaces and dashes. */
export async function searchHash(value: string, key: Uint8Array): Promise<string> {
  const k = await subtle().subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await subtle().subtle.sign('HMAC', k, enc.encode(value.toLowerCase().replace(/[\s-]/g, '')) as BufferSource);
  return b64u.encode(new Uint8Array(sig));
}

/** Compare two strings without leaking where they differ. */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = enc.encode(a); const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** "784-1990-1234567-1" -> "•••••••••••••567-1" style display: keep only the last `visible` characters. */
export function maskTail(value: string, visible = 4): string {
  const v = value.trim();
  return v.length <= visible ? '•'.repeat(v.length) : `${'•'.repeat(v.length - visible)}${v.slice(-visible)}`;
}
