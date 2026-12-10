import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('HR runs the kiosk; a colleague cannot', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-dana'); await page.goto('/hr/kiosk'); await page.getByRole('heading', { name: 'Attendance kiosk' }).waitFor();
  await page.getByLabel('Employee number').fill('E-006'); await page.getByTestId('kiosk-go').click(); await expect(page.getByText(/Welcome Omar Farouk/)).toBeVisible(); await axe(page, 'kiosk');
  await page.getByLabel('Employee number').fill('E-006'); await page.getByTestId('kiosk-go').click(); await expect(page.getByText(/Goodbye Omar Farouk/)).toBeVisible();
  await page.getByLabel('Employee number').fill('ZZZ'); await page.getByTestId('kiosk-go').click(); await expect(page.getByText('No employee has that number.')).toBeVisible();
  await switchUser(page, 'u-omar'); await page.goto('/hr/kiosk'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});
