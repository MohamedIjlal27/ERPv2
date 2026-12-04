import { describe, expect, it } from 'vitest';
import { isPairingCode, maskReceiptTarget, normalizeReceiptTarget } from './receipt';

describe('receipt recipients', () => {
  it('accepts and lowercases real emails, refuses junk', () => {
    expect(normalizeReceiptTarget('email', '  Sara@Example.COM ')).toBe('sara@example.com');
    for (const bad of ['', 'sara', 'a@b', 'a b@c.com', `${'x'.repeat(250)}@a.com`]) expect(normalizeReceiptTarget('email', bad)).toBeNull();
  });
  it('turns the usual UAE ways of typing a mobile into one form', () => {
    for (const v of ['050 123 4567', '0501234567', '501234567', '+971 50 123 4567', '00971501234567', '(050) 123-4567']) expect(normalizeReceiptTarget('sms', v)).toBe('+971501234567');
    expect(normalizeReceiptTarget('sms', '+44 7700 900123')).toBe('+447700900123');
    for (const bad of ['', '123', 'abc', '+0123456789', '05012345']) expect(normalizeReceiptTarget('sms', bad)).toBeNull();
  });
  it('masks recipients for logs', () => {
    expect(maskReceiptTarget('email', 'sara@example.com')).toBe('s•••@example.com');
    expect(maskReceiptTarget('sms', '+971501234567')).toBe('+971 ••• ••• 567');
  });
  it('pairing codes are six digits', () => {
    expect(isPairingCode('123456')).toBe(true);
    for (const bad of ['12345', '1234567', 'abcdef', '12 456']) expect(isPairingCode(bad)).toBe(false);
  });
});
