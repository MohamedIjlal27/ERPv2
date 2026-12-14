import { expect, test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

test('a shopper saves a product and reviews it; the shop approves the review', async ({ page }) => {
  const done = guard(page); await page.goto('/store/p/sp-hb'); await page.getByTestId('wish-toggle').waitFor(); await axe(page, 'product with reviews');
  await page.getByTestId('wish-toggle').click(); await expect(page.getByRole('button', { name: 'Saved for later' })).toBeVisible();
  await page.getByTestId('review-body').fill('Great beans'); await page.getByTestId('review-send').click(); await expect(page.getByText(/shop approves it/)).toBeVisible();
  await signIn(page, 'u-sami'); await page.goto('/shop/reviews'); await page.locator('h1').first().waitFor(); await axe(page, 'reviews');
  await page.getByRole('button', { name: /Approve review: Okay/ }).click(); await expect(page.getByText('Approved.')).toBeVisible(); done();
});

test('a card is read and becomes a lead; an email is written from a lead', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/crm/scan'); await page.locator('h1').first().waitFor(); await axe(page, 'scan');
  await page.getByRole('button', { name: 'Use an example' }).click(); await page.getByTestId('scan-read').click(); await expect(page.getByTestId('scan-last')).toHaveValue('Al Mansoori'); await page.getByTestId('scan-create').click();
  await page.waitForURL(/\/crm\/leads\//); await page.getByRole('tab', { name: /Activity/ }).click(); await page.getByTestId('email-open').click(); await page.getByTestId('email-subject').fill('Hello Layla'); await page.getByTestId('email-body').fill('Nice to meet you'); await page.getByTestId('email-send').click();
  await expect(page.getByText('Hello Layla').first()).toBeVisible(); done();
});
