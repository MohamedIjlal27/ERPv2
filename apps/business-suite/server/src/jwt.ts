import { createHmac, timingSafeEqual } from 'node:crypto';
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export interface Claims { sub: string; role: 'authenticated'; sid: string; iat: number; exp: number }
export function sign(claims: Omit<Claims, 'iat' | 'exp'>, secret: string, ttl: number, now = Date.now()): { token: string; claims: Claims } {
  const c: Claims = { ...claims, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + ttl };
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })); const body = b64(JSON.stringify(c));
  return { token: `${head}.${body}.${b64(createHmac('sha256', secret).update(`${head}.${body}`).digest())}`, claims: c };
}
/** Returns the claims, or null for anything wrong (bad shape, bad signature, wrong algorithm, expired). */
export function verify(token: string, secret: string, now = Date.now()): Claims | null {
  const p = token.split('.'); if (p.length !== 3) return null;
  try {
    const head = JSON.parse(Buffer.from(p[0]!, 'base64url').toString()) as { alg?: string }; if (head.alg !== 'HS256') return null;
    const want = createHmac('sha256', secret).update(`${p[0]}.${p[1]}`).digest(); const got = Buffer.from(p[2]!, 'base64url'); if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    const c = JSON.parse(Buffer.from(p[1]!, 'base64url').toString()) as Claims; if (typeof c.sub !== 'string' || typeof c.exp !== 'number' || c.exp * 1000 < now || c.role !== 'authenticated') return null;
    return c;
  } catch { return null; }
}
