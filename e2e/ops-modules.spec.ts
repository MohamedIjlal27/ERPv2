import { axe, expect, login, test } from './fixtures';

test('TIP-1 manager switches to a shared pool; every dirham is still paid out', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/tips');
  await expect(page.getByRole('heading', { name: 'How tips are shared' })).toBeVisible();
  await axe(page, 'S59 tips with rules');
  const totalBefore = await page.getByText(/Total/).last().innerText();
  await page.getByRole('tab', { name: 'One pool, shared equally' }).click();
  await page.getByRole('button', { name: 'Save tip rule' }).click();
  await expect(page.getByText('Tip rule saved')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'From own tables' })).toBeVisible();
  expect(await page.getByText(/Total/).last().innerText()).toBe(totalBefore);
  // guests now see that tips go to the team, not one person
  await page.goto('/t/demo-12/pay');
  await page.getByRole('button', { name: /You pay/ }).click();
  await expect(page.getByText('Shared by the team')).toBeVisible();
});

test('TIP-2 a waiter cannot see or change the rule', async ({ page }) => {
  await login(page, 'Maya · Waiter');
  await page.goto('/dashboard/tips');
  await expect(page.getByRole('heading', { name: 'How tips are shared' })).toHaveCount(0);
});

test('DEV-1 manager pairs, disables and removes a device', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/devices');
  await axe(page, 'S69 devices');
  await page.getByRole('textbox', { name: /^Name/ }).fill('Terrace phone');
  await page.getByRole('button', { name: 'Create pairing code' }).click();
  await expect(page.getByText(/Pairing code for Terrace phone/)).toBeVisible();
  await expect(page.getByText(/\d{6} · valid for 15 minutes/)).toBeVisible();
  await expect(page.getByText('Waiting to pair')).toBeVisible();
  await page.getByRole('button', { name: 'Disable Front phone (demo terminal)' }).click();
  await expect(page.getByText('Disabled', { exact: true })).toBeVisible();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Remove Terrace phone' }).click();
  await page.getByRole('button', { name: 'Remove for good' }).click();
  await expect(page.getByText('Terrace phone', { exact: true })).toHaveCount(0);
});

test('DEV-2 a waiter has no Devices page', async ({ page }) => {
  await login(page, 'Maya · Waiter');
  await page.goto('/dashboard/devices');
  await expect(page.getByText(/not allowed|don.t have access|no access|permission/i).first()).toBeVisible();
});

test('RCPT-1 cashier sends a receipt by SMS; a bad number is refused', async ({ page }) => {
  await login(page, 'Aisha · Cashier');
  await page.goto('/dashboard/payments');
  await page.getByRole('row', { name: /Paid/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Receipt' })).toBeVisible();
  await axe(page, 'S57 payment with receipt card');
  await page.getByRole('tab', { name: 'SMS' }).click();
  await page.getByRole('textbox', { name: 'Guest mobile' }).fill('12345');
  await expect(page.getByRole('button', { name: 'Send receipt' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Guest mobile' }).fill('050 123 4567');
  await page.getByRole('button', { name: 'Send receipt' }).click();
  await expect(page.getByText(/Receipt queued for \+971/)).toBeVisible();
  await expect(page.getByText(/queued \(no email\/SMS provider connected yet\)/)).toBeVisible();
});
