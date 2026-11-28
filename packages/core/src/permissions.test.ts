import { describe, expect, it } from 'vitest';
import { assignableRoles, can, refundableMinor, validateSettings } from './permissions';

describe('permissions', () => {
  it('matches the RLS intent', () => {
    expect(can('owner', 'payments.refund')).toBe(true);
    expect(can('manager', 'payments.refund')).toBe(true);
    expect(can('cashier', 'payments.refund')).toBe(false);
    expect(can('waiter', 'payments.refund')).toBe(false);
    expect(can('waiter', 'overview.view')).toBe(false);
    expect(can('waiter', 'tips.view_own')).toBe(true);
    expect(can('waiter', 'tips.view_all')).toBe(false);
    expect(can('cashier', 'recon.view')).toBe(true);
    expect(can('manager', 'staff.grant_owner')).toBe(false);
    expect(can(null, 'payments.view')).toBe(false);
  });
  it('limits role assignment', () => {
    expect(assignableRoles('manager')).not.toContain('owner');
    expect(assignableRoles('owner')).toContain('owner');
    expect(assignableRoles('waiter')).toEqual([]);
  });
  it('validates settings', () => {
    const ok = { tipPresetsBp: [1000, 1500, 2000], serviceChargeBp: 1000, minPaymentMinor: 500, reviewThreshold: 4, reviewUrl: 'https://example.com/r' };
    expect(validateSettings(ok)).toEqual({});
    expect(validateSettings({ ...ok, tipPresetsBp: [1000, 1000, 2000] }).tipPresetsBp).toBe('PRESETS_UNIQUE');
    expect(validateSettings({ ...ok, serviceChargeBp: 2500 }).serviceChargeBp).toBe('SERVICE_0_20');
    expect(validateSettings({ ...ok, reviewUrl: 'http://x' }).reviewUrl).toBe('HTTPS_URL');
  });
  it('never refunds more than was captured', () => {
    expect(refundableMinor(10000, 2500)).toBe(7500);
    expect(refundableMinor(10000, 12000)).toBe(0);
  });
});
