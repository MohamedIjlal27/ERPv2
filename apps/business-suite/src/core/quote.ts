import { mulBp, roundHalfEven, VAT_RATE_BP, type Fils } from './money';
import type { QuoteStatus } from './records';

export interface LineInput { qty: number; unit_price: Fils; discount_bp: number }
export interface QuoteInput { lines: LineInput[]; discount_bp: number; shipping_fils: Fils; vat_rate_bp?: number }
export interface QuoteTotals { line_nets: Fils[]; subtotal: Fils; discount_total: Fils; shipping: Fils; net: Fils; vat: Fils; grand_total: Fils }
export type QuoteError = 'NO_LINES' | 'BAD_QTY' | 'BAD_PRICE' | 'BAD_DISCOUNT' | 'BAD_SHIPPING';

export function validateQuote(q: QuoteInput): QuoteError[] {
  const e = new Set<QuoteError>();
  if (!q.lines.length) e.add('NO_LINES');
  for (const l of q.lines) {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 100_000) e.add('BAD_QTY');
    if (!Number.isInteger(l.unit_price) || l.unit_price < 0) e.add('BAD_PRICE');
    if (!Number.isInteger(l.discount_bp) || l.discount_bp < 0 || l.discount_bp > 10_000) e.add('BAD_DISCOUNT');
  }
  if (!Number.isInteger(q.discount_bp) || q.discount_bp < 0 || q.discount_bp > 10_000) e.add('BAD_DISCOUNT');
  if (!Number.isInteger(q.shipping_fils) || q.shipping_fils < 0) e.add('BAD_SHIPPING');
  return [...e];
}

/**
 * Quote maths, written once (the SQL function quote_recalc() has the same steps and the same tests).
 * Unit prices exclude VAT. line = qty x price less line discount; order discount applies to the subtotal; shipping is added after the discount;
 * VAT 5% applies to net (subtotal - discount + shipping), rounded half to even to the fil; grand total = net + VAT.
 */
export function quoteTotals(q: QuoteInput): QuoteTotals {
  const line_nets = q.lines.map((l) => roundHalfEven((l.qty * l.unit_price * (10_000 - l.discount_bp)) / 10_000));
  const subtotal = line_nets.reduce((a, b) => a + b, 0);
  const discount_total = mulBp(subtotal, q.discount_bp);
  const net = subtotal - discount_total + q.shipping_fils;
  const vat = mulBp(net, q.vat_rate_bp ?? VAT_RATE_BP);
  return { line_nets, subtotal, discount_total, shipping: q.shipping_fils, net, vat, grand_total: net + vat };
}

const NEXT: Record<QuoteStatus, QuoteStatus[]> = { draft: ['sent', 'rejected'], sent: ['accepted', 'rejected', 'expired', 'draft'], accepted: [], rejected: ['draft'], expired: ['draft'] };
export const canMoveQuote = (from: QuoteStatus, to: QuoteStatus): boolean => NEXT[from].includes(to);
/** Accepted quotes are locked: their lines and discounts cannot change. */
export const quoteEditable = (status: QuoteStatus): boolean => status === 'draft';
export const isExpired = (expires_on: string, today: string, status: QuoteStatus): boolean => (status === 'sent' || status === 'draft') && expires_on < today;
export const quoteNumber = (year: number, seq: number): string => `Q-${year}-${String(seq).padStart(6, '0')}`;
