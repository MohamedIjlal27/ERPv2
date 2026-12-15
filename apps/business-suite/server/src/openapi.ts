/** The public API v1 (API-key access) described for other developers. Keys are made by an administrator; the plain key is shown once. */
const key = [{ bearer: [] }];
const list = (summary: string, scope: string) => ({ get: { summary, description: `Needs the ${scope} scope.`, security: key, responses: { '200': { description: 'A list (newest first, at most 100; products at most 200).' }, '401': { description: 'No key sent.' }, '403': { description: 'Unknown, revoked or wrong-scope key.' }, '429': { description: 'More than 120 calls a minute for this key.' } } } });
export const OPENAPI = {
  openapi: '3.0.3', info: { title: 'Business suite API', version: '1.0.0', description: 'Send the key as Authorization: Bearer <key>. Money is in fils (1/100 AED).' },
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
  paths: {
    '/v1/leads': { ...list('Newest leads', 'read_leads'), post: { summary: 'Create a lead', description: 'Needs the write_leads scope. A lead with the same email that is not yet converted is returned instead of a new one (duplicate: true).', security: key,
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['last_name'], properties: { first_name: { type: 'string' }, last_name: { type: 'string' }, company_name: { type: 'string' }, email: { type: 'string' }, mobile: { type: 'string' } } } } } }, responses: { '200': { description: '{ id, duplicate }' }, '400': { description: 'INVALID_INPUT' }, '403': { description: 'Wrong scope' }, '429': { description: 'Rate limited' } } } },
    '/v1/contacts': list('Newest contacts', 'read_contacts'), '/v1/products': list('Active products with their variants and stock', 'read_products'), '/v1/orders': list('Newest orders (no customer details)', 'read_orders'),
  },
} as const;
