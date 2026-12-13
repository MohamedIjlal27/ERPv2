import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('H01 check in and out from My day', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/hr');
  await page.getByTestId('check-in').click();
  await expect(page.getByText(/You checked in at/)).toBeVisible();
  await page.getByTestId('check-out').click();
  await expect(page.getByText('You are not checked in.')).toBeVisible();
  done();
});

test('H02 leave: request, manager approves, balance drops', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-omar'); await page.goto('/hr/leave');
  await page.getByTestId('leave-start').fill('2027-03-01'); await page.getByTestId('leave-end').fill('2027-03-02');
  await expect(page.getByText(/2 working day/)).toBeVisible();
  await page.getByTestId('leave-send').click();
  await expect(page.getByText('Sent to your manager.')).toBeVisible();
  await expect(page.getByText('30', { exact: true }).first()).toBeVisible();
  // weekend only is refused
  await page.getByTestId('leave-start').fill('2027-01-09'); await page.getByTestId('leave-end').fill('2027-01-10');
  await expect(page.getByText(/all weekend or public holidays/).first()).toBeVisible();
  await switchUser(page, 'u-karim'); await page.goto('/hr/leave');
  await page.getByRole('button', { name: /Approve leave for Omar/ }).first().click();
  await expect(page.getByRole('button', { name: /Approve leave for Omar/ })).toHaveCount(1); // the older seeded pending request is still waiting
  await axe(page, 'leave approvals');
  done();
});

test('H03 a colleague cannot open another person\'s record; the sensitive tab is logged', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-omar'); await page.goto('/hr/employees/e-maya');
  await expect(page.getByText('Not found')).toBeVisible();
  await switchUser(page, 'u-dana'); await page.goto('/hr/employees/e-maya');
  await page.getByRole('tab', { name: 'Sensitive' }).click();
  await expect(page.getByText('Hidden. Example of how a number looks when masked:')).toBeVisible();
  await page.getByTestId('reveal').click();
  await expect(page.getByText('9000')).toBeVisible();
  await axe(page, 'sensitive shown');
  await switchUser(page, 'u-noura'); await page.goto('/admin/audit');
  await page.getByLabel('About').selectOption('employee_private');
  await expect(page.locator('[data-testid=row], [role=listitem]').filter({ hasText: 'employee_private' }).filter({ hasText: 'read' }).first()).toBeVisible();
  done();
});

test('H04 a manager cannot read a report\'s salary', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-karim'); await page.goto('/hr/employees/e-maya');
  await expect(page.getByRole('tab', { name: 'Sensitive' })).toHaveCount(0);
  done();
});

test('H05 expense claim: submit, approve, reimburse', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/hr/expenses');
  await page.getByTestId('new-claim').click();
  const d = page.getByRole('dialog');
  await d.getByLabel(/^Title/).fill('Client lunch');
  await d.getByLabel(/^What 1/).fill('Lunch');
  await d.getByLabel(/^Amount \(AED\) 1/).fill('120.50');
  await expect(d.getByText('AED 120.50')).toBeVisible();
  await axe(page, 'claim dialog');
  await page.getByTestId('claim-submit').click();
  await switchUser(page, 'u-karim'); await page.goto('/hr/expenses');
  await page.getByText('Client lunch').first().click(); await page.getByTestId('claim-approve').click();
  await switchUser(page, 'u-dana'); await page.goto('/hr/expenses');
  await page.getByText('Client lunch').first().click(); await page.getByTestId('claim-paid').click();
  await expect(page.getByText('Reimbursed').first()).toBeVisible();
  done();
});

test('H06 recruitment: consent required, then hire creates an employee on probation', async ({ page }, info) => {
  const done = guard(page); await signIn(page, 'u-dana'); await page.goto('/hr/recruitment');
  await page.getByTestId('add-candidate').click();
  const d = page.getByRole('dialog'); await d.getByLabel(/^Full name/).fill('Rana Saleh');
  await page.getByTestId('candidate-save').click();
  await expect(d.getByText(/agreed to us keeping/)).toBeVisible();
  await d.getByRole('checkbox').check(); await page.waitForTimeout(700); await page.getByTestId('candidate-save').click();
  await expect(page.getByText('Rana Saleh').first()).toBeVisible();
  if (info.project.name.startsWith('phone')) await page.getByLabel('Stage', { exact: true }).selectOption({ label: 'Offer (1)' });
  await page.getByRole('button', { name: /^Hire / }).first().click();
  await page.getByTestId('hire-go').click();
  await page.goto('/hr/employees'); await expect(page.getByText('On probation').first()).toBeVisible();
  done();
});

test('H07 pay sheet to WPS file, with problems listed first', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/hr/payroll');
  await page.getByTestId('new-sheet').click();
  await page.getByLabel('Add a person').selectOption({ label: 'Maya Joseph' });
  await page.getByRole('button', { name: /Fill basic pay from salary records/ }).click();
  await expect(page.getByLabel(/^Basic · Maya/)).toHaveValue('9000.00');
  await page.getByLabel(/^Bank routing code · Maya/).fill('123456789');
  await page.getByTestId('save-sheet').click();
  await page.getByTestId('finalise').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('wps').click()]);
  const text = (await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8'));
  expect(text).toContain('EDR,12345678901234,123456789,AE070331234567890123456');
  expect(text).toContain('SCR,1234567,987654321');
  await axe(page, 'pay sheet');
  done();
});

test('H08 expiry reminders go out once', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-dana'); await page.goto('/hr/expiry');
  await expect(page.getByText('Passport').first()).toBeVisible();
  await page.getByTestId('sweep').click(); await expect(page.getByText(/new reminder\(s\) sent/)).toBeVisible();
  await page.waitForTimeout(700); await page.getByTestId('sweep').click(); await expect(page.getByText('0 new reminder(s) sent.')).toBeVisible();
  done();
});

test('H09 Arabic: RTL direction and accessible time-off page', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/hr/leave');
  await page.getByRole('radio', { name: 'العربية' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.locator('h1').first().waitFor(); await axe(page, 'leave in Arabic');
  done();
});

test('H10 module switch between CRM and HR', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('phone'), 'the switch lives in the menu on a phone');
  const done = guard(page); await signIn(page, 'u-dana');
  await page.getByRole('group', { name: 'Module' }).getByRole('button').click(); await page.getByRole('link', { name: 'HR', exact: true }).click(); await page.waitForURL(/\/hr$/);
  await page.getByRole('group', { name: 'Module' }).getByRole('button').click(); await page.getByRole('link', { name: 'CRM', exact: true }).click(); await page.waitForURL(/\/crm$/);
  done();
});
