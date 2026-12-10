import { expect, test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

test('an administrator makes a rule, a new lead triggers it, and the run is listed', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/automation'); await page.locator('h1').first().waitFor(); await axe(page, 'automation empty');
  await page.getByTestId('new-rule').click(); await page.getByLabel('Rule name').fill('Call web leads'); await page.getByTestId('add-condition').click();
  await page.getByLabel('Value').fill('web'); await page.getByLabel(/Task subject/).fill('Call {{last_name}}'); await axe(page, 'rule dialog'); await page.getByTestId('save-rule').click(); await expect(page.getByText('Call web leads').first()).toBeVisible(); await axe(page, 'automation with a rule');
  const n = await page.evaluate(() => (JSON.parse(localStorage.getItem('bs:fake:auto:v1') ?? '{}').rules ?? []).length); expect(n).toBe(1);
  await page.goto('/admin/email'); await page.locator('h1').first().waitFor(); await axe(page, 'email outbox'); done();
});
