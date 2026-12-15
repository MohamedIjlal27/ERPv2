import { DbError } from './db.ts';
import type { Db } from './db.ts';
import { runRpc, type Catalog } from './query.ts';

/** A small MCP server (JSON-RPC over HTTP POST) so an AI assistant can read leads and contacts with an API key. Read-only; the key's scopes decide what it can see. */
const TOOLS = [
  { name: 'list_leads', description: 'List the newest 100 leads (needs the read_leads scope).', fn: 'api_leads' },
  { name: 'list_contacts', description: 'List the newest 100 contacts (needs the read_contacts scope).', fn: 'api_contacts' },
  { name: 'list_products', description: 'List active products with variants and stock (needs the read_products scope).', fn: 'api_products' },
  { name: 'list_orders', description: 'List the newest 100 orders, without customer details (needs the read_orders scope).', fn: 'api_orders' },
] as const;
const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** returns the JSON-RPC reply, or null for a notification (the caller answers 202) */
export async function handleMcp(db: Db, cat: Catalog, msg: unknown, key: string | undefined, ip = ''): Promise<unknown | null> {
  const m = msg as { id?: unknown; method?: unknown; params?: { name?: unknown; arguments?: unknown } };
  if (!m || typeof m !== 'object' || typeof m.method !== 'string') return rpcErr((m as { id?: unknown })?.id, -32600, 'Invalid request');
  if (m.id === undefined) return null;
  switch (m.method) {
    case 'initialize': return { jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'business-suite', version: '1.0.0' } } };
    case 'ping': return { jsonrpc: '2.0', id: m.id, result: {} };
    case 'tools/list': return { jsonrpc: '2.0', id: m.id, result: { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: { type: 'object', properties: {}, additionalProperties: false } })) } };
    case 'tools/call': {
      const t = TOOLS.find((x) => x.name === m.params?.name); if (!t) return rpcErr(m.id, -32602, 'Unknown tool');
      if (!key) return { jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: 'Missing API key: send Authorization: Bearer <key>.' }] } };
      try { const rows = await runRpc(db, cat, { role: 'anon', ip }, t.fn, { p_key: key }); return { jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(rows) }] } }; }
      catch (e) { if (e instanceof DbError) return { jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: /FORBIDDEN/.test(e.message) ? 'This key is not allowed to use this tool (wrong, revoked or missing scope).' : 'The request failed.' }] } }; throw e; }
    }
    default: return rpcErr(m.id, -32601, 'Method not found');
  }
}
