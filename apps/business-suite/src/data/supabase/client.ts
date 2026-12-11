import { createClient } from '@supabase/supabase-js';
import { fakeLlm, type LlmAdapter } from '@/core/scoring';
import { makeSupabaseApi } from './crm';
import { SbCtx } from './ctx';
import { makeSupabaseAccounting, makeSupabaseManufacturing, makeSupabaseMarketing, makeSupabaseProjects, makeSupabasePurchasing, makeSupabaseWarehouses, makeSupabaseAssets, makeSupabaseBank, makeSupabaseInvoicing, makeSupabaseEsign } from './books';
import { makeSupabaseDesk, makeSupabasePortal } from './desk';
import { makeSupabaseHr } from './hr';
import { makeSupabaseShop } from './shop';
import type { Sb } from './types';

/**
 * Builds the three data layers on a real Supabase client. Needs EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY (the anon key is meant to be public:
 * what a person can do is decided by row-level security, not by hiding this key). The service key never goes in the app.
 * On the web the sign-in is kept in the browser; keeping it on a phone needs a storage package you choose and install (not included yet).
 */
export function createSupabaseKit(url = process.env.EXPO_PUBLIC_SUPABASE_URL, anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY) {
  if (!url || !anonKey) throw new Error('EXPO_PUBLIC_DATA=supabase needs EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY (see .env.example)');
  const client = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }) as unknown as Sb;
  let llm: LlmAdapter = fakeLlm; const ctx = new SbCtx(client);
  return { api: makeSupabaseApi(ctx, () => llm), hr: makeSupabaseHr(ctx), shop: makeSupabaseShop(ctx), desk: makeSupabaseDesk(ctx), purchasing: makeSupabasePurchasing(ctx), accounting: makeSupabaseAccounting(ctx), manufacturing: makeSupabaseManufacturing(ctx), warehouses: makeSupabaseWarehouses(ctx), assets: makeSupabaseAssets(ctx), bank: makeSupabaseBank(ctx), invoicing: makeSupabaseInvoicing(ctx), esign: makeSupabaseEsign(ctx), projects: makeSupabaseProjects(ctx), marketing: makeSupabaseMarketing(ctx), portal: makeSupabasePortal(ctx), setLlm: (a: LlmAdapter) => { llm = a; } };
}
