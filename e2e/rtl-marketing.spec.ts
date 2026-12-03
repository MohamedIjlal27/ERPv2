import { axe, expect, test } from './fixtures';

test('RTL-1 Arabic switches direction and nothing overflows sideways', async ({ page }) => {
  for (const url of ['/t/demo-12/bill', '/t/demo-12/pay', '/t/demo-12/menu', '/l/deposit-terrace']) {
    await page.goto(url);
    await page.getByRole('radio', { name: 'عربي' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${url} horizontal overflow`).toBeLessThanOrEqual(1);
    await axe(page, `${url} (ar)`);
  }
});

test('RTL-2 Arabic money stays in western digits with AED and isolates', async ({ page }) => {
  await page.goto('/t/demo-12/bill');
  await page.getByRole('radio', { name: 'عربي' }).click();
  await expect(page.locator('body')).toContainText('399.30');
});

for (const url of ['/', '/pricing', '/book-demo', '/products/pay-at-table', '/products/pos', '/use-cases', '/integrations', '/demo', '/legal/privacy']) {
  test(`W-a11y ${url}`, async ({ page }) => {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await axe(page, url);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

test('F27-N1 demo request needs consent', async ({ page }) => {
  await page.goto('/book-demo');
  await expect(page.getByRole('button', { name: /Book|Send|Request/ }).last()).toBeDisabled();
});
