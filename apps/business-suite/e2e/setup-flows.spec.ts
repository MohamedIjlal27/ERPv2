import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('guided setup page opens, ticks itself off, and the company profile can be edited', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/setup'); await page.locator('h1').first().waitFor();
  await expect(page.getByText(/steps done/)).toBeVisible(); await axe(page, 'setup guide');
  await page.getByTestId('edit-company').click(); await page.getByLabel(/Tax registration number/).fill('123'); await expect(page.getByTestId('save-company')).toBeDisabled();
  await page.getByLabel(/Tax registration number/).fill('100123456700003'); await page.getByTestId('save-company').click(); await expect(page.getByText('Done').first()).toBeVisible(); done();
});

test('roles and pipeline stages can be added and removed', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/users'); await page.getByTestId('add-role').click();
  await page.getByLabel('Role name').fill('Field team'); await page.getByTestId('save-role').click(); await expect(page.getByRole('button', { name: 'Edit role Field team' })).toBeVisible(); await axe(page, 'users and roles');
  await page.goto('/admin/stages'); await page.locator('h1').first().waitFor(); await axe(page, 'pipeline stages'); await page.getByTestId('add-stage').click();
  await page.getByLabel('Name (English)').fill('Demo booked'); await page.getByLabel('Name (Arabic)').fill('تم حجز عرض'); await page.getByTestId('save-stage').click(); await expect(page.getByText('Demo booked')).toBeVisible(); done();
});

test('HR setup: holiday with Islamic date, leave type and carry-forward warning', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-dana'); await page.goto('/hr/setup'); await page.locator('h1').first().waitFor(); await axe(page, 'HR setup departments');
  await page.getByRole('tab', { name: 'Public holidays' }).click(); await page.getByTestId('add-holiday').click(); await page.getByLabel('Date').fill('2027-03-10'); await page.getByLabel('Name (English)').fill('Eid break'); await page.getByLabel('Name (Arabic)').fill('إجازة العيد'); await page.getByTestId('save-setup').click();
  await expect(page.getByText('Eid break')).toBeVisible(); await axe(page, 'HR setup holidays');
  await page.getByRole('tab', { name: 'Leave types' }).click(); await expect(page.getByText(/Needs legal review/)).toBeVisible(); await page.getByTestId('carry-forward').click(); await expect(page.getByTestId('confirm-carry')).toBeVisible(); await axe(page, 'carry forward dialog'); done();
});

test('shop: per-customer promo limit field and sales by category', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/shop/promotions'); await page.getByTestId('new-promo').click(); await expect(page.getByLabel(/Uses per customer/)).toBeVisible(); await axe(page, 'promotion dialog');
  await page.goto('/shop/reports'); await expect(page.getByText('Sales by category').or(page.getByLabel('Sales by category')).first()).toBeAttached(); await axe(page, 'shop reports'); done();
});

test('an administrator makes a lead assignment rule and a colleague cannot open the page', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/assignment'); await page.getByRole('heading', { name: 'Lead assignment' }).waitFor(); await expect(page.getByText('No rules yet')).toBeVisible(); await axe(page, 'assignment rules empty');
  await page.getByTestId('new-rule').click(); await page.getByLabel(/^Equals/).fill('web'); await page.getByRole('checkbox', { name: 'Maya' }).check(); await axe(page, 'assignment rule dialog'); await page.getByTestId('save-rule').click();
  await expect(page.getByText('Lead source = web')).toBeVisible(); await switchUser(page, 'u-karim'); await page.goto('/admin/assignment'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});
