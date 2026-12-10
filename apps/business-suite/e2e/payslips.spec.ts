import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('payroll finalises a sheet, the person opens their own payslip, a colleague sees none', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/hr/payroll'); await page.getByTestId('new-sheet').click();
  await page.getByLabel('Add a person').selectOption({ label: 'Maya Joseph' }); await page.getByRole('button', { name: /Fill basic pay from salary records/ }).click(); await page.getByLabel(/^Bank routing code · Maya/).fill('123456789'); await page.getByTestId('save-sheet').click(); await page.getByTestId('finalise').click();
  await page.goto('/hr/payslips'); await page.getByRole('heading', { name: 'Payslips' }).waitFor(); await page.getByRole('tab', { name: 'Pay sheets' }).click(); await page.getByLabel('Pay sheet').selectOption({ index: 1 }); await page.getByLabel(/Open payslip of Maya/).or(page.getByRole('button', { name: /Maya/ })).first().click();
  await expect(page.getByText('Net pay').first()).toBeVisible(); await expect(page.getByText('9,000.00').first()).toBeVisible(); await axe(page, 'payroll opens a payslip'); await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await switchUser(page, 'u-maya'); await page.goto('/hr/payslips'); await page.getByRole('heading', { name: 'Payslips' }).waitFor(); await expect(page.getByRole('tab', { name: 'Pay sheets' })).toHaveCount(0);
  await page.getByLabel(/Open payslip/).or(page.getByRole('button', { name: /20\d\d/ })).first().click(); await expect(page.getByText('Net pay').first()).toBeVisible(); await expect(page.getByTestId('print-payslip')).toBeVisible(); await axe(page, 'own payslip'); await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await switchUser(page, 'u-omar'); await page.goto('/hr/payslips'); await page.getByRole('heading', { name: 'Payslips' }).waitFor(); await expect(page.getByText('No payslips yet.')).toBeVisible(); await axe(page, 'no payslips'); done();
});
