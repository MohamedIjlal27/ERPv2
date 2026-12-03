import { createClient } from '@supabase/supabase-js';
import { FakeProvider } from '../providers/fake';
import { StripeProvider } from '../providers/stripe';
import { FakeCardTerminal, StripeTerminal, type CardTerminal } from '../providers/terminal';
import { FakeAsp, type AspProvider } from '../providers/asp';
import type { PaymentProvider } from '../providers/types';
import { respond, type Ctx, type Repo } from '../handlers/index';
import { supabaseRepo } from '../supabaseRepo';

/** Env is read at request time from the Edge Function's secrets. Names only live in .env.example. */
declare const Deno: { env: { get(k: string): string | undefined } } | undefined;
const env = (k: string): string => {
  const v = typeof Deno !== 'undefined' ? Deno.env.get(k) : (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
const optional = (k: string) => { try { return env(k); } catch { return ''; } };

export function repo(): Repo {
  return supabaseRepo(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), env('SUPABASE_ANON_KEY'));
}

/** PSP_PROVIDER=fake (default, no money moves) or stripe (hosted Checkout, test keys first). */
/** ASP_PROVIDER: only the demo ASP exists until you contract an Accredited Service Provider. */
export function aspProvider(): AspProvider { return new FakeAsp(); }

/** TERMINAL_PROVIDER=stripe_terminal uses the venue's registered reader (terminal_devices); default is the fake. */
export function cardTerminal(): CardTerminal {
  return optional('TERMINAL_PROVIDER') === 'stripe_terminal' ? new StripeTerminal(env('STRIPE_SECRET_KEY')) : new FakeCardTerminal();
}

export function provider(): PaymentProvider {
  const appUrl = env('APP_URL');
  if (optional('PSP_PROVIDER') === 'stripe') return new StripeProvider(env('STRIPE_SECRET_KEY'), env('STRIPE_WEBHOOK_SECRET'));
  return new FakeProvider(env('FAKE_PSP_WEBHOOK_SECRET'), appUrl);
}

async function context(req: Request): Promise<Ctx> {
  const auth = req.headers.get('authorization') ?? '';
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  let userId: string | null = null;
  if (jwt) {
    const { data } = await createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false } }).auth.getUser(jwt);
    userId = data.user?.id ?? null; // verified by Supabase Auth, never decoded locally
  }
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'unknown';
  return { userId, jwt: userId ? jwt : null, ip, appUrl: env('APP_URL') };
}

/** JSON endpoint called by our own web/app clients (CORS limited to APP_URL). */
export function jsonEndpoint(handler: (body: unknown, ctx: Ctx) => Promise<unknown>) {
  return async (req: Request): Promise<Response> => {
    const origin = env('APP_URL');
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
    if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
    const text = await req.text();
    if (text.length > 32_000) return new Response(JSON.stringify({ error: 'TOO_LARGE' }), { status: 413 });
    return respond(async () => handler(text ? JSON.parse(text) : {}, await context(req)), origin);
  };
}

export function serve(h: (req: Request) => Promise<Response>) {
  const D = (globalThis as { Deno?: { serve(h: (r: Request) => Promise<Response>): void } }).Deno;
  if (D) D.serve(h);
  return h;
}
