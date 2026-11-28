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

// ---------------------------------------------------------------- dashboard
import type { StaffRole, VenueSettingsInput } from '@app/core';

export type Range = 'today' | '7d' | '30d';

export interface StaffSession {
  staffId: string;
  name: string;
  role: StaffRole;
  venueName: string;
}

export interface PaymentRow {
  id: string;
  at: string;
  tableLabel: string | null;
  linkCode: string | null;
  channel: 'qr' | 'link' | 'terminal';
  method: PayMethod | null;
  status: Attempt['status'] | 'refunded' | 'part_refunded';
  splitMode: string;
  shareMinor: Minor;
  tipMinor: Minor;
  amountMinor: Minor;
  refundedMinor: Minor;
  staffName: string | null;
  receiptNo: string | null;
  cardLast4: string | null;
  rating: number | null;
}

export interface RefundRow {
  id: string;
  amountMinor: Minor;
  reason: string;
  status: 'pending' | 'succeeded' | 'failed';
  byName: string;
  at: string;
}

export interface PaymentDetail extends PaymentRow {
  refunds: RefundRow[];
  comment: string | null;
}

export interface Overview {
  grossMinor: Minor;
  tipsMinor: Minor;
  refundsMinor: Minor;
  payments: number;
  avgTicketMinor: Minor;
  tipRateBp: number;
  ratingAvg: number | null;
  ratingCount: number;
  openTables: number;
  byDay: { date: string; grossMinor: Minor }[];
  byMethod: { method: string; count: number }[];
}

export interface ReconDay {
  date: string;
  payments: number;
  grossMinor: Minor;
  tipsMinor: Minor;
  refundsMinor: Minor;
  feesMinor: Minor;
  netMinor: Minor;
  posTotalMinor: Minor | null;
  payoutMinor: Minor | null;
  status: 'open' | 'matched' | 'mismatch';
}

export interface TipRow {
  staffId: string | null;
  name: string;
  payments: number;
  tipsMinor: Minor;
  tipRateBp: number;
}

export interface TableRow {
  id: string;
  label: string;
  area: string;
  qrToken: string;
  staffId: string | null;
  staffName: string | null;
  openBill: { totalMinor: Minor; paidMinor: Minor; status: string } | null;
}

export interface StaffRow {
  id: string;
  name: string;
  phone: string;
  role: StaffRole;
  active: boolean;
  tables: number;
}

export interface AuditRow {
  id: string;
  at: string;
  actor: string;
  action: string;
  entity: string;
  detail: string;
}

export interface LinkRow {
  code: string;
  title: string;
  amountMinor: Minor | null;
  paidMinor: Minor;
  expiresAt: string;
  status: 'active' | 'paid' | 'expired' | 'cancelled';
}

export interface ReviewRow {
  id: string;
  at: string;
  rating: number;
  comment: string | null;
  tableLabel: string | null;
  staffName: string | null;
}

export interface DashboardApi {
  demoRoles(): { staffId: string; name: string; role: StaffRole }[];
  signIn(staffId: string): Promise<StaffSession>;
  signOut(): Promise<void>;
  session(): StaffSession | null;
  subscribe(onChange: () => void): Unsubscribe;
  overview(range: Range): Promise<Overview>;
  listPayments(f: { range: Range; status?: string; method?: string; q?: string }): Promise<PaymentRow[]>;
  getPayment(id: string): Promise<PaymentDetail>;
  refund(id: string, amountMinor: Minor, reason: string, idempotencyKey: string): Promise<RefundRow>;
  reconciliation(range: Range): Promise<ReconDay[]>;
  tips(range: Range): Promise<TipRow[]>;
  reviews(range: Range): Promise<ReviewRow[]>;
  listTables(): Promise<TableRow[]>;
  addTable(label: string, area: string): Promise<void>;
  assignServer(tableId: string, staffId: string | null): Promise<void>;
  listStaff(): Promise<StaffRow[]>;
  inviteStaff(name: string, phone: string, role: StaffRole): Promise<void>;
  setRole(staffId: string, role: StaffRole): Promise<void>;
  setActive(staffId: string, active: boolean): Promise<void>;
  getSettings(): Promise<VenueSettingsInput & { venueName: string; trn: string }>;
  saveSettings(s: VenueSettingsInput): Promise<void>;
  setItemAvailable(itemId: string, available: boolean): Promise<void>;
  setItemPrice(itemId: string, priceMinor: Minor): Promise<void>;
  listLinks(): Promise<LinkRow[]>;
  createLink(i: { title: string; description: string | null; amountMinor: Minor | null; minAmountMinor: Minor | null; expiresInDays: number }): Promise<{ code: string }>;
  cancelLink(code: string): Promise<void>;
  audit(): Promise<AuditRow[]>;
  exportCsv(kind: 'payments' | 'tips' | 'recon', range: Range): Promise<string>;
}
