import { fakeApi } from './fake';
import type { DataApi } from './types';

export * from './types';
export { fakePos, fakePsp, resetDb } from './fake';

/**
 * The data layer every screen imports. EXPO_PUBLIC_DATA=supabase switches to the real
 * implementation once replica-backend adds it; until then everything runs on the fake.
 */
export const api: DataApi = fakeApi;

import { fakeDashboard } from './fake/dashboard';
import type { DashboardApi } from './types';
/** Staff/dashboard data layer. Fake now; Supabase (RLS + Edge Functions) in replica-backend. */
export const dashboard: DashboardApi = fakeDashboard;

import { fakeStaff } from './fake/staff';
import { createFakeTerminal } from './fake/terminal';
import type { StaffApi, TerminalAdapter } from './types';
/** Staff app data layer (fake now). */
export const staff: StaffApi = fakeStaff;
/** Terminal adapter factory. Real builds swap in the certified PSP SDK adapter (see replica/softpos-integration.md). */
export const createTerminal = (): TerminalAdapter => createFakeTerminal();

import { fakeOrders } from './fake/orders';
import type { OrdersApi } from './types';
/** Order-and-Pay data layer (fake now). */
export const orders: OrdersApi = fakeOrders;

import { fakeRewards } from './fake/rewards';
import type { DinerApi } from './types';
/** Rewards membership data layer (fake now). */
export const rewards: DinerApi = fakeRewards;
