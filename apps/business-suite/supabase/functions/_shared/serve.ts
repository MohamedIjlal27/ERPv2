// Wiring for Deno (Supabase Edge Functions). Kept thin on purpose: all logic is in handlers.ts and is tested without Deno.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { HttpError, type Client, type Deps } from './handlers.ts';

declare const Deno: { env: { get(k: string): string | undefined; toObject(): Record<string, string> }; serve(h: (req: Request) => Response | Promise<Response>): void };
const cors = { 'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-signature, x-timestamp, x-cron-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function deps(req: Request): Deps {
  const url = Deno.env.get('SUPABASE_URL')!; const anon = Deno.env.get('SUPABASE_ANON_KEY')!; const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const user = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } }) as unknown as Client;
  const svc = createClient(url, service, { auth: { persistSession: false } }) as unknown as Client;
  return { user, svc, env: Deno.env.toObject(), now: () => new Date() };
}
/** Runs a handler, turns our errors into a status and a JSON body the app understands ({ error: CODE, detail }), and never leaks anything else. */
export function serve(run: (req: Request, d: Deps) => Promise<unknown>) {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    try { return json(await run(req, deps(req))); }
    catch (e) { if (e instanceof HttpError) return json({ error: e.message, detail: e.detail }, e.status); console.error(e); return json({ error: 'UNKNOWN' }, 500); }
  });
}
