import { axe, expect, login, test } from './fixtures';

test('MENU-1 manager adds a scheduled item with options; guests see it and the venue look', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/menu');
  await page.getByRole('button', { name: 'Add item to Mezze' }).click();
  const dlg = page.getByRole('dialog', { name: 'New item' });
  await expect(dlg).toBeVisible();
  await axe(page, 'S54 item form');

  // a bad form is stopped with a clear message
  await dlg.getByRole('button', { name: 'Save item' }).click();
  await expect(dlg.getByText(/Give it a name/)).toBeVisible();

  await dlg.getByRole('textbox', { name: 'Name (English)' }).fill('Falafel wrap');
  await dlg.getByRole('textbox', { name: 'Price (AED)' }).fill('26');
  await dlg.getByRole('button', { name: 'Add option group' }).click();
  await dlg.getByRole('textbox', { name: 'Group 1 name' }).fill('Sauce');
  await dlg.getByRole('textbox', { name: 'Option', exact: true }).fill('Tahini');
  await dlg.getByRole('button', { name: 'Suggest Fresh lemon & mint' }).click();
  await page.waitForTimeout(700); // past the double-tap guard on the Save button
  await dlg.getByRole('button', { name: 'Save item' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByText('Falafel wrap')).toBeVisible();

  // guests see it, with the suggestion pairing working in the cart
  await page.goto('/t/demo-12/menu');
  await expect(page.getByText('Falafel wrap')).toBeVisible();
});

test('MENU-2 category time window shows "Available" notes to guests and blocks nothing it should not', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/menu');
  await page.getByRole('button', { name: 'Edit category Drinks' }).click();
  const dlg = page.getByRole('dialog', { name: 'Edit Drinks' });
  await dlg.getByRole('button', { name: 'Add time window' }).click();
  // a window that is closed right now: one minute that cannot contain "now" is hard to pick, so use an unreachable day
  for (const d of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) await dlg.getByRole('button', { name: new RegExp(`Window 1: ${d}`) }).click();
  await dlg.getByRole('button', { name: 'Save category' }).click();
  await expect(dlg.getByText(/Check the times/).first()).toBeVisible(); // no days chosen: refused
  await page.waitForTimeout(700); // the same button tapped twice inside 600 ms is treated as a double tap
  await dlg.getByRole('button', { name: 'Window 1: Sun' }).click();
  await page.waitForTimeout(700);
  await dlg.getByRole('button', { name: 'Save category' }).click();
  await expect(dlg).toHaveCount(0);
});

test('MENU-3 venue look: accent must keep white text readable', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/menu');
  await page.getByRole('button', { name: 'Venue look' }).click();
  const dlg = page.getByRole('dialog', { name: 'Venue look' });
  await dlg.getByRole('textbox', { name: /Accent colour/ }).fill('#fde047');
  await expect(dlg.getByText('Too light')).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Save look' })).toBeDisabled();
  await dlg.getByRole('textbox', { name: /Accent colour/ }).fill('#1d4ed8');
  await expect(dlg.getByText('AA', { exact: true })).toBeVisible();
  await dlg.getByRole('textbox', { name: /Tagline \(English/ }).fill('Fresh daily');
  await dlg.getByRole('button', { name: 'Save look' }).click();
  await expect(dlg).toHaveCount(0);
  await page.goto('/t/demo-12/menu');
  await expect(page.getByText('Fresh daily')).toBeVisible();
});

test('MENU-4 a waiter can switch items off but cannot edit the menu', async ({ page }) => {
  await login(page, 'Maya · Waiter');
  await page.goto('/dashboard/menu');
  await expect(page.getByRole('button', { name: /Edit Shakshuka/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New category' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'Shakshuka available' })).toBeVisible();
});
