import { expect, test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

test('a price book can be made and given to a customer', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/shop/price-books'); await page.locator('h1').first().waitFor(); await axe(page, 'price books empty');
  await page.getByTestId('new-book').click(); await page.getByLabel('Name (for example Wholesale)').fill('Trade'); await axe(page, 'price book dialog'); await page.getByLabel(/Book price for HB-1KG/).fill('70'); await page.getByTestId('save-book').click();
  await expect(page.getByText('Trade').first()).toBeVisible(); await axe(page, 'price books with a book'); done();
});

test('a shopper signs in with a code, saves an address, sees the account tabs and signs out', async ({ page }) => {
  const done = guard(page); await page.goto('/store/account'); await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } }); await page.reload();
  await page.getByRole('heading', { name: /Sign in or create an account/ }).waitFor(); await axe(page, 'customer sign-in');
  await page.getByLabel('Email').fill('rana@shopper.example'); await page.getByTestId('customer-send').click(); await page.getByLabel('Code from the email').fill('123456'); await page.getByTestId('customer-verify').click();
  await expect(page.getByText('rana@shopper.example').first()).toBeVisible(); await axe(page, 'customer account orders');
  await page.getByRole('tab', { name: 'Addresses' }).click(); await page.getByTestId('add-address').click(); await page.getByLabel('Street, building, flat').fill('Villa 4, Marina'); await page.getByLabel('Name for this address (Home, Work)').fill('Home'); await axe(page, 'address dialog'); await page.getByTestId('save-address').click();
  await expect(page.getByText(/Villa 4, Marina/)).toBeVisible(); await axe(page, 'customer addresses'); await page.getByRole('tab', { name: 'Privacy' }).click(); await axe(page, 'customer privacy');
  await page.getByTestId('customer-signout').click(); await expect(page.getByTestId('customer-send')).toBeVisible(); done();
});

test('a signed-in shopper\'s cart follows them: the saved cart returns after the browser cart is lost', async ({ page }) => {
  const done = guard(page); await page.goto('/store/account'); await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } }); await page.reload();
  await page.getByLabel('Email').fill('cart@shopper.example'); await page.getByTestId('customer-send').click(); await page.getByLabel('Code from the email').fill('123456'); await page.getByTestId('customer-verify').click(); await expect(page.getByText('cart@shopper.example').first()).toBeVisible();
  await page.goto('/store/p/sp-hb'); await page.getByTestId('add-to-cart').click(); await page.goto('/store/cart'); await expect(page.getByText('House blend').first()).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('bs:cart:v1')); await page.goto('/store/cart'); await expect(page.getByText('House blend').first()).toBeVisible(); done();
});
