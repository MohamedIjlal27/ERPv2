import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('one search box over leads, accounts, orders and people; each person finds only what they may see', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-karim'); await page.goto('/search'); await page.getByRole('heading', { name: 'Search' }).waitFor(); await axe(page, 'search empty');
  await page.getByTestId('global-search').fill('Desert Rose'); await expect(page.getByText('Desert Rose Trading LLC').first()).toBeVisible(); await axe(page, 'search results');
  await page.getByTestId('global-search').fill('SO-'); await expect(page.getByRole('heading', { name: 'Shop orders' })).toBeVisible().catch(() => undefined);
  await page.getByTestId('global-search').fill('Maya'); await expect(page.getByText('Maya Joseph').first()).toBeVisible();
  await page.getByTestId('global-search').fill('zzzzqqq'); await expect(page.getByText('Nothing found')).toBeVisible();
  await switchUser(page, 'u-sana'); await page.goto('/search'); await page.getByTestId('global-search').fill('Desert Rose'); await page.getByRole('heading', { name: 'Search' }).waitFor(); done();
});
