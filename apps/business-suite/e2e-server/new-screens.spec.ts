import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { axe } from '../e2e/helpers';

// The newer screens, clicked through on the real server (Node + PostgreSQL): selling warehouse, API key limits, notification bell, public help-page upload.
const person = (who: string) => ({ storageState: `e2e-server/.auth/${who}.json` });
function watch(page: Page) {
  const bad: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|DevTools|Failed to load resource/.test(m.text())) bad.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => bad.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) bad.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  return { check: () => expect(bad, bad.join('\n')).toEqual([]) };
}

test.describe('new screens on the real server', () => {
  test.use(person('noura'));
  test.describe.configure({ mode: 'serial' });

  test('warehouses: a new warehouse becomes the one online sales draw from, and the choice survives a reload', async ({ page }) => {
    const w = watch(page); await page.goto('/shop/warehouses'); await page.getByRole('heading', { name: 'Warehouses' }).waitFor();
    await page.getByTestId('new-wh').click(); await page.getByLabel('Code').fill('live'); await page.getByLabel('Name (English)').fill('Live store'); await page.getByTestId('save-wh').click();
    const pick = page.getByLabel('Online sales draw from'); await expect(pick.locator('option', { hasText: 'Live store' })).toHaveCount(1, { timeout: 15_000 });
    await pick.selectOption({ label: 'Live store' }); await page.reload(); await page.getByRole('heading', { name: 'Warehouses' }).waitFor();
    await expect(pick.locator('option:checked')).toHaveText('Live store'); await axe(page, 'warehouses selling from');
    await pick.selectOption({ label: 'Main warehouse' }); await page.reload(); await expect(pick.locator('option:checked')).toHaveText('Main warehouse'); w.check();
  });

  test('API keys: an end date and allowed addresses are saved, shown again after a reload, and bad values are refused', async ({ page }) => {
    const kn = `Live limits ${Date.now()}`; const w = watch(page); await page.goto('/crm/automation'); await page.getByRole('heading', { name: 'Alerts, territories and developer tools' }).waitFor();
    await page.getByRole('tab', { name: 'API keys' }).click(); await page.getByLabel('Key name').fill(kn); await page.getByTestId('ak-create').click(); await expect(page.getByText('Copy this key now. It will not be shown again.')).toBeVisible({ timeout: 15_000 });
    const end = page.getByLabel(`Stops working on · ${kn}`); const ips = page.getByLabel(`Only from these addresses (optional) · ${kn}`);
    await end.fill('2031-12-31'); await ips.fill('203.0.113.0/24, 198.51.100.7'); const saved = page.waitForResponse((r) => r.url().includes('/rpc/api_key_set_ips')); await page.getByRole('button', { name: `Save limits ${kn}` }).click(); await saved;
    await page.reload(); await page.getByRole('tab', { name: 'API keys' }).click();
    await expect(page.getByLabel(`Stops working on · ${kn}`)).toHaveValue('2031-12-31', { timeout: 15_000 }); await expect(page.getByLabel(`Only from these addresses (optional) · ${kn}`)).toHaveValue('203.0.113.0/24, 198.51.100.7'); await axe(page, 'api key limits');
    await page.getByLabel(`Only from these addresses (optional) · ${kn}`).fill('not-an-address'); { const bad = page.waitForResponse((r) => r.url().includes('/rpc/api_key_set_ips')); await page.getByRole('button', { name: `Save limits ${kn}` }).click(); expect((await bad).status()).toBeGreaterThanOrEqual(400); }
    await expect(page.getByLabel(`Only from these addresses (optional) · ${kn}`)).toHaveValue('not-an-address'); await page.reload(); await page.getByRole('tab', { name: 'API keys' }).click();
    await expect(page.getByLabel(`Only from these addresses (optional) · ${kn}`)).toHaveValue('203.0.113.0/24, 198.51.100.7'); w.check();
  });

  test('notification bell: a notice for the signed-in person appears, opens and is marked read', async ({ page }) => {
    const no = 10_000 + (Date.now() % 80_000);
    const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL }); await db.connect();
    await db.query("insert into notification (company_id, user_id, kind, payload) select company_id, id, 'ticket_breach', jsonb_build_object('number', $1::int) from user_profile where email = 'noura@demo.ae'", [no]); await db.end();
    const w = watch(page); await page.goto('/'); await page.locator('h1').first().waitFor();
    const bell = page.getByRole('button', { name: /^Notifications, \d+ unread/ }); await expect(bell).toBeVisible({ timeout: 15_000 }); await bell.click();
    const dlg = page.getByRole('dialog'); await expect(dlg.getByText(`Ticket past its reply-by time #${no}`)).toBeVisible(); await axe(page, 'notification bell');
    await dlg.getByRole('button', { name: `Mark read: Ticket past its reply-by time #${no}` }).click(); await expect(dlg.getByRole('button', { name: `Mark read: Ticket past its reply-by time #${no}` })).toHaveCount(0, { timeout: 15_000 }); w.check();
  });

  test('help page: a customer adds a file with their private link and sees its name; staff see it on the ticket', async ({ page, browser }) => {
    await page.goto('/desk/settings'); await page.getByRole('heading', { name: 'Reply times' }).waitFor(); await page.getByRole('checkbox', { name: 'The help page is open' }).check(); await page.getByTestId('portal-slug').fill('live-help'); await page.getByTestId('portal-save').click(); await expect(page.getByText('Saved.')).toBeVisible({ timeout: 15_000 });
    const visitor = await browser.newContext({ baseURL: test.info().project.use.baseURL }); const v = await visitor.newPage(); const w = watch(v); await v.goto('/help/live-help'); await v.getByRole('heading', { name: 'How can we help?' }).waitFor();
    await v.getByTestId('help-name').fill('Live Customer'); await v.getByTestId('help-email').fill(`live${Date.now()}@example.test`); await v.getByTestId('help-subject').fill('Live receipt'); await v.getByTestId('help-message').fill('Receipt attached.'); await v.getByTestId('help-create').click();
    await expect(v.getByText(/Request received/)).toBeVisible({ timeout: 15_000 });
    await v.getByTestId('help-file-input').setInputFiles({ name: 'live-receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n') }); await expect(v.getByText('live-receipt.pdf')).toBeVisible({ timeout: 15_000 }); await axe(v, 'help page with a file');
    await v.getByTestId('help-file-input').setInputFiles({ name: 'bad.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') }); await expect(v.getByText(/not allowed|FILE_TYPE|type/i).first()).toBeVisible({ timeout: 15_000 }); w.check(); await visitor.close();
    await page.goto('/desk'); await page.locator('h1').first().waitFor(); await page.getByText('Live receipt').first().click(); await page.getByRole('heading', { name: 'Files' }).waitFor(); await expect(page.getByText('live-receipt.pdf').first()).toBeVisible({ timeout: 15_000 });
  });
});
