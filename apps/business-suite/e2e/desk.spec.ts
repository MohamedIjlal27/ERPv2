import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('an agent opens a ticket, replies, resolves it; a person without the right sees none', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/desk'); await page.getByRole('heading', { name: 'Support tickets' }).waitFor();
  await expect(page.getByText('POS terminal will not print receipts').first()).toBeVisible(); await expect(page.getByText('Invoice shows the wrong TRN')).toHaveCount(0); await axe(page, 'ticket queue');
  await page.getByRole('button', { name: 'New ticket' }).click(); await page.getByLabel(/^Subject/).fill('Label printer jams'); await page.getByLabel('Priority').selectOption({ label: 'Urgent' });
  await page.getByRole('button', { name: 'Open ticket' }).click(); await expect(page.getByText('Label printer jams').first()).toBeVisible();
  await page.getByRole('row', { name: /Label printer jams/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'Label printer jams' })).first().click(); await page.getByText('No replies yet.').waitFor(); await axe(page, 'ticket detail');
  await page.getByLabel('Write a reply').fill('Please power-cycle the printer'); await page.getByRole('button', { name: 'Add to conversation' }).click(); await expect(page.getByText('Please power-cycle the printer')).toBeVisible();
  await page.getByLabel('Status').selectOption({ label: 'Resolved' }); await expect(page.getByLabel('Status')).toHaveValue('resolved'); await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await switchUser(page, 'u-sana'); await page.goto('/desk'); await expect(page.getByText('You do not have access to this')).toBeVisible(); await axe(page, 'no ticket access'); done();
});
