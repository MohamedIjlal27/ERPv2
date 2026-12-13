import { expect, test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

test('talent: schedule and score an interview, draft an offer, publish the careers page and apply as a visitor', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-dana'); await page.goto('/hr/talent'); await page.getByRole('heading', { name: 'Hiring and people operations' }).waitFor(); await axe(page, 'interviews empty');
  await page.getByLabel('Application', { exact: true }).selectOption({ index: 1 }); await page.getByLabel(/^Date and time/).fill('2026-12-20 10:00'); await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByText('Interview scheduled.')).toBeVisible(); await page.getByRole('button', { name: /^Score / }).first().click(); await expect(page.getByText(/Scorecard/).first()).toBeVisible(); await axe(page, 'scorecard');
  await page.getByRole('button', { name: 'Save scorecard' }).click(); await expect(page.getByText('Scorecard saved.')).toBeVisible();
  await page.getByRole('tab', { name: 'Offers' }).click(); await page.getByLabel('Application', { exact: true }).selectOption({ index: 1 }); await page.getByLabel(/^Monthly salary/).fill('9000'); await page.getByLabel(/^Start date/).fill('2027-01-10');
  await page.getByRole('button', { name: 'Save draft offer' }).click(); await expect(page.getByText('Draft saved.')).toBeVisible(); await page.getByRole('button', { name: /^Show letter/ }).first().click(); await expect(page.getByText(/Offer letter \(draft\)/)).toBeVisible(); await axe(page, 'offers');
  await page.getByRole('tab', { name: 'Careers page' }).click(); await page.getByLabel(/^Page name/).fill('demo-jobs'); await page.getByLabel('The page is live').check(); await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Saved.')).toBeVisible();
  await page.getByRole('tab', { name: 'Checklists' }).click(); await axe(page, 'checklists'); await page.getByRole('tab', { name: 'Lateness and overtime' }).click(); await axe(page, 'attendance'); await page.getByRole('tab', { name: 'Expense payouts' }).click(); await axe(page, 'payouts');
  await page.goto('/careers/demo-jobs'); await page.getByRole('heading', { name: 'Work with us' }).waitFor(); await axe(page, 'careers page');
  await page.getByLabel('Job', { exact: true }).selectOption({ index: 1 }); await page.getByLabel('Full name').fill('Sam Ali'); await page.getByLabel('Email').fill('sam@example.ae'); await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText(/agree|consent|Tick/i).first()).toBeVisible(); await page.waitForTimeout(700); await page.getByLabel(/I agree that you keep/).check(); await page.getByRole('button', { name: 'Apply' }).click(); await expect(page.getByText(/We received your application/)).toBeVisible(); done();
});
