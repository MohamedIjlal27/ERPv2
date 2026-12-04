/** Where a receipt can be sent. Delivery needs a real email/SMS provider; until one is connected it is queued and logged. */
export type ReceiptChannel = 'email' | 'sms';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Cleans a recipient and returns it in one canonical form, or null if it cannot be a real address.
 * Phones are stored as +E.164; UAE numbers may be typed as 05x xxx xxxx, 5x xxx xxxx, 00971… or +971….
 */
export function normalizeReceiptTarget(channel: ReceiptChannel, raw: string): string | null {
  const v = raw.trim();
  if (channel === 'email') return v.length <= 254 && EMAIL.test(v) ? v.toLowerCase() : null;
  let d = v.replace(/[\s().-]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  if (/^05\d{8}$/.test(d)) d = `+971${d.slice(1)}`;
  else if (/^5\d{8}$/.test(d)) d = `+971${d}`;
  return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
}

/** What staff and logs may show: enough to recognise the address, never the whole thing. */
export function maskReceiptTarget(channel: ReceiptChannel, target: string): string {
  if (channel === 'email') {
    const [local = '', domain = ''] = target.split('@');
    return `${local.slice(0, 1)}•••@${domain}`;
  }
  return `${target.slice(0, 4)} ••• ••• ${target.slice(-3)}`;
}

/** The pairing code a new device types in: 6 digits, valid 15 minutes, one use. */
export const PAIRING_TTL_MS = 15 * 60_000;
export const isPairingCode = (s: string) => /^\d{6}$/.test(s);
