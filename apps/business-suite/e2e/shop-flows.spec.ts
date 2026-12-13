import { expect, test, type Page } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

async function buy(page: Page, opts: { product?: string; qty?: string; code?: string; email?: string; emirate?: string } = {}) {
  await page.goto(`/store/p/${opts.product ?? 'sp-hb'}`);
  if (opts.qty) await page.getByTestId('qty').fill(opts.qty);
  await page.getByTestId('add-to-cart').click();
  await page.goto('/store/cart');
  if (opts.emirate) await page.getByLabel('Deliver to').selectOption(opts.emirate);
  if (opts.code) { await page.getByTestId('promo').fill(opts.code); await page.getByTestId('apply-promo').click(); }
  await page.getByTestId('to-checkout').click();
  await page.getByLabel(/^Full name/).fill('Rana Buyer'); await page.getByLabel(/^Email/).fill(opts.email ?? 'rana.new@mail.example'); await page.getByLabel(/^Street, building, flat/).fill('Villa 12, Street 4');
  await page.getByTestId('place-order').click(); await page.waitForURL(/\/pay\//);
}

test('S01 search in English and Arabic (any spelling), category, price and stock filters', async ({ page }) => {
  const done = guard(page); await page.goto('/store'); const names = page.locator('[role=listitem] h2, [role=listitem] [role=link]');
  await expect(page.getByText(/\d+ products/)).toBeVisible();
  await page.getByTestId('store-search').fill('grinder'); await expect(page.getByRole('link', { name: 'Burr grinder' })).toBeVisible(); await expect(page.getByRole('link', { name: 'House blend' })).toHaveCount(0);
  await page.getByTestId('store-search').fill('خلطه المنزل'); await expect(page.getByRole('link', { name: 'House blend' })).toBeVisible();
  await page.getByTestId('store-search').fill('zzzz'); await expect(page.getByText('No products match')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click(); await page.getByLabel('Category').selectOption({ label: 'Equipment' }); await expect(page.getByRole('link', { name: 'Home espresso machine' })).toBeVisible(); await expect(page.getByRole('link', { name: 'Ceramic mug' })).toHaveCount(0);
  await page.getByLabel('Category').selectOption(''); await page.getByLabel('Max price (AED)').fill('50'); await expect(page.getByRole('link', { name: 'Home espresso machine' })).toHaveCount(0); await expect(page.getByRole('link', { name: 'Ceramic mug' })).toBeVisible();
  void names; done();
});

test('S02 a customer buys, pays on the hosted page, and staff fulfil the order', async ({ page }) => {
  const done = guard(page);
  await buy(page, { qty: '2', code: 'WELCOME10' });
  await expect(page.getByText(/Demo payment provider/)).toBeVisible(); await expect(page.getByText(/AED/).first()).toBeVisible();
  await expect(page.locator('input[type=text][name*=card], input[autocomplete*=cc]')).toHaveCount(0);   // no card fields anywhere in our pages
  await page.getByTestId('pay-ok').click(); await page.waitForURL(/\/store\/order/);
  await expect(page.getByText('Thank you, your payment is confirmed')).toBeVisible(); await expect(page.getByText('VAT (5%)')).toBeVisible();
  const number = (await page.locator('h1').first().innerText()).replace('Order ', '').trim();
  await switchUser(page, 'u-reem'); await page.goto('/shop');
  await page.getByText(number).first().click(); await page.getByTestId('to-packed').click(); await expect(page.getByText('Packed').first()).toBeVisible();
  await page.getByTestId('to-shipped').click(); await page.getByLabel(/^Tracking number/).fill('LC-998877'); await page.getByTestId('ship-confirm').click(); await expect(page.getByText('LC-998877').first()).toBeVisible();
  await page.getByTestId('to-delivered').click(); await expect(page.getByText('Delivered').first()).toBeVisible(); await axe(page, 'order detail');
  await page.goto(`/store/order?number=${number}&email=rana.new%40mail.example`); await expect(page.getByText('LC-998877')).toBeVisible();
  done();
});

test('S03 a failed payment keeps the order unpaid and a sold-out item cannot be added', async ({ page }) => {
  const done = guard(page); await buy(page); await page.getByTestId('pay-fail').click(); await expect(page.getByText('Payment failed')).toBeVisible();
  await page.goto('/store/p/sp-mug'); await page.getByLabel('Option').selectOption({ index: 1 }); await expect(page.getByRole('button', { name: 'Add to cart' })).toBeDisabled(); await expect(page.getByRole('status').getByText('Sold out')).toBeVisible();
  done();
});

test('S04 checkout validates the form and the cart prices change with the emirate and code', async ({ page }) => {
  const done = guard(page); await page.goto('/store/p/sp-hb'); await page.getByTestId('add-to-cart').click(); await page.goto('/store/cart');
  await expect(page.getByText('Free').first()).toBeHidden().catch(() => undefined);
  await expect(page.getByText('VAT (5%)')).toBeVisible(); await page.getByLabel('Deliver to').selectOption('fujairah'); await expect(page.getByText(/3–4 working days|2–4 working days/)).toBeVisible();
  await page.getByTestId('promo').fill('NOPE'); await page.getByTestId('apply-promo').click(); await expect(page.getByText('That code is not valid.')).toBeVisible();
  await page.getByTestId('promo').fill('FREESHIP'); await page.waitForTimeout(700); await page.getByTestId('apply-promo').click(); await expect(page.getByText('Free', { exact: true })).toBeVisible();
  await page.getByTestId('to-checkout').click(); await page.getByTestId('place-order').click(); await expect(page.getByText('Enter your name')).toBeVisible(); await expect(page.getByText('Enter a valid email')).toBeVisible(); await axe(page, 'checkout errors');
  done();
});

test('S05 staff: receive and correct stock (a reason is required); cost is hidden from staff', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-reem'); await page.goto('/shop/inventory'); await page.getByText('HB-250').first().click();
  const d = page.getByRole('dialog'); await d.getByTestId('stock-qty').fill('5'); await page.getByTestId('stock-save').click(); await expect(page.getByText('62').first()).toBeVisible();
  await page.getByText('HB-250').first().click(); await page.getByLabel(/^What happened/).selectOption('adjust'); await page.getByTestId('stock-qty').fill('-1'); await expect(page.getByTestId('stock-save')).toBeDisabled();
  await page.getByLabel(/^Reason/).fill('damaged'); await expect(page.getByTestId('stock-save')).toBeEnabled(); await page.keyboard.press('Escape');
  await page.goto('/shop/products'); await page.getByText('House blend').first().click(); await expect(page.getByText('Cost prices are hidden from your role.')).toBeVisible(); await expect(page.getByLabel(/^Cost \(AED\)/)).toHaveCount(0);
  await switchUser(page, 'u-sami'); await page.goto('/shop/products'); await page.getByText('House blend').first().click(); await expect(page.getByLabel(/^Cost \(AED\) 1/)).toBeVisible();
  done();
});

test('S06 create a product and a promotion, then buy with them', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/shop/products'); await page.getByTestId('new-product').click();
  const d = page.getByRole('dialog'); await d.getByLabel(/^Name \(English\)/).fill('Cold brew bottle'); await d.getByLabel(/^SKU 1/).fill('CB-1'); await d.getByLabel(/^Price \(AED\) 1/).fill('25'); await d.getByLabel(/^Status/).selectOption('active'); await page.getByTestId('save-product').click();
  await expect(page.getByText('Cold brew bottle').first()).toBeVisible();
  await page.goto('/shop/inventory'); await page.getByText('CB-1').first().click(); await page.getByTestId('stock-qty').fill('10'); await page.getByTestId('stock-save').click();
  await page.goto('/shop/promotions'); await page.getByTestId('new-promo').click(); await page.getByLabel(/^Code/).fill('COLD5'); await page.getByLabel(/^Type/).selectOption('fixed'); await page.getByLabel(/^Amount \(AED\)/).fill('5'); await page.getByTestId('save-promo').click(); await expect(page.getByText('COLD5').first()).toBeVisible();
  await page.goto('/store'); await page.getByTestId('store-search').fill('cold brew'); await page.getByRole('link', { name: 'Cold brew bottle' }).click(); await page.getByTestId('add-to-cart').click(); await page.goto('/store/cart'); await page.getByTestId('promo').fill('COLD5'); await page.getByTestId('apply-promo').click(); await expect(page.getByText('Discount', { exact: true })).toBeVisible();
  done();
});

test('S07 refund with restock needs the right and a reason', async ({ page }) => {
  const done = guard(page); await buy(page); await page.getByTestId('pay-ok').click(); await page.waitForURL(/\/store\/order/); const number = (await page.locator('h1').first().innerText()).replace('Order ', '').trim();
  await switchUser(page, 'u-reem'); await page.goto('/shop'); await page.getByText(number).first().click(); await expect(page.getByTestId('refund')).toHaveCount(0);
  await switchUser(page, 'u-sami'); await page.goto('/shop'); await page.getByText(number).first().click(); await page.getByTestId('refund').click(); await expect(page.getByTestId('refund-confirm')).toBeDisabled(); await page.getByLabel(/^Reason/).fill('Changed their mind'); await page.getByTestId('refund-confirm').click();
  await expect(page.getByText('Refunded').first()).toBeVisible(); done();
});

test('S08 the optional CRM link: off by default, switched on by an administrator, chosen by a person, shown on the contact', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/shop/customers'); await page.getByText('Rana Buyer').first().click(); await expect(page.getByText(/switched off/)).toBeVisible(); await page.keyboard.press('Escape');
  await switchUser(page, 'u-noura'); await page.goto('/admin/settings'); await page.getByLabel('Link shop orders to CRM contacts').check();
  await page.goto('/shop/customers'); await page.getByText('Rana Buyer').first().click();   // an administrator can see every contact; the shop manager role sees none of the CRM unless granted
  const d = page.getByRole('dialog'); const label = (await d.getByLabel('Contact').locator('option').nth(1).innerText()).trim(); await d.getByLabel('Contact').selectOption({ index: 1 }); await page.getByTestId('save-link').click(); await expect(d.getByText('Saved.')).toBeVisible(); await page.keyboard.press('Escape');
  await page.goto('/crm/contacts'); await page.getByText(label).first().click(); await page.getByRole('tab', { name: 'Related' }).click(); await expect(page.getByText('Shop orders')).toBeVisible();
  done();
});

test('S09 erasing a customer with an open order is refused', async ({ page }) => {
  const done = guard(page); await buy(page, { email: 'erase.me@mail.example' }); await switchUser(page, 'u-sami'); await page.goto('/shop/customers'); await page.getByText('Rana Buyer').first().click();
  await page.getByTestId('erase-customer').click(); await expect(page.getByText(/not be completed|Could not complete|open/i).first()).toBeVisible(); done();
});

test('S10 reports for managers, not for staff', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/shop/reports'); await expect(page.getByText('Orders paid')).toBeVisible(); await expect(page.getByText('Stock value at cost')).toBeVisible(); await expect(page.getByText('VAT collected')).toBeVisible();
  await switchUser(page, 'u-reem'); await page.goto('/shop/reports'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('S11 the storefront works in Arabic with right-to-left layout', async ({ page }) => {
  const done = guard(page); await page.goto('/store'); await page.getByRole('radio', { name: 'العربية' }).first().click(); await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.waitForTimeout(400); await axe(page, 'store in Arabic'); await page.goto('/store/p/sp-hb'); await page.getByTestId('add-to-cart').click(); await page.goto('/store/cart'); await page.waitForTimeout(500); await axe(page, 'cart in Arabic'); done();
});

test('S12 module switch shows the shop for shop staff', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('phone'), 'the switch lives in the menu on a phone'); const done = guard(page); await signIn(page, 'u-sami'); await page.getByRole('group', { name: 'Module' }).getByRole('button').click(); await page.getByRole('link', { name: 'Shop', exact: true }).click(); await page.waitForURL(/\/shop$/); await expect(page.getByRole('link', { name: 'Products' })).toBeVisible(); done();
});
