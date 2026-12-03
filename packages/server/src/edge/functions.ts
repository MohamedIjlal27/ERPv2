import { cardMachine, einvoiceIssue, terminalCharge, guestSession, leadCreate, payReserve, payStart, pspWebhook, refundCreate, reportProblem, respond } from '../handlers/index';
import { aspProvider, cardTerminal, jsonEndpoint, provider, repo } from './runtime';

/** One request handler per Supabase Edge Function. Built into supabase/functions/<name>/index.js by build-functions.mjs. */
export const functions = {
  'guest-session': jsonEndpoint((b, c) => guestSession(b, c, repo())),
  'pay-reserve': jsonEndpoint((b, c) => payReserve(b, c, repo())),
  'pay-start': jsonEndpoint((b, c) => payStart(b, c, repo(), provider())),
  'refund-create': jsonEndpoint((b, c) => refundCreate(b, c, repo(), provider())),
  'lead-create': jsonEndpoint((b, c) => leadCreate(b, c, repo())),
  'report-problem': jsonEndpoint((b, c) => reportProblem(b, c, repo())),
  'card-machine': jsonEndpoint((b, c) => cardMachine(b, c, repo())),
  'terminal-charge': jsonEndpoint((b, c) => terminalCharge(b, c, repo(), cardTerminal())),
  'einvoice-issue': jsonEndpoint((b, c) => einvoiceIssue(b, c, repo(), aspProvider())),
  // PSP -> us. Raw body is needed for the signature; no CORS, no user auth (deploy with --no-verify-jwt).
  'psp-webhook': async (req: Request) => (req.method !== 'POST' ? new Response('method not allowed', { status: 405 }) : respond(async () => pspWebhook(await req.text(), req.headers, repo(), provider()), 'null')),
} as const;
export type FunctionName = keyof typeof functions;
