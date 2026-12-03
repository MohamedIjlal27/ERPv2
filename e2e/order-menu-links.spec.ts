import { aed, axe, expect, test } from './fixtures';

test('F12-H1 browse the menu, search, sold-out shown', async ({ page }) => {
  await page.goto('/t/demo-12/menu');
  await axe(page, 'S16 menu');
  await expect(page.getByRole('button', { name: /Kibbeh/ })).toContainText('Sold out');
  await page.getByRole('textbox', { name: 'Search the menu' }).fill('karak');
  await expect(page.getByRole('button', { name: /Karak tea/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Hummus/ })).toHaveCount(0);
});

test('F10-H1 order one item and pay now', async ({ page }) => {
  await page.goto('/t/demo-12/menu');
  await page.getByRole('button', { name: /Karak tea/ }).click();
  await axe(page, 'S17 item');
  await page.getByRole('button', { name: /^Add/ }).click();
  await page.getByRole('link', { name: /basket|cart|View/i }).or(page.getByRole('button', { name: /basket|cart|View order/i })).first().click();
  await axe(page, 'S18 cart');
  await page.getByTestId('order-pay-now').click();
  await expect(page).toHaveURL(/pay|fake-psp|order/);
});

test('F13-H1 payment link with an open amount enforces the minimum', async ({ page }) => {
  await page.goto('/l/deposit-terrace');
  await axe(page, 'S21 link');
  await page.getByRole('textbox', { name: 'Amount in AED' }).fill('50');
  await page.getByRole('textbox', { name: 'Your name' }).fill('Lina Test');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill('+971500000001');
  await expect(page.getByRole('button', { name: 'Pay by card' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Amount in AED' }).fill('150');
  await expect(page.getByRole('button', { name: 'Pay by card' })).toBeEnabled();
  await page.getByRole('button', { name: 'Pay by card' }).click();
  await expect(page).toHaveURL(/fake-psp/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(aed('150.00'));
});

test('F13-N1 expired and paid links cannot be paid', async ({ page }) => {
  await page.goto('/l/event-old');
  await expect(page.getByRole('heading', { name: 'This payment link has expired' })).toBeVisible();
  await page.goto('/l/paid-done');
  await expect(page.getByRole('textbox', { name: 'Amount in AED' })).toHaveCount(0);
});
