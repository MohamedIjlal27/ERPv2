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
  currency: import('@app/core').CurrencyCode;
  vatRateBp: number;
  pricesIncludeVat: boolean;
  tipPresetsBp: number[];
  tipMode: 'individual' | 'pooled';
  minPaymentMinor: Minor;
  reviewUrl: string | null;
  reviewThreshold: number;
  acceptingPayments: boolean;
  /** the venue's own look on guest pages; accent always passes WCAG AA with white text */
  branding?: VenueBranding | null;
}

export interface VenueBranding {
  accent: string;
  tagline: I18nText | null;
  coverUrl: string | null;
  logoUrl: string | null;
}

export interface TablePublic {
  id: string;
  label: string;
  serverFirstName: string | null;
  /** a counter or pool bar: guests get an order number and are told when it is ready */
  kind?: 'table' | 'counter';
}

export interface GuestContext {
  sessionId: string;
  venue: VenuePublic;
  table: TablePublic;
}

export type PayMethod = 'apple_pay' | 'google_pay' | 'card' | 'cash';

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
  /** currency the payment was taken in (history keeps it after a venue changes currency) */
  currency?: string;
}

export interface ReserveInput {
  billId: string;
  billVersion: number;
  mode: SplitMode;
  shareMinor: Minor;
  tipMinor: Minor;
  items?: (ItemClaim & { amountMinor: Minor })[];
  idempotencyKey: string;
  /** server recomputes the member discount from the signed-in diner; never trusted from the client */
  applyMemberDiscount?: boolean;
  /** points to spend on this payment (1 point = 1 fil); server checks the balance */
  redeemPoints?: number;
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
  /** https image; uploads go to storage in Supabase */
  photoUrl?: string | null;
  /** when it can be ordered, venue time. Guest reads get the effective schedule (item, else category). */
  schedule?: import('@app/core').MenuSchedule;
  /** "goes well with" suggestions shown in the cart, max 3 */
  upsellIds?: string[];
}
export interface MenuCategory {
  id: string;
  name: I18nText;
  items: MenuItem[];
  schedule?: import('@app/core').MenuSchedule;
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
  /** S94 demo request from the marketing site */
  createLead(l: LeadInput): Promise<{ ok: true }>;
  /** F5: guest prefers the card machine; alerts the table's server */
  askForCardMachine(tableId: string): Promise<void>;
  /** F6: guest reports a problem with a payment; returns a case reference */
  reportProblem(attemptId: string, reason: 'charged_wrong' | 'charged_twice' | 'discount_missing' | 'other', text: string): Promise<{ caseRef: string }>;
  reserveLink(code: string, amountMinor: Minor, payer: { name: string; phone: string }, idempotencyKey: string): Promise<Attempt>;
}

// ---------------------------------------------------------------- dashboard
import type { StaffRole, VenueSettingsInput } from '@app/core';

export type Range = 'today' | '7d' | '30d';

export interface StaffSession {
  staffId: string;
  name: string;
  /** role at the active venue */
  role: StaffRole;
  venueId: string;
  venueName: string;
  /** every venue this person works at, with their role there (RLS: staff_roles per venue) */
  venues: { venueId: string; name: string; role: StaffRole }[];
}

// ---------------------------------------------------------------- POS (S65)
export type PosProviderId = 'none' | 'fake' | 'foodics' | 'oracle_simphony' | 'toast' | 'lightspeed' | 'revel';

export interface PosProviderInfo {
  id: Exclude<PosProviderId, 'none'>;
  name: string;
  /** 'demo' = fake adapter that works here; 'partner_required' = interface only, needs a partner agreement + credentials */
  availability: 'demo' | 'partner_required';
  auth: 'none' | 'oauth' | 'api_key' | 'on_prem_agent';
}

export interface PosSettings {
  provider: PosProviderId;
  status: 'not_connected' | 'connected' | 'error';
  locationRef: string | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  options: { autoCloseWhenPaid: boolean; postTipsToPos: boolean; syncMenu: boolean };
  log: { at: string; level: 'info' | 'error'; text: string }[];
}

/**
 * What every POS integration implements (server side, per venue). The demo ships FakePos only;
 * Foodics / Oracle Simphony / Toast / Lightspeed / Revel adapters need each partner's programme and credentials.
 */
export interface PosAdapter {
  readonly id: Exclude<PosProviderId, 'none'>;
  /** verify credentials and return the POS location the venue picked */
  connect(i: { locationRef: string; credentialRef: string | null }): Promise<{ ok: true } | { ok: false; error: string }>;
  /** open bills for the venue's tables, with line items (POS → us) */
  fetchOpenBills(): Promise<{ posBillRef: string; tableRef: string; items: { posLineRef: string; name: string; qty: number; unitPriceMinor: Minor }[] }[]>;
  /** a captured guest payment (us → POS), so the POS shows the table as paid */
  postPayment(p: { posBillRef: string; amountMinor: Minor; tipMinor: Minor; method: string; reference: string }): Promise<void>;
  /** an order placed from the table (us → POS kitchen) */
  pushOrder(o: { tableRef: string; lines: { posItemRef: string | null; name: string; qty: number; notes: string | null }[] }): Promise<{ posOrderRef: string }>;
  /** menu items, prices and availability (POS → us) */
  fetchMenu(): Promise<{ posItemRef: string; name: string; priceMinor: Minor; available: boolean }[]>;
}

export interface PaymentRow {
  id: string;
  at: string;
  tableLabel: string | null;
  linkCode: string | null;
  channel: 'qr' | 'link' | 'terminal' | 'pos';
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
  currency?: string;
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

export type DeviceKind = 'softpos_phone' | 'card_reader' | 'printer' | 'kitchen_screen';
export interface DeviceRow {
  id: string;
  name: string;
  kind: DeviceKind;
  platform: 'ios' | 'android' | 'web' | null;
  status: 'pairing' | 'active' | 'disabled';
  /** only while status is "pairing": shown once to the person setting the device up */
  pairingCode: string | null;
  pairingExpiresAt: string | null;
  lastSeenAt: string | null;
  /** what is behind it: the demo terminal, or a certified partner adapter */
  adapter: string;
  createdAt: string;
}

export interface ReceiptDelivery {
  id: string;
  at: string;
  channel: import('@app/core').ReceiptChannel;
  /** masked, e.g. s•••@example.com */
  to: string;
  by: string;
  /** "queued" until an email/SMS provider is connected; the demo never sends anything */
  status: 'queued' | 'sent';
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
  /** what this person receives under the venue's rule */
  tipsMinor: Minor;
  /** tips paid on their own tables (the same as tipsMinor when each server keeps their own) */
  ownTipsMinor: Minor;
  tipRateBp: number;
}

export interface TableRow {
  id: string;
  label: string;
  area: string;
  kind?: 'table' | 'counter';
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
  /** send or re-send a receipt for a payment */
  sendPaymentReceipt(paymentId: string, channel: import('@app/core').ReceiptChannel, target: string): Promise<ReceiptDelivery>;
  receiptDeliveries(paymentId: string): Promise<ReceiptDelivery[]>;
  devices(): Promise<DeviceRow[]>;
  /** creates a device in "pairing" with a one-time 6-digit code, valid 15 minutes */
  registerDevice(name: string, kind: DeviceKind): Promise<DeviceRow>;
  renameDevice(id: string, name: string): Promise<void>;
  setDeviceStatus(id: string, status: 'active' | 'disabled'): Promise<void>;
  removeDevice(id: string): Promise<void>;
  tipRules(): Promise<import('@app/core').TipRules>;
  /** owner or manager. Changes how tips are shared from now on; the audit log records it. */
  saveTipRules(r: import('@app/core').TipRules): Promise<void>;
  reviews(range: Range): Promise<ReviewRow[]>;
  listTables(): Promise<TableRow[]>;
  addTable(label: string, area: string, kind?: 'table' | 'counter'): Promise<void>;
  assignServer(tableId: string, staffId: string | null): Promise<void>;
  listStaff(): Promise<StaffRow[]>;
  inviteStaff(name: string, phone: string, role: StaffRole): Promise<void>;
  setRole(staffId: string, role: StaffRole): Promise<void>;
  setActive(staffId: string, active: boolean): Promise<void>;
  getSettings(): Promise<VenueSettingsInput & { venueName: string; trn: string; currency: import('@app/core').CurrencyCode; vatRateBp: number; branding: VenueBranding | null; currencyLockedReason: 'open_bills' | null }>;
  saveSettings(s: VenueSettingsInput): Promise<void>;
  /** owner only; refused while bills are open. Prices keep their face value (no exchange-rate conversion). */
  setCurrency(currency: import('@app/core').CurrencyCode, vatRateBp: number): Promise<{ rescaledItems: number }>;
  /** switch the active venue (multi-venue staff only) */
  switchVenue(venueId: string): Promise<StaffSession>;
  /** UAE e-invoice (PINT AE) for a business customer, sent to the Accredited Service Provider */
  issueBusinessInvoice(paymentId: string, buyer: import('@app/core').EInvoiceParty): Promise<BusinessInvoice>;
  businessInvoices(): Promise<BusinessInvoice[]>;
  /** credit note (type 381) for money refunded on a business-invoiced payment; never more than was refunded */
  issueCreditNote(invoiceNumber: string, amountMinor: Minor, reason: string): Promise<CreditNoteRow>;
  creditNotes(): Promise<CreditNoteRow[]>;
  stock(): Promise<StockView>;
  /** receive (+), waste (-) or count (set the real number); reason required for waste and counts */
  stockAdjust(itemId: string, kind: 'receive' | 'waste' | 'count', qty: number, reason: string): Promise<StockView>;
  saveStockItem(i: { id?: string; name: string; unit: import('@app/core').StockUnit; par: number; onHand?: number }): Promise<StockView>;
  setRecipe(menuItemId: string, lines: import('@app/core').RecipeLine[]): Promise<StockView>;
  posProviders(): PosProviderInfo[];
  posSettings(): Promise<PosSettings>;
  posConnect(provider: Exclude<PosProviderId, 'none'>, locationRef: string): Promise<PosSettings>;
  posDisconnect(): Promise<PosSettings>;
  posSetOptions(o: PosSettings['options']): Promise<PosSettings>;
  posSyncNow(): Promise<PosSettings>;
  setItemAvailable(itemId: string, available: boolean): Promise<void>;
  setItemPrice(itemId: string, priceMinor: Minor): Promise<void>;
  /** the menu as stored (own schedules, not merged), for the editor */
  menuAdmin(): Promise<Menu>;
  /** create (no id) or update an item with its modifier groups; returns the item id */
  saveMenuItem(categoryId: string, draft: import('@app/core').MenuItemDraft): Promise<{ id: string }>;
  /** removes the item from the menu; open bills keep their lines */
  deleteMenuItem(itemId: string): Promise<void>;
  saveCategory(c: { id?: string; name: I18nText; schedule: import('@app/core').MenuSchedule }): Promise<{ id: string }>;
  /** only empty categories */
  deleteCategory(categoryId: string): Promise<void>;
  /** move an item or category one place up (-1) or down (1) */
  moveMenuEntry(kind: 'item' | 'category', id: string, dir: -1 | 1): Promise<void>;
  saveBranding(b: VenueBranding | null): Promise<void>;
  listLinks(): Promise<LinkRow[]>;
  createLink(i: { title: string; description: string | null; amountMinor: Minor | null; minAmountMinor: Minor | null; expiresInDays: number }): Promise<{ code: string }>;
  cancelLink(code: string): Promise<void>;
  audit(): Promise<AuditRow[]>;
  cases(): Promise<CaseRow[]>;
  resolveCase(caseRef: string, note: string): Promise<void>;
  exportCsv(kind: 'payments' | 'tips' | 'recon', range: Range): Promise<string>;
}

// ---------------------------------------------------------------- staff app
export interface FloorTable {
  id: string;
  label: string;
  area: string;
  status: 'free' | 'open' | 'part_paid' | 'attention';
  totalMinor: Minor;
  paidMinor: Minor;
  remainingMinor: Minor;
  minutesOpen: number | null;
  serverName: string | null;
  mine: boolean;
}

export interface StaffNotification {
  id: string;
  at: string;
  type: 'payment' | 'review_low' | 'link_paid' | 'refund' | 'order' | 'assist' | 'case';
  title: string;
  body: string;
  read: boolean;
}

export interface Announcement {
  id: string;
  at: string;
  by: string;
  title: string;
  body: string;
}

export interface Mission {
  id: string;
  title: I18nText;
  current: number;
  target: number;
  unit: 'count' | 'minor';
  endsAt: string;
}

export interface TerminalStartInput {
  tableId: string | null; // null = standalone amount
  billVersion: number | null;
  mode: SplitMode | 'standalone';
  shareMinor: Minor;
  tipMinor: Minor;
  items?: (ItemClaim & { amountMinor: Minor })[];
  idempotencyKey: string;
}

export interface StaffApi {
  floor(): Promise<FloorTable[]>;
  tableBill(tableId: string): Promise<{ table: FloorTable; bill: Bill | null }>;
  terminalStart(i: TerminalStartInput): Promise<Attempt>;
  /** Fake only: the device reports the adapter outcome; a real backend waits for the PSP webhook instead. */
  terminalResult(attemptId: string, result: 'approved' | 'declined' | 'cancelled' | 'timeout'): Promise<Attempt>;
  /** the staff app sends the receipt to the guest from the terminal screen (S40) */
  sendReceipt(attemptId: string, channel: import('@app/core').ReceiptChannel, target: string): Promise<ReceiptDelivery>;
  /** this phone joins the venue's devices with the code shown on the dashboard */
  pairDevice(code: string, platform: 'ios' | 'android' | 'web'): Promise<DeviceRow>;
  notifications(): Promise<StaffNotification[]>;
  markAllRead(): Promise<void>;
  announcements(): Promise<Announcement[]>;
  missions(): Promise<Mission[]>;
  tipPresets(): Promise<number[]>;
  /** Dev only: pretend a guest at this table just paid by QR. */
  simulateGuestPayment(tableId: string): Promise<void>;
}

/** On-device contactless acceptance. Real implementations wrap a certified PSP SDK. */
export interface TerminalAdapter {
  readonly id: string;
  readonly certified: boolean;
  isSupported(): Promise<{ nfc: boolean; reason?: 'no_nfc' | 'nfc_off' | 'not_certified' | 'web' }>;
  collect(i: { attemptId: string; amountMinor: Minor; currency: 'AED' }, opts?: { simulate?: 'approved' | 'declined' | 'timeout' }): Promise<{ result: 'approved' | 'declined' | 'cancelled' | 'timeout'; ref?: string }>;
  cancel(): void;
}

// ---------------------------------------------------------------- orders (M5)
import type { OrderStatus } from '@app/core';

export interface CartLineInput {
  menuItemId: string;
  qty: number;
  modifierIds: string[];
  note?: string;
}

export interface OrderLine {
  name: I18nText;
  qty: number;
  unitPriceMinor: Minor;
  modifiers: I18nText[];
  note: string | null;
}

export interface GuestOrder {
  id: string;
  status: OrderStatus;
  payMode: 'now' | 'later';
  totalMinor: Minor;
  lines: OrderLine[];
  billLineIds: string[];
  tableLabel: string;
  /** counter orders only: the number called out when ready */
  pickupNumber: number | null;
  createdAt: string;
  refundNeeded: boolean;
}

export interface OrderRow extends GuestOrder {
  tableId: string;
  staffName: string | null;
  paidMinor: Minor;
}

export interface OrdersApi {
  placeOrder(tableId: string, lines: CartLineInput[], payMode: 'now' | 'later', idempotencyKey: string): Promise<GuestOrder>;
  getOrder(orderId: string): Promise<GuestOrder>;
  listOrders(f: { scope: 'active' | 'all' }): Promise<OrderRow[]>;
  setOrderStatus(orderId: string, status: OrderStatus): Promise<void>;
}

// ---------------------------------------------------------------- rewards (M9)
export type ConsentPurpose = 'service' | 'marketing' | 'analytics' | 'partner_sharing';

export interface DinerSubscription {
  status: 'trialing' | 'active' | 'past_due' | 'cancelled' | 'expired';
  plan: string;
  priceMinor: Minor;
  trialEnd: string | null;
  periodEnd: string;
  cancelAtPeriodEnd: boolean;
  lastChargeAt: string | null;
  lastRefundAt: string | null;
}

export interface DinerProfile {
  id: string;
  name: string;
  phone: string;
  subscription: DinerSubscription | null;
  isMember: boolean;
  points: number;
  savedMinor: Minor;
  trialUsed: boolean;
}

export interface ConsentState {
  purpose: ConsentPurpose;
  granted: boolean;
  at: string | null;
  policyVersion: string;
}

export interface RewardOffer {
  id: string;
  venueId: string;
  type: 'pct_off_bill' | 'voucher';
  title: I18nText;
  terms: I18nText;
  pctBp: number | null;
  maxDiscountMinor: Minor | null;
  memberOnly: boolean;
  validTo: string | null;
  /** when the offer applies, in venue time (null = always) */
  schedule: { days: number[]; from: string; to: string } | null;
  validNow: boolean;
}

export interface RewardVenue {
  id: string;
  name: I18nText;
  area: I18nText;
  cuisine: I18nText;
  bestOffer: I18nText | null;
  offers: RewardOffer[];
  /** demo only: a QR token on the guest web app for this venue */
  demoTableToken: string | null;
}

export interface VoucherRow {
  id: string;
  offer: RewardOffer;
  venueName: I18nText;
  claimedAt: string;
  status: 'active' | 'redeemed' | 'expired';
}

export interface WalletRow {
  id: string;
  at: string;
  venueName: I18nText;
  kind: 'payment' | 'points_earned' | 'trial' | 'charge';
  amountMinor: Minor;
  discountMinor: Minor;
  points: number;
}

export interface MemberDiscount {
  eligible: boolean;
  reason: 'ok' | 'signed_out' | 'not_member' | 'no_offer' | 'not_now';
  discountMinor: Minor;
  offerTitle: I18nText | null;
  /** spendable points for the signed-in diner (1 point = 1 fil) */
  pointsBalance: number;
}

export interface DinerApi {
  readonly planPriceMinor: Minor;
  readonly trialDays: number;
  readonly policyVersion: string;
  demoDiners(): { id: string; name: string; member: boolean }[];
  session(): DinerProfile | null;
  subscribe(onChange: () => void): Unsubscribe;
  signUp(i: { name: string; phone: string; consents: Record<ConsentPurpose, boolean> }): Promise<DinerProfile>;
  signIn(dinerId: string): Promise<DinerProfile>;
  signOut(): Promise<void>;
  me(): Promise<DinerProfile>;
  startTrial(returnPath: string): Promise<{ redirectUrl: string }>;
  completeCheckout(sessionId: string, approved: boolean): Promise<DinerProfile>;
  cancelSubscription(): Promise<DinerProfile>;
  resumeSubscription(): Promise<DinerProfile>;
  discover(f: { q?: string }): Promise<RewardVenue[]>;
  venue(id: string): Promise<RewardVenue>;
  claimVoucher(offerId: string): Promise<VoucherRow>;
  vouchers(): Promise<VoucherRow[]>;
  wallet(): Promise<WalletRow[]>;
  consents(): Promise<ConsentState[]>;
  setConsent(purpose: Exclude<ConsentPurpose, 'service'>, granted: boolean): Promise<void>;
  exportData(): Promise<string>;
  deleteAccount(): Promise<void>;
  memberDiscount(venueId: string, shareMinor: Minor): Promise<MemberDiscount>;
}

export interface CaseRow {
  ref: string;
  at: string;
  attemptId: string;
  receiptNo: string | null;
  tableLabel: string | null;
  amountMinor: Minor;
  reason: 'charged_wrong' | 'charged_twice' | 'discount_missing' | 'other';
  text: string;
  status: 'open' | 'resolved';
  resolution: string | null;
}

export interface LeadInput {
  name: string;
  venueName: string;
  phone: string;
  email: string;
  city: string;
  tablesBucket: 'none' | '0-10' | '11-20' | '21-40' | '40+';
  products: string[];
  posSystem: string;
  consentContact: boolean;
}

// ---------------------------------------------------------------- Halabill POS
import type { LineDiscount, LineState, PosAction, ReceiptDoc, Station, TicketKind } from '@app/core';

export interface PosSession { staffId: string; name: string; role: StaffRole; venueId: string; venueName: string }

export interface PosTicketLine {
  id: string;
  menuItemId: string | null;
  name: string;
  qty: number;
  unitMinor: Minor;
  modifiers: string[];
  note: string | null;
  seat: number | null;
  course: number;
  station: Station;
  state: LineState;
  discount: LineDiscount | null;
  netMinor: Minor;
  /** rung in while offline, waiting to sync */
  pending?: boolean;
  /** lines from guest QR orders or seeded bills, not entered on this POS */
  external: boolean;
}

export interface PosPayment { id: string; method: PayMethod | null; channel: 'pos' | 'terminal' | 'qr' | 'link'; amountMinor: Minor; tipMinor: Minor; at: string; receiptNo: string | null }

export interface PosTicket {
  id: string;
  kind: TicketKind;
  label: string;
  tableId: string | null;
  version: number;
  guests: number;
  status: 'open' | 'paid' | 'closed';
  lines: PosTicketLine[];
  orderDiscount: LineDiscount | null;
  subtotalMinor: Minor;
  discountMinor: Minor;
  chargesMinor: Minor;
  vatMinor: Minor;
  totalMinor: Minor;
  paidMinor: Minor;
  reservedMinor: Minor;
  remainingMinor: Minor;
  firedCourses: number[];
  openedAt: string;
  openedBy: string;
  payments: PosPayment[];
  /** QR path guests can scan to pay this ticket themselves (dine-in only) */
  guestPayPath: string | null;
}

export interface PosTableTile { tableId: string; label: string; area: string; ticketId: string | null; totalMinor: Minor; remainingMinor: Minor; minutesOpen: number | null; server: string | null; unsent: number }
export interface PosOpenTicket { id: string; kind: TicketKind; label: string; totalMinor: Minor; remainingMinor: Minor; openedAt: string; openedBy: string }

export interface KdsItem { name: string; qty: number; modifiers: string[]; note: string | null; seat: number | null }
export interface KdsTicket { id: string; ticketId: string; label: string; station: Exclude<Station, 'none'>; course: number; createdAt: string; bumpedAt: string | null; server: string; items: KdsItem[] }

export interface PosCashMove { kind: 'float' | 'sale' | 'refund' | 'paid_in' | 'paid_out' | 'no_sale'; amountMinor: Minor; reason: string | null; at: string; by: string }
export interface PosShift {
  id: string;
  openedBy: string;
  openedAt: string;
  closedAt: string | null;
  closedBy: string | null;
  moves: PosCashMove[];
  expectedCashMinor: Minor;
  countedMinor: Minor | null;
  varianceMinor: Minor | null;
  sales: { count: number; cashMinor: Minor; cardMinor: Minor; qrMinor: Minor; tipsMinor: Minor; discountsMinor: Minor; voids: number };
}

export interface PrinterConfig {
  id: string;
  name: string;
  /** what it prints: customer receipts, kitchen tickets or bar tickets */
  role: 'receipt' | 'kitchen' | 'bar';
  /** virtual = on-screen demo printer; browser = system print dialog; usb/serial = Chrome WebUSB / Web Serial; epos = Epson ePOS over the network */
  connection: 'virtual' | 'browser' | 'usb' | 'serial' | 'epos';
  /** IP or host for epos, e.g. 192.168.1.50 */
  address: string | null;
  /** characters per line: 32 (58 mm), 42 or 48 (80 mm) */
  width: 32 | 42 | 48;
  /** a cash drawer is wired to this printer */
  drawer: boolean;
  autoPrint: boolean;
}

export interface StockItem { id: string; name: string; unit: import('@app/core').StockUnit; onHand: number; par: number; status: 'ok' | 'low' | 'out' }
export interface StockMove { at: string; itemId: string; itemName: string; kind: import('@app/core').StockMoveKind; delta: number; reason: string | null; by: string }
export interface StockView {
  items: StockItem[];
  /** menu items with their recipe and how many more can be made */
  dishes: { menuItemId: string; name: string; recipe: import('@app/core').RecipeLine[]; portionsLeft: number | null; autoSoldOut: boolean }[];
  moves: StockMove[];
}

export interface BusinessInvoice {
  number: string;
  paymentId: string;
  issuedAt: string;
  buyer: import('@app/core').EInvoiceParty;
  totalMinor: Minor;
  currency: string;
  /** what the Accredited Service Provider said */
  status: 'accepted' | 'submitted' | 'rejected';
  aspRef: string | null;
  aspMessage: string | null;
  xml: string;
}

export interface CreditNoteRow {
  number: string;
  invoiceNumber: string;
  paymentId: string;
  issuedAt: string;
  totalMinor: Minor;
  currency: string;
  reason: string;
  status: 'accepted' | 'submitted' | 'rejected';
  aspRef: string | null;
  aspMessage: string | null;
  xml: string;
}

export type OpenTicketInput = { kind: 'dine_in'; tableId: string; guests: number } | { kind: 'takeaway'; name: string } | { kind: 'quick' };

/** The Halabill POS (register + kitchen display). Approver PINs are checked server-side; never stored on the device. */
export interface PosApi {
  demoPins(): { name: string; role: StaffRole; pin: string }[];
  deviceVenue(): string;
  setDeviceVenue(venueId: string): void;
  pinSignIn(pin: string): Promise<PosSession>;
  signOut(): void;
  session(): PosSession | null;
  subscribe(onChange: () => void): Unsubscribe;
  /** checks a manager PIN for one action; the register sends the PIN with the action itself */
  checkApprover(pin: string, action: PosAction): Promise<{ name: string; role: StaffRole }>;
  floor(): Promise<PosTableTile[]>;
  openTickets(): Promise<PosOpenTicket[]>;
  openTicket(i: OpenTicketInput): Promise<PosTicket>;
  ticket(id: string): Promise<PosTicket>;
  addLine(ticketId: string, i: { menuItemId: string; modifierIds: string[]; qty: number; note?: string; seat?: number | null; course?: number }): Promise<PosTicket>;
  setQty(ticketId: string, lineId: string, qty: number): Promise<PosTicket>;
  voidLine(ticketId: string, lineId: string, reason: string, approverPin?: string): Promise<PosTicket>;
  discountLine(ticketId: string, lineId: string, d: LineDiscount | null, approverPin?: string): Promise<PosTicket>;
  discountTicket(ticketId: string, d: LineDiscount | null, approverPin?: string): Promise<PosTicket>;
  setLineMeta(ticketId: string, lineId: string, meta: { seat?: number | null; course?: number; note?: string | null }): Promise<PosTicket>;
  send(ticketId: string): Promise<{ ticket: PosTicket; kitchenTickets: number; printed: KdsTicket[] }>;
  fireCourse(ticketId: string, course: number): Promise<{ ticket: PosTicket; kitchenTickets: number; printed: KdsTicket[] }>;
  payCash(ticketId: string, amountMinor: Minor, tenderedMinor: Minor, idempotencyKey: string): Promise<{ ticket: PosTicket; changeMinor: Minor; receiptNo: string; receipt: ReceiptDoc }>;
  payCard(ticketId: string, amountMinor: Minor, tipMinor: Minor, idempotencyKey: string, simulate?: 'approved' | 'declined'): Promise<{ ticket: PosTicket; result: 'approved' | 'declined'; receiptNo: string | null; receipt: ReceiptDoc | null }>;
  /** receipt for a ticket (all payments so far); reprints are marked as copies */
  receipt(ticketId: string): Promise<ReceiptDoc>;
  /** what the register needs to total a ticket while offline (cached on the device) */
  pricing(): Promise<{ charges: import('@app/core').ChargeRule[]; vatRateBp: number; pricesIncludeVat: boolean; currency: string; venueName: string; legalName: string; trn: string }>;
  printers(): Promise<PrinterConfig[]>;
  savePrinter(p: PrinterConfig): Promise<PrinterConfig[]>;
  removePrinter(id: string): Promise<PrinterConfig[]>;
  moveTicket(ticketId: string, toTableId: string): Promise<PosTicket>;
  currentShift(): Promise<PosShift | null>;
  openShift(floatMinor: Minor): Promise<PosShift>;
  cashMove(kind: 'paid_in' | 'paid_out', amountMinor: Minor, reason: string, approverPin?: string): Promise<PosShift>;
  noSale(reason: string, approverPin?: string): Promise<PosShift>;
  closeShift(countedMinor: Minor): Promise<PosShift>;
  kds(station: Exclude<Station, 'none'>): Promise<{ active: KdsTicket[]; recent: KdsTicket[]; allDay: { name: string; qty: number }[] }>;
  bump(kdsId: string): Promise<void>;
  recall(kdsId: string): Promise<void>;
}
