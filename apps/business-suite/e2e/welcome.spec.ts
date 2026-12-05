import { expect, test } from '@playwright/test';
import { axe, guard } from './helpers';

test('the landing page is accessible, honest about its state, and leads to the demo', async ({ page }) => {
  const done = guard(page); await page.goto('/welcome'); await page.locator('h1').first().waitFor(); await page.waitForTimeout(400);
  await expect(page.getByText('This is a preview with invented data. It is not on sale yet.')).toBeVisible();
  await expect(page.getByText(/testimonial|trusted by|customers love/i)).toHaveCount(0);
  await axe(page, 'welcome');
  await page.getByRole('radio', { name: 'العربية' }).first().click(); await expect(page.locator('html')).toHaveAttribute('dir', 'rtl'); await page.waitForTimeout(300); await axe(page, 'welcome in Arabic');
  await page.getByRole('radio', { name: 'English' }).first().click();
  await page.getByTestId('see-demo').click(); await page.waitForURL(/\/login/);
  done();
});
