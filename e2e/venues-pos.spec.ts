import { axe, expect, login, test } from './fixtures';

test.describe('Multi-venue', () => {
  test('MV-H1 owner switches venue; tables, payments and role follow the venue', async ({ page }) => {
    await login(page, 'Noura · Owner');
    await page.goto('/dashboard/tables');
    const switcher = page.getByRole('radiogroup', { name: 'Venue' });
    await expect(switcher.getByRole('radio', { name: /Harbour Lane Kitchen/ })).toHaveAttribute('aria-checked', 'true');
    await axe(page, 'dashboard with venue switcher');
    await switcher.getByRole('radio', { name: /Marina/ }).click();
    await expect(switcher.getByRole('radio', { name: /Marina/ })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('heading', { name: 'Table M1' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Table 12' })).toHaveCount(0);
    await page.reload(); // choice survives a reload
    await expect(page.getByRole('radiogroup', { name: 'Venue' }).getByRole('radio', { name: /Marina/ })).toHaveAttribute('aria-checked', 'true');
  });

  test('MV-N1 a single-venue manager sees no switcher', async ({ page }) => {
    await login(page, 'Karim · Manager');
    await page.goto('/dashboard/payments');
    await expect(page.getByRole('heading', { name: 'Payments', level: 1 })).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Venue' })).toHaveCount(0);
  });

  test('MV-H2 a guest at a Marina table sees the Marina bill and receipt prefix', async ({ page }) => {
    await page.goto('/t/marina-2/bill');
    await expect(page.getByText(/Marina · Table M2/)).toBeVisible();
    await page.getByRole('button', { name: /^Pay ·/ }).click();
    await page.getByRole('button', { name: /You pay/ }).click();
    await expect(page.getByRole('heading', { name: 'Add a tip?' })).toBeVisible();
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.getByRole('button', { name: 'Pay by card' }).click();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText(/Receipt no\. HLM-\d{6}/)).toBeVisible();
  });
});

test.describe('POS connection (S65)', () => {
  test('POS-H1 owner connects the demo POS at Marina, syncs, sets options, disconnects', async ({ page }) => {
    await login(page, 'Noura · Owner');
    await page.goto('/dashboard/pos');
    await page.getByRole('radiogroup', { name: 'Venue' }).getByRole('radio', { name: /Marina/ }).click();
    await expect(page.getByText('Not connected')).toBeVisible();
    await axe(page, 'S65 POS not connected');
    await page.getByRole('radio', { name: /Foodics/ }).click();
    await page.getByRole('textbox', { name: 'POS location ID' }).fill('MARINA-01');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByText(/needs a partner agreement/)).toBeVisible(); // honest: no fake Foodics connection
    await page.getByRole('radio', { name: /Demo POS/ }).click();
    await page.getByRole('button', { name: 'Connect', exact: true }).click(); // BUG-013: retry right after an error must not be swallowed
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    await expect(page.getByText('Location: MARINA-01')).toBeVisible();
    await page.getByRole('button', { name: 'Sync now' }).click();
    await expect(page.getByText(/^Synced: \d+ open bills/)).toBeVisible();
    const opt = page.getByRole('checkbox', { name: /Take menu and prices from the POS/ });
    await expect(opt).toHaveAttribute('aria-checked', 'false');
    await opt.click();
    await expect(opt).toHaveAttribute('aria-checked', 'true');
    await axe(page, 'S65 POS connected');
    await page.getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByText('Not connected')).toBeVisible();
  });

  test('POS-N1 manager can change options but not connect; waiter has no access', async ({ page }) => {
    await login(page, 'Karim · Manager');
    await page.goto('/dashboard/pos');
    await expect(page.getByRole('button', { name: 'Disconnect' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sync now' })).toBeVisible();
    await login(page, 'Maya · Waiter');
    await page.goto('/dashboard/pos');
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
  });
});
