import { expect, test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

test('a file can be added to a lead, downloaded and removed', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/leads'); await page.locator('h1').first().waitFor();
  await page.getByRole('link').filter({ hasText: /./ }).locator('visible=true').first().waitFor().catch(() => undefined);
  const lead = await page.evaluate(() => JSON.parse(localStorage.getItem('bs:fake:v4')!).leads[0].id as string); await page.goto(`/crm/leads/${lead}`); await page.getByRole('heading', { name: 'Files' }).waitFor();
  await page.getByTestId('file-input').setInputFiles({ name: 'terms.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') }); await expect(page.getByText('terms.pdf')).toBeVisible(); await axe(page, 'lead with a file');
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download terms.pdf' }).click(); expect((await dl).suggestedFilename()).toBe('terms.pdf');
  await page.getByTestId('file-input').setInputFiles({ name: 'run.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') }); await expect(page.getByText(/file type is not allowed/)).toBeVisible();
  await page.getByRole('button', { name: 'Remove terms.pdf' }).click(); await expect(page.getByText('terms.pdf')).toHaveCount(0); done();
});

test('HR attaches a file to an employee document', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-dana'); await page.goto('/hr/employees/e-maya'); await page.getByRole('tab', { name: 'Documents' }).click();
  await page.getByRole('heading', { name: 'Files' }).first().waitFor(); await page.getByTestId('file-input').first().setInputFiles({ name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
  await expect(page.getByText('signed.pdf')).toBeVisible(); await axe(page, 'document with a file'); done();
});

test('an image attached to a product becomes its photo in the shop', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/shop/products'); await page.getByText('House blend').first().click(); await page.getByRole('heading', { name: 'Files' }).first().waitFor();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page.getByTestId('file-input').first().setInputFiles({ name: 'house.png', mimeType: 'image/png', buffer: png }); await expect(page.getByText('house.png')).toBeVisible();
  await page.goto('/store'); await page.getByText('House blend').first().waitFor(); await expect(page.locator('img[src^="data:image/png"]').first()).toBeVisible(); await axe(page, 'storefront with a photo'); done();
});
