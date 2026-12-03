import { fakeApi } from './fake';
import { supabaseGuestApi } from './supabase/guest';
import type { DataApi } from './types';

export * from './types';
export { fakePos, fakePsp, resetDb } from './fake';

/**
 * The guest data layer every screen imports. EXPO_PUBLIC_DATA=supabase (plus EXPO_PUBLIC_SUPABASE_URL
 * and EXPO_PUBLIC_SUPABASE_ANON_KEY) switches to Supabase; default is the in-browser fake.
 */
const useSupabase = process.env.EXPO_PUBLIC_DATA === 'supabase';
export const api: DataApi = useSupabase
  ? supabaseGuestApi(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '', process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '')
  : fakeApi;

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

import { fakePosApp } from './fake/pos';
import { supabasePosApi } from './supabase/pos';
import type { PosApi } from './types';
/** Halabill POS (register + kitchen display). EXPO_PUBLIC_DATA=supabase uses migrations 0006–0008; default is the fake. */
export const pos: PosApi = useSupabase
  ? supabasePosApi(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '', process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '')
  : fakePosApp;
