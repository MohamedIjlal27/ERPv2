import type { AttemptStatus, Bill, ItemClaim, Minor, SplitMode } from '@app/core';

export interface I18nText {
  en: string;
  ar?: string;
}

export interface VenuePublic {
  id: string;
  slug: string;
  name: I18nText;
  legalName: string;
  trn: string;
  currency: 'AED';
  vatRateBp: number;
  pricesIncludeVat: boolean;
  tipPresetsBp: number[];
  tipMode: 'individual' | 'pooled';
  minPaymentMinor: Minor;
  reviewUrl: string | null;
  reviewThreshold: number;
  acceptingPayments: boolean;
}

export interface TablePublic {
  id: string;
  label: string;
  serverFirstName: string | null;
}

export interface GuestContext {
  sessionId: string;
  venue: VenuePublic;
  table: TablePublic;
}

export type PayMethod = 'apple_pay' | 'google_pay' | 'card';

export interface Attempt {
  id: string;
  billId: string | null;
  linkId: string | null;
  status: AttemptStatus;
  splitMode: SplitMode | 'link';
  shareMinor: Minor;
  tipMinor: Minor;
  discountMinor: Minor;
  amountMinor: Minor;
  method: PayMethod | null;
  cardLast4: string | null;
  receiptNo: string | null;
  failureCode: string | null;
  reservedUntil: string | null;
  createdAt: string;
  capturedAt: string | null;
}

export interface ReserveInput {
  billId: string;
  billVersion: number;
  mode: SplitMode;
  shareMinor: Minor;
  tipMinor: Minor;
  items?: (ItemClaim & { amountMinor: Minor })[];
  idempotencyKey: string;
}

export interface MenuModifier {
  id: string;
  name: I18nText;
  priceDeltaMinor: Minor;
  available: boolean;
}
export interface MenuModifierGroup {
  id: string;
  name: I18nText;
  min: number;
  max: number;
  modifiers: MenuModifier[];
}
export interface MenuItem {
  id: string;
  name: I18nText;
  description: I18nText;
  priceMinor: Minor;
  allergens: string[];
  tags: string[];
  available: boolean;
  groups: MenuModifierGroup[];
}
export interface MenuCategory {
  id: string;
  name: I18nText;
  items: MenuItem[];
}
export interface Menu {
  venueId: string;
  version: number;
  categories: MenuCategory[];
}

export interface PaymentLinkPublic {
  code: string;
  venue: VenuePublic;
  title: string;
  description: string | null;
  amountMinor: Minor | null;
  minAmountMinor: Minor | null;
  expiresAt: string;
  status: 'active' | 'paid' | 'expired' | 'cancelled';
}

export type Unsubscribe = () => void;

/** The only data contract screens use. Fake now, Supabase in replica-backend. */
export interface DataApi {
  readonly mode: 'fake' | 'supabase';
  guestSession(qrToken: string): Promise<GuestContext>;
  getOpenBill(tableId: string): Promise<Bill | null>;
  subscribeTable(tableId: string, onChange: () => void): Unsubscribe;
  reserve(input: ReserveInput): Promise<Attempt>;
  startPayment(attemptId: string, method: PayMethod, returnPath: string): Promise<{ redirectUrl: string }>;
  getAttempt(attemptId: string): Promise<Attempt>;
  cancelAttempt(attemptId: string): Promise<void>;
  submitReview(attemptId: string, rating: number, comment?: string): Promise<{ externalUrl: string | null }>;
  sendReceipt(attemptId: string, email: string): Promise<void>;
  getMenu(venueId: string): Promise<Menu>;
  getLink(code: string): Promise<PaymentLinkPublic>;
  reserveLink(code: string, amountMinor: Minor, payer: { name: string; phone: string }, idempotencyKey: string): Promise<Attempt>;
}
