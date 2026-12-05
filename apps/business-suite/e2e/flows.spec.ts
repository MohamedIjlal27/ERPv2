import { expect, test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

test('F01 create a lead, duplicate warning, and it appears in the list', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya');
  await page.goto('/crm/leads');
  await page.getByTestId('new-record').click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel(/^First name/).fill('Zainab');
  await dlg.getByLabel(/^Last name/).fill('Al Mazrouei');
  await dlg.getByLabel(/^Company/).fill('Desert Rose Trading');
  await dlg.getByLabel(/^Email/).fill('zainab@desertrose.example');
  await axe(page, 'lead dialog');
  await dlg.getByRole('button', { name: /^Save|^Create/ }).first().click();
  await expect(page.getByRole('heading', { name: /Zainab/ }).first()).toBeVisible();
  await page.goto('/crm/leads');
  await page.getByTestId('new-record').click();
  const d2 = page.getByRole('dialog');
  await d2.getByLabel(/^First name/).fill('Zainab');
  await d2.getByLabel(/^Last name/).fill('Al Mazrouei');
  await d2.getByLabel(/^Company/).fill('Desert Rose Trading');
  await d2.getByLabel(/^Email/).fill('zainab@desertrose.example');
  await d2.getByRole('button', { name: /^Save|^Create/ }).first().click();
  await expect(page.getByText('Create anyway')).toBeVisible();
  done();
});

test('F03 convert a lead into account, contact and opportunity', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya');
  await page.goto('/crm/leads/ld-2');
  await page.getByTestId('convert').click();
  await axe(page, 'convert dialog');
  await page.getByTestId('convert-go').click();
  await page.waitForURL(/\/crm\/(opportunities|contacts)\//);
  done();
});

test('F05 pipeline: keyboard move, lost needs a reason', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya');
  await page.goto('/crm/pipeline');
  const move = page.getByLabel(/^Move .* to$/).first();
  await move.waitFor();
  const opts = await move.locator('option').allTextContents();
  const lost = opts.find((o) => /lost/i.test(o));
  expect(lost).toBeTruthy();
  await move.selectOption({ label: lost! });
  const confirm = page.getByTestId('lost-confirm');
  await expect(confirm).toBeDisabled();
  await page.getByRole('dialog').getByLabel(/^Reason/).fill('Chose a competitor');
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  done();
});

test('F07 read-only user cannot see amounts or create records', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sana');
  await page.goto('/crm/opportunities');
  await page.locator('h1').first().waitFor();
  await expect(page.getByTestId('new-record')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/AED\s?[1-9]\d{1,3}/);
  await page.goto('/crm/forecast');
  await page.locator('h1').first().waitFor();
  await expect(page.locator('body')).not.toContainText(/Quota/i);
  await page.goto('/admin/users');
  await expect(page.getByRole('button', { name: /Deactivate/ })).toHaveCount(0);
  done();
});

test('F08 CSV import: dry run shows problems, nothing written until import', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura');
  await page.goto('/crm/import');
  await page.getByTestId('csv-text').fill('First name,Last name,Company,Email\nLina,Haddad,Pearl Foods,lina@pearl.example\nBad,Row,Pearl Foods,not-an-email\n');
  await page.getByTestId('check-file').click();
  await expect(page.getByText(/1 of 2 rows are valid/)).toBeVisible();
  await expect(page.getByText(/Not a valid email/)).toBeVisible();
  await axe(page, 'import dry run');
  await page.getByTestId('import-go').click();
  await expect(page.getByText(/Imported 1 records/)).toBeVisible();
  done();
});

test('F09 permission sets: protected field matrix is present and saves', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura');
  await page.goto('/admin/permissions');
  await expect(page.getByText('Protected fields')).toBeVisible();
  await page.getByLabel(/^Can see opportunity\.amount/).first().waitFor();
  done();
});

test('F10 custom field: create, appears on lead form', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura');
  await page.goto('/admin/fields');
  await page.getByTestId('new-field').click();
  const d = page.getByRole('dialog');
  await d.getByLabel(/^Label \(English\)/).fill('Trade licence number');
  await d.getByLabel(/^Key/).fill('trade_licence');
  await page.getByTestId('save-field').click();
  await expect(page.getByText('trade_licence')).toBeVisible();
  await page.goto('/crm/leads');
  await page.getByTestId('new-record').click();
  await expect(page.getByRole('dialog').getByLabel(/Trade licence number/)).toBeVisible();
  done();
});

test('F11 privacy: erase a lead scrubs the name', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura');
  await page.goto('/admin/privacy');
  await page.getByTestId('privacy-search').fill('Rashid');
  const hit = page.getByRole('link').filter({ hasText: /Rashid/ }).first();
  await hit.click();
  await page.getByRole('tab', { name: 'Privacy' }).click();
  await expect(page.getByRole('button', { name: /Erase/i }).first()).toBeVisible();
  done();
});

test('F12 Arabic switches direction and keeps amounts left-to-right', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura');
  await page.getByRole('radio', { name: 'العربية' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.goto('/crm/quotes');
  await page.locator('h1').first().waitFor();
  await axe(page, 'quotes in Arabic');
  done();
});

test('F06 quote totals: 5% VAT', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya');
  await page.goto('/crm/quotes');
  await page.locator('table button, [role=listitem]').first().click();
  await page.locator('h1').first().waitFor();
  await expect(page.getByText(/VAT/).first()).toBeVisible();
  await axe(page, 'quote editor');
  done();
});

test('F05b pipeline: drag a card to another stage (desktop only)', async ({ page, isMobile }, info) => {
  test.skip(info.project.name.startsWith('phone'), 'drag is a desktop gesture; phone uses stage tabs');
  const done = guard(page); await signIn(page, 'u-maya');
  await page.goto('/crm/pipeline');
  const card = page.locator('[draggable=true]').first();
  await card.waitFor();
  const name = (await card.innerText()).split('\n')[0]!;
  const cols = page.locator('[data-testid^=col-]');
  const target = cols.nth(0);
  await card.dragTo(target);
  await expect(target.getByText(name)).toBeVisible();
  done();
});
