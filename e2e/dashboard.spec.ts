import { axe, expect, login, test } from './fixtures';

const pages = ['', 'payments', 'reconciliation', 'tips', 'reviews', 'tables', 'menu', 'links', 'staff', 'settings', 'audit', 'reports', 'orders', 'cases'];

test('F21-H1 owner sees every dashboard page and each passes axe', async ({ page }) => {
  await page.goto('/dashboard/login');
  await axe(page, 'S50 login');
  await login(page, 'Noura · Owner');
  for (const p of pages) {
    await page.goto(`/dashboard/${p}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await axe(page, `dashboard/${p || 'home'}`);
  }
});

test('F21-N1 a waiter cannot open refunds, staff or settings', async ({ page }) => {
  await login(page, 'Maya · Waiter');
  for (const p of ['staff', 'settings']) {
    await page.goto(`/dashboard/${p}`);
    await expect(page.getByText(/not allowed|don.t have access|no access|permission/i).first()).toBeVisible();
  }
  await page.goto('/dashboard/payments');
  await page.getByRole('row').nth(1).click();
  await expect(page.getByText('Only owners and managers can issue refunds.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review refund' })).toHaveCount(0);
});

test('F16-N1 refund cannot exceed what was paid', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/payments');
  await page.getByRole('row', { name: /Paid/ }).first().click();
  await page.getByRole('textbox', { name: 'Reason (shown in the audit log)' }).fill('Test');
  await page.getByRole('textbox', { name: 'Amount in AED' }).fill('999999');
  await expect(page.getByText(/At most .* can be refunded/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review refund' })).toBeDisabled();
  await axe(page, 'S57 payment detail');
});
