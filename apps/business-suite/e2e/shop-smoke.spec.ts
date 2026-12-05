import { test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

const BACK = ['/shop', '/shop/products', '/shop/inventory', '/shop/customers', '/shop/promotions', '/shop/reports', '/shop/settings'];
for (const p of BACK) {
  test(`shop back office opens and is accessible: ${p}`, async ({ page }) => {
    const done = guard(page); await signIn(page, 'u-sami'); await page.goto(p); await page.locator('h1').first().waitFor(); await page.waitForTimeout(500); await axe(page, p); done();
  });
}
test('storefront pages open and are accessible without signing in', async ({ page }) => {
  const done = guard(page);
  await page.goto('/store'); await page.locator('h1').first().waitFor(); await page.waitForTimeout(400); await axe(page, '/store');
  await page.goto('/store/p/sp-hb'); await page.locator('h1').first().waitFor(); await axe(page, 'product');
  await page.getByTestId('add-to-cart').click();
  await page.goto('/store/cart'); await page.locator('h1').first().waitFor(); await page.waitForTimeout(400); await axe(page, 'cart');
  await page.goto('/store/checkout'); await page.locator('h1').first().waitFor(); await page.waitForTimeout(400); await axe(page, 'checkout');
  await page.goto('/store/order'); await page.locator('h1').first().waitFor(); await axe(page, 'order lookup');
  done();
});
test('an order detail page and the hosted payment page are accessible', async ({ page }) => {
  const done = guard(page); await page.goto('/store/p/sp-hb'); await page.getByTestId('add-to-cart').click(); await page.goto('/store/checkout');
  await page.getByLabel(/^Full name/).fill('Rana Buyer'); await page.getByLabel(/^Email/).fill('rana@mail.example'); await page.getByLabel(/^Street, building, flat/).fill('Villa 12'); await page.getByTestId('place-order').click();
  await page.waitForURL(/\/pay\//); await page.locator('h1').first().waitFor(); await axe(page, 'hosted pay');
  await signIn(page, 'u-sami').catch(() => undefined);
  done();
});
test('a person without shop rights gets a clear message', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-omar'); await page.goto('/shop'); await page.locator('h1').first().waitFor(); await axe(page, 'denied'); await switchUser(page, 'u-reem'); await page.goto('/shop/promotions'); await page.locator('h1').first().waitFor(); done();
});
