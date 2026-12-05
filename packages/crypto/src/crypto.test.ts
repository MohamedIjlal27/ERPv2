import { describe, expect, it } from 'vitest';
import { decryptField, encryptField, maskTail, randomKey, searchHash, timingSafeEqual, unwrapKey, wrapKey } from './index';

describe('field encryption', () => {
  it('round-trips, including Arabic and long text', async () => {
    const k = randomKey();
    for (const text of ['15000', 'هوية: 784-1990-1234567-1', 'x'.repeat(5000), '']) {
      expect(await decryptField(await encryptField(text, k, 'employee:1:salary'), k, 'employee:1:salary')).toBe(text);
    }
  });
  it('uses a fresh IV: the same value encrypts differently each time', async () => {
    const k = randomKey();
    const a = await encryptField('15000', k, 'x'); const b = await encryptField('15000', k, 'x');
    expect(a).not.toBe(b);
    expect(a.startsWith('v1.')).toBe(true);
  });
  it('refuses a wrong key, a tampered value and a ciphertext moved to another field', async () => {
    const k = randomKey();
    const t = await encryptField('15000', k, 'employee:1:salary');
    await expect(decryptField(t, randomKey(), 'employee:1:salary')).rejects.toThrow('DECRYPT_FAILED');
    await expect(decryptField(t, k, 'employee:2:salary')).rejects.toThrow('DECRYPT_FAILED');
    await expect(decryptField(t, k, 'employee:1:visa')).rejects.toThrow('DECRYPT_FAILED');
    const parts = t.split('.'); parts[2] = parts[2]!.slice(0, -2) + (parts[2]!.endsWith('AA') ? 'BB' : 'AA');
    await expect(decryptField(parts.join('.'), k, 'employee:1:salary')).rejects.toThrow('DECRYPT_FAILED');
    await expect(decryptField('garbage', k, 'x')).rejects.toThrow('DECRYPT_FAILED');
  });
  it('rejects keys of the wrong length', async () => {
    await expect(encryptField('x', new Uint8Array(16), 'a')).rejects.toThrow('KEY_LENGTH');
  });
  it('wraps a tenant data key with the master key, bound to the tenant', async () => {
    const master = randomKey(); const data = randomKey();
    const w = await wrapKey(data, master, 'company-1');
    expect(await unwrapKey(w, master, 'company-1')).toEqual(data);
    await expect(unwrapKey(w, master, 'company-2')).rejects.toThrow('DECRYPT_FAILED');
  });
  it('searchHash is stable per key and ignores case, spaces and dashes', async () => {
    const k = randomKey();
    expect(await searchHash('784-1990-1234567-1', k)).toBe(await searchHash('784 1990 1234567 1', k));
    expect(await searchHash('A1', k)).toBe(await searchHash('a1', k));
    expect(await searchHash('A1', k)).not.toBe(await searchHash('A1', randomKey()));
  });
  it('timingSafeEqual and maskTail', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
    expect(maskTail('784199012345671')).toBe('•••••••••••5671');
    expect(maskTail('12')).toBe('••');
  });
});
