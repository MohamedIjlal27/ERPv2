import { expect, test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

test('print pick list, label and tax invoice for an order; inventory CSV round trip', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/shop'); await page.getByRole('heading', { name: 'Orders' }).waitFor();
  await page.getByRole('row').filter({ hasText: 'Paid' }).first().getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'Paid' }).first()).first().click(); await page.getByTestId('print-pick').waitFor(); await axe(page, 'order with print buttons');
  const pop = async (id: string) => { const [w] = await Promise.all([page.waitForEvent('popup'), page.getByTestId(id).click()]); await w.waitForLoadState(); const t = await w.content(); await w.close(); return t; };
  expect(await pop('print-pick')).toContain('Pick list'); expect(await pop('print-label')).toContain('Deliver to');
  const inv = await pop('print-invoice'); expect(inv).toContain('Tax invoice'); expect(inv).toContain('VAT 5%'); expect(inv).toContain('Tax registration number');
  await page.goto('/shop/inventory'); await page.getByRole('heading', { name: 'Inventory' }).waitFor(); const dl = page.waitForEvent('download'); await page.getByTestId('inv-export').click(); expect((await dl).suggestedFilename()).toBe('inventory.csv');
  await page.getByTestId('inv-import').click(); await page.getByTestId('inv-paste').fill('sku,on_hand\nHB-1KG,31\nNOPE,1\n'); await expect(page.getByText(/unknown SKU/)).toBeVisible(); await expect(page.getByTestId('inv-apply')).toBeDisabled();
  await page.getByTestId('inv-paste').fill('sku,on_hand\nHB-1KG,31\n'); await expect(page.getByText(/HB-1KG: \d+ → 31/)).toBeVisible(); await axe(page, 'count sheet'); await page.getByTestId('inv-apply').click();
  await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.getByText('31', { exact: true }).first()).toBeVisible(); done();
});
