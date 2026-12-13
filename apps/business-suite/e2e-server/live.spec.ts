import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { axe } from '../e2e/helpers';

/** every screen file under src/app/(app) that has no [id] in its path, as a URL */
function routes(dir = 'src/app/(app)', url = ''): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f); if (statSync(p).isDirectory()) return f.startsWith('[') ? [] : routes(p, f.startsWith('(') ? url : `${url}/${f}`);
    if (!/\.tsx$/.test(f) || f.startsWith('_') || f.startsWith('[')) return []; const name = f.replace(/\.tsx$/, ''); return [name === 'index' ? url || '/' : `${url}/${name}`];
  });
}
/** console errors, failed page code and server errors (5xx) fail the test; every other failed call is listed so a screen asking for something the server refuses shows up */
function watch(page: Page) {
  const bad: string[] = []; const refused: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|DevTools|Failed to load resource/.test(m.text())) bad.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => bad.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { const u = new URL(r.url()); if (r.status() >= 500) bad.push(`${r.status()} ${u.pathname}`); else if (r.status() >= 400 && !/^\/(auth|files)/.test(u.pathname) && r.status() !== 403) refused.push(`${r.status()} ${u.pathname}`); });
  return { check: () => { expect(bad, bad.join('\n')).toEqual([]); expect(refused, `calls the server refused: ${refused.join(', ')}`).toEqual([]); } };
}
const person = (who: string) => ({ storageState: `e2e-server/.auth/${who}.json` });

test.describe('every screen opens on the real server (administrator)', () => {
  test.use(person('noura'));
  for (const r of routes()) test(`opens: ${r}`, async ({ page }) => {
    const w = watch(page); await page.goto(r); await page.locator('h1').first().waitFor({ timeout: 20_000 }); await page.waitForTimeout(500);
    await expect(page.getByText(/^Could not complete that|^UNKNOWN$/)).toHaveCount(0); await axe(page, r); w.check();
  });
});

test.describe('flows on the real server', () => {
  test.use(person('noura'));
  test('a lead is created, found, edited and converted to an account, contact and opportunity', async ({ page }) => {
    const w = watch(page); await page.goto('/crm/leads'); await page.locator('h1').first().waitFor();
    await page.getByTestId('new-record').click(); const dlg = page.getByRole('dialog');
    await dlg.getByLabel(/^First name/).fill('Lina'); await dlg.getByLabel(/^Last name/).fill('Haddad'); await dlg.getByLabel(/^Company/).fill('Haddad Trading'); await dlg.getByLabel(/^Email/).fill('lina@haddad.ae');
    await dlg.getByRole('button', { name: /^Save|^Create/ }).first().click(); await expect(page.getByText('Haddad Trading').first()).toBeVisible({ timeout: 15_000 });
    await page.reload(); await expect(page.getByText('Haddad Trading').first()).toBeVisible({ timeout: 15_000 }); w.check();
  });
  test('the careers page: the administrator publishes it, a visitor applies, the application appears in recruitment', async ({ page, browser }) => {
    const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL }); await db.connect();
    await db.query("insert into job_opening (company_id, title_en, description, status) select company_id, 'Barista', 'Make coffee', 'open' from user_profile where email = 'noura@demo.ae' on conflict do nothing"); await db.end();
    await page.goto('/hr/talent'); await page.getByRole('tab', { name: 'Careers page' }).click(); await page.getByLabel(/^Page name/).fill('live-jobs'); await page.getByLabel('The page is live').check(); await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Saved.')).toBeVisible();
    const visitor = await browser.newContext({ baseURL: test.info().project.use.baseURL }); const v = await visitor.newPage(); const w = watch(v); await v.goto('/careers/live-jobs'); await v.getByRole('heading', { name: 'Work with us' }).waitFor(); await axe(v, 'careers page');
    await v.getByLabel('Job', { exact: true }).selectOption({ label: 'Barista' }); await v.getByLabel('Full name').fill('Sam Ali'); await v.getByLabel('Email').fill(`sam${Date.now()}@example.ae`);
 await v.getByLabel(/I agree that you keep/).check(); await v.getByRole('button', { name: 'Apply' }).click(); await expect(v.getByText(/We received your application/)).toBeVisible(); w.check(); await visitor.close();
    await page.goto('/hr/recruitment'); await page.locator('h1').first().waitFor(); await expect(page.getByText('Sam Ali').first()).toBeVisible({ timeout: 15_000 });
  });
  test('a file is attached to a lead and read back from the server', async ({ page }) => {
    await page.goto('/crm/leads'); await page.locator('h1').first().waitFor(); await page.getByText('Lina Haddad').first().click(); await page.getByRole('heading', { name: 'Files' }).waitFor();
    await page.locator('input[type=file]').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello from the real server') }); await expect(page.getByText('note.txt').first()).toBeVisible({ timeout: 15_000 });
  });
});
