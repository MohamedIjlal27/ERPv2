import type { MsgChannel } from '@/data/growthTypes';

/** {{first_name}}, {{last_name}} and {{company}} are filled from the person; a missing first name reads "there". Same rule as the database function msg_render. */
export const render = (body: string, v: { first_name?: string; last_name?: string; company?: string }) =>
  body.replace(/\{\{first_name\}\}/g, v.first_name?.trim() || 'there').replace(/\{\{last_name\}\}/g, v.last_name ?? '').replace(/\{\{company\}\}/g, v.company ?? '');
export const PLACEHOLDERS = ['{{first_name}}', '{{last_name}}', '{{company}}'];
const digits = (s: string) => s.replace(/\D/g, '');
/** the same person on a phone channel may write their number with spaces or a plus; emails ignore case */
export const sameHandle = (channel: MsgChannel, a: string, b: string) => { const x = a.trim().toLowerCase(); const y = b.trim().toLowerCase(); return x === y || (channel !== 'email' && digits(a).length >= 7 && digits(a) === digits(b)); };
/** the first active flow (in the order given) with a keyword inside the message */
export function matchFlow<F extends { keywords: string[]; active: boolean }>(flows: F[], text: string): F | null {
  const t = text.toLowerCase(); return flows.find((f) => f.active && f.keywords.some((k) => k && t.includes(k))) ?? null;
}
export const cleanKeywords = (s: string) => s.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 20);
