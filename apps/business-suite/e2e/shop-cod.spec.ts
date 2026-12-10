import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('cash on delivery and express: staff switch them on for a zone, a shopper chooses them, and the order shows as confirmed, pay on delivery', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/shop/settings'); await page.getByRole('heading', { name: 'Shop settings' }).waitFor();
  await page.getByRole('row', { name: /Dubai and Sharjah/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'Dubai and Sharjah' })).first().click();
  await page.getByLabel(/^Express delivery extra charge/).fill('25'); await page.getByLabel(/^Cash on delivery fee/).fill('10'); await axe(page, 'zone with delivery options'); await page.getByTestId('save-zone').click();
  await page.goto('/store/p/sp-hb'); await page.getByTestId('add-to-cart').click(); await page.goto('/store/cart'); await page.getByTestId('to-checkout').click();
  await page.getByLabel(/^Full name/).fill('Cod Buyer'); await page.getByLabel(/^Email/).fill('cod.new@mail.example'); await page.getByLabel(/^Street, building, flat/).fill('Villa 12, Street 4');
  await page.getByLabel('Delivery speed').selectOption('express'); await page.getByLabel('How you pay').selectOption('cod'); await expect(page.getByText('Cash on delivery fee').first()).toBeVisible(); await axe(page, 'checkout with cash on delivery');
  await page.getByTestId('place-order').click(); await page.waitForURL(/\/store\/order/); await expect(page.getByText('Thank you, your order is confirmed')).toBeVisible();
  await switchUser(page, 'u-sami'); await page.goto('/shop'); await page.getByRole('heading', { name: 'Orders' }).waitFor(); await page.getByTestId('row').first().getByRole('button').or(page.getByRole('listitem').first()).first().click(); await expect(page.getByText('Pay on delivery').first()).toBeVisible(); await expect(page.getByText('Confirmed').first()).toBeVisible(); done();
});
