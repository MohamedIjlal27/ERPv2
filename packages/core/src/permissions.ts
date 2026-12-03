/** Mirrors the staff_role enum and the RLS policies in schema.sql. */
export type StaffRole = 'owner' | 'manager' | 'cashier' | 'waiter';

export type Action =
  | 'overview.view'
  | 'payments.view'
  | 'payments.refund'
  | 'recon.view'
  | 'tips.view_all'
  | 'tips.view_own'
  | 'reports.export'
  | 'tables.manage'
  | 'menu.manage'
  | 'menu.toggle_availability'
  | 'links.manage'
  | 'staff.manage'
  | 'staff.grant_owner'
  | 'settings.manage'
  | 'pos.manage'
  | 'venue.currency'
  | 'pos.connect'
  | 'audit.view';

const MATRIX: Record<Action, readonly StaffRole[]> = {
  'overview.view': ['owner', 'manager', 'cashier'],
  'payments.view': ['owner', 'manager', 'cashier', 'waiter'],
  'payments.refund': ['owner', 'manager'],
  'recon.view': ['owner', 'manager', 'cashier'],
  'tips.view_all': ['owner', 'manager', 'cashier'],
  'tips.view_own': ['owner', 'manager', 'cashier', 'waiter'],
  'reports.export': ['owner', 'manager', 'cashier'],
  'tables.manage': ['owner', 'manager'],
  'menu.manage': ['owner', 'manager'],
  'menu.toggle_availability': ['owner', 'manager', 'waiter'],
  'links.manage': ['owner', 'manager', 'cashier'],
  'staff.manage': ['owner', 'manager'],
  'staff.grant_owner': ['owner'],
  'settings.manage': ['owner', 'manager'],
  'pos.manage': ['owner', 'manager'],
  /** currency and VAT rate change how every amount is read: owner only */
  'venue.currency': ['owner'],
  /** connecting or disconnecting a POS changes where bills come from: owner only */
  'pos.connect': ['owner'],
  'audit.view': ['owner', 'manager'],
};

export function can(role: StaffRole | null | undefined, action: Action): boolean {
  return !!role && MATRIX[action].includes(role);
}

/** Which roles a given role may assign to others (a manager can't create owners). */
export function assignableRoles(role: StaffRole): StaffRole[] {
  if (role === 'owner') return ['owner', 'manager', 'cashier', 'waiter'];
  if (role === 'manager') return ['manager', 'cashier', 'waiter'];
  return [];
}

/** Placeholder processing fee for reconciliation until a PSP contract sets the real rate. */
export const PLACEHOLDER_FEE_BP = 250;

/** Settings validation shared by the dashboard form and the server. */
export interface VenueSettingsInput {
  tipPresetsBp: number[];
  serviceChargeBp: number;
  minPaymentMinor: number;
  reviewThreshold: number;
  reviewUrl: string | null;
}

export type SettingsError = Partial<Record<keyof VenueSettingsInput, string>>;

export function validateSettings(s: VenueSettingsInput): SettingsError {
  const e: SettingsError = {};
  if (s.tipPresetsBp.length !== 3 || s.tipPresetsBp.some((b) => !Number.isInteger(b) || b < 0 || b > 5000))
    e.tipPresetsBp = 'THREE_PRESETS_0_50';
  else if (new Set(s.tipPresetsBp).size !== 3) e.tipPresetsBp = 'PRESETS_UNIQUE';
  if (!Number.isInteger(s.serviceChargeBp) || s.serviceChargeBp < 0 || s.serviceChargeBp > 2000) e.serviceChargeBp = 'SERVICE_0_20';
  if (!Number.isInteger(s.minPaymentMinor) || s.minPaymentMinor < 100 || s.minPaymentMinor > 100_000) e.minPaymentMinor = 'MIN_1_1000';
  if (!Number.isInteger(s.reviewThreshold) || s.reviewThreshold < 1 || s.reviewThreshold > 5) e.reviewThreshold = 'THRESHOLD_1_5';
  if (s.reviewUrl && !/^https:\/\/\S+$/.test(s.reviewUrl)) e.reviewUrl = 'HTTPS_URL';
  return e;
}

/** Refund guard used by the fake and (mirrored) by the refund-create Edge Function. */
export function refundableMinor(capturedAmountMinor: number, alreadyRefundedMinor: number): number {
  return Math.max(0, capturedAmountMinor - alreadyRefundedMinor);
}
