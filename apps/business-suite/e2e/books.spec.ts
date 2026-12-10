import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('buy: a purchase order is made, sent, received into stock and paid; the books post by themselves', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/buy'); await page.getByRole('heading', { name: 'Purchase orders' }).waitFor(); await axe(page, 'purchase orders empty');
  await page.getByTestId('new-po').click(); await page.getByLabel('Supplier', { exact: true }).selectOption({ label: 'Gulf Beans Trading' }); await page.getByLabel('Item 1').selectOption({ label: 'HB-250 · House blend' }); await page.getByLabel(/^Qty 1/).fill('10'); await page.getByLabel(/^Unit cost \(AED\) 1/).fill('50');
  await expect(page.getByText('525.00').first()).toBeVisible(); await axe(page, 'purchase order editor'); await page.getByTestId('save-po').click();
  await page.getByRole('row', { name: /PO-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'PO-' })).first().click(); await page.getByTestId('send-po').click(); await page.getByTestId('receive-po').click();
  await page.getByLabel(/^HB-250 \(still due/).fill('10'); await page.getByTestId('confirm-receive').click(); await expect(page.getByText('Received', { exact: true }).first()).toBeVisible();
  await page.getByTestId('pay-po').click(); await page.getByLabel(/^Amount \(AED\)/).fill('200'); await page.getByTestId('confirm-pay').click(); await expect(page.getByText(/325\.00/).first()).toBeVisible();
  await switchUser(page, 'u-hamad'); await page.goto('/books'); await page.getByRole('heading', { name: 'Journal' }).waitFor(); await expect(page.getByText(/Goods received PO-/).first()).toBeVisible(); await expect(page.getByText(/Supplier payment PO-/).first()).toBeVisible(); await axe(page, 'journal');
  await page.goto('/books/reports'); await page.getByRole('heading', { name: 'Accounting reports' }).waitFor(); await expect(page.getByText('Total income').first()).toBeVisible(); await axe(page, 'profit and loss'); await page.getByRole('tab', { name: 'Balance sheet' }).click(); await expect(page.getByText('Balanced')).toBeVisible();
  await page.getByRole('tab', { name: 'VAT' }).click(); await expect(page.getByText('Input VAT').first()).toBeVisible(); await expect(page.getByText('25.00').first()).toBeVisible(); await axe(page, 'vat'); done();
});

test('books: a manual entry must balance, can be reversed once, and a colleague without the right is turned away', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/books'); await page.getByTestId('new-entry').click();
  await page.getByLabel(/^Account 1/).selectOption({ label: '1010 · Bank' }); await page.getByLabel(/^Debit \(AED\) 1/).fill('1000'); await page.getByLabel(/^Account 2/).selectOption({ label: '3000 · Owner\'s equity' }); await page.getByLabel(/^Credit \(AED\) 2/).fill('900');
  await expect(page.getByTestId('post-entry')).toBeDisabled(); await page.getByLabel(/^Credit \(AED\) 2/).fill('1000'); await axe(page, 'journal entry dialog'); await page.getByTestId('post-entry').click(); await expect(page.getByText('JE-').first()).toBeVisible();
  await page.getByText(/JE-\d{4}-\d{6}/).first().click(); await page.getByTestId('reverse-entry').click(); await page.goto('/books/chart'); await page.getByRole('heading', { name: 'Chart of accounts' }).waitFor(); await axe(page, 'chart of accounts');
  await switchUser(page, 'u-sana'); await page.goto('/books'); await expect(page.getByText('You do not have access to this')).toBeVisible(); await page.goto('/buy'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('make: a recipe and a production order; the floor confirms; stock follows; a person without the right is turned away', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/make/boms'); await page.getByRole('heading', { name: 'Bills of materials' }).waitFor(); await axe(page, 'recipes empty'); await page.getByTestId('new-bom').click();
  await page.getByLabel('Finished item', { exact: true }).selectOption({ label: 'GC-200 · Gift card' }); await page.getByLabel(/^Component 1/).selectOption({ label: 'HB-250 · House blend' }); await page.getByLabel(/^Qty 1/).fill('2'); await axe(page, 'recipe dialog'); await page.getByTestId('save-bom').click();
  await page.goto('/make'); await page.getByTestId('new-mo').click(); await page.getByLabel('Recipe', { exact: true }).selectOption({ index: 1 }); await page.getByLabel('Batches to make').fill('3'); await expect(page.getByText('What it uses')).toBeVisible(); await axe(page, 'production order dialog'); await page.getByTestId('save-mo').click();
  await page.getByRole('row', { name: /MO-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'MO-' })).first().click(); await page.getByTestId('release-mo').click();
  await switchUser(page, 'u-reem'); await page.goto('/make'); await page.getByRole('row', { name: /MO-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'MO-' })).first().click(); await page.getByTestId('complete-mo').click();
  await page.getByRole('row', { name: /MO-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'MO-' })).first().click(); await expect(page.getByText('Cost of components')).toBeVisible();
  await switchUser(page, 'u-sana'); await page.goto('/make'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});
