import { expect, test, type Page } from '@playwright/test';

const PROFILE = { user: { id: 'p-1', name: 'Maya', email: 'maya@demo.ae', role_id: null, is_admin: false, active: true, set_ids: [] }, role_name: 'Sales rep', company: { id: 'c-1', name: 'Gulf Trading', trn: '', default_lang: 'en', settings: { ai_enabled: false, email_logging: false, commerce_crm_link: false } },
  set_grants: [{ lead: { read: true, create: true, edit: true }, account: { read: true }, contact: { read: true }, opportunity: { read: true }, quote: { read: true }, product: { read: true }, activity: { read: true, create: true } }], field_grants: [], employee_id: null };
const SESSION = { access_token: 'a.b.c', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: { id: 'u-1', aud: 'authenticated', email: 'maya@demo.ae', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } };

async function mockSupabase(page: Page, opts: { goodCode: string; profile: boolean }) {
  const seen: string[] = [];
  await page.route('https://example.invalid/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); seen.push(`${req.method()} ${url.pathname}`); const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (url.pathname.endsWith('/auth/v1/otp')) return json({});
    if (url.pathname.endsWith('/auth/v1/verify')) return (JSON.parse(req.postData() ?? '{}') as { token?: string }).token === opts.goodCode ? json(SESSION) : json({ code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403);
    if (url.pathname.endsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (url.pathname.endsWith('/rest/v1/rpc/session_info')) return json(opts.profile ? PROFILE : null);
    return json([]);
  });
  return seen;
}

test('with a real database the sign-in page asks for an email and a code, not a demo person', async ({ page }) => {
  const seen = await mockSupabase(page, { goodCode: '123456', profile: true }); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/login'); await expect(page.getByText('Sign in with your work email')).toBeVisible(); await expect(page.getByText('Choose a person')).toHaveCount(0); await expect(page.getByText(/invented data/)).toHaveCount(0);
  await page.getByTestId('signin-email').fill('maya@demo.ae'); await page.getByTestId('signin-send').click(); await expect(page.getByText(/We sent a code to maya@demo.ae/)).toBeVisible();
  await page.getByTestId('signin-code').fill('000000'); await page.getByTestId('signin-go').click(); await expect(page.getByText(/not accepted/)).toBeVisible();
  await page.waitForTimeout(700); await page.getByTestId('signin-code').fill('123456'); await page.getByTestId('signin-go').click(); await page.waitForURL(/\/crm/); await expect(page.getByText('Maya', { exact: true })).toBeVisible();
  expect(seen.some((s) => s.endsWith('/auth/v1/otp'))).toBe(true); expect(seen.some((s) => s.endsWith('/rpc/session_info'))).toBe(true); expect(errors).toEqual([]);
  await page.reload(); await expect(page.getByText('Maya', { exact: true })).toBeVisible();   // the sign-in is restored from the browser
});

test('a person whose email has no profile is told so and is signed out', async ({ page }) => {
  await mockSupabase(page, { goodCode: '123456', profile: false }); await page.goto('/login'); await page.getByTestId('signin-email').fill('maya@demo.ae'); await page.getByTestId('signin-send').click(); await page.getByTestId('signin-code').fill('123456'); await page.getByTestId('signin-go').click();
  await expect(page.getByText(/not set up for this company/)).toBeVisible(); await expect(page).toHaveURL(/\/login/);
});

test('the storefront loads its catalogue through the open storefront function, with no sign-in', async ({ page }) => {
  const seen = await mockSupabase(page, { goodCode: '123456', profile: false });
  await page.route('https://example.invalid/rest/v1/rpc/shop_catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ store_name: 'Live Shop', categories: [], zones: [], products: [{ id: 'p1', category_id: null, name_en: 'Live blend', name_ar: '', description_en: '', description_ar: '', image_url: '', tags: [], variants: [{ id: 'v1', sku: 'LB-1', options: {}, price_fils: 5000, compare_at_fils: null, available: 4 }] }] }) }));
  await page.goto('/store'); await expect(page.getByRole('link', { name: 'Live blend' })).toBeVisible(); expect(seen.some((s) => s.includes('/auth/v1/'))).toBe(false);
});
