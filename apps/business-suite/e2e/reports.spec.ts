import { expect, test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

test('the business overview shows each module the person may use', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/overview'); await page.getByRole('heading', { name: 'Business overview' }).waitFor();
  await expect(page.getByText('Open pipeline').first()).toBeVisible(); await expect(page.getByText('Shop, last 30 days')).toBeVisible(); await expect(page.getByText('Leave waiting for my decision')).toBeVisible(); await axe(page, 'overview admin'); done();
});
test('a rep without shop or HR rights sees only sales on the overview', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sana'); await page.goto('/overview'); await page.getByRole('heading', { name: 'Business overview' }).waitFor(); await page.waitForTimeout(600);
  await expect(page.getByText('Open pipeline').first()).toBeVisible(); await expect(page.getByText('Shop, last 30 days')).toHaveCount(0); await axe(page, 'overview read-only'); done();
});
test('people reports: tabs, date range and CSV download', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-dana'); await page.goto('/hr/reports'); await page.getByRole('heading', { name: 'People reports' }).waitFor(); await expect(page.getByText('Total').first()).toBeVisible(); await axe(page, 'people reports headcount');
  const dl = page.waitForEvent('download'); await page.getByTestId('csv-headcount').click(); expect((await dl).suggestedFilename()).toMatch(/^headcount-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv$/);
  for (const t of ['Hires and leavers', 'Leave', 'Attendance', 'Recruitment', 'Documents expiring']) { await page.getByRole('tab', { name: t, exact: true }).click(); await axe(page, `people reports ${t}`); }
  await page.getByLabel('From').fill('2026-13-99'); await expect(page.getByText('Check the dates.')).toBeVisible(); done();
});
test('a manager sees people reports for their team only', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-karim'); await page.goto('/hr/reports'); await expect(page.getByText(/you and the people who report to you/)).toBeVisible(); await expect(page.getByRole('tab', { name: 'Documents expiring' })).toHaveCount(0); done();
});
test('a CRM report can be downloaded and emailed weekly', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/reports'); await page.getByRole('button', { name: 'Run report' }).click(); await expect(page.getByTestId('report-csv')).toBeVisible();
  const dl = page.waitForEvent('download'); await page.getByTestId('report-csv').click(); expect((await dl).suggestedFilename()).toMatch(/^report-opportunity-/);
  await page.getByLabel('Save as').fill('Weekly pipeline'); await page.getByRole('button', { name: /^Save/ }).first().click(); await page.getByLabel('Email me Weekly pipeline').selectOption('weekly'); await expect(page.getByLabel('Email me Weekly pipeline')).toHaveValue('weekly'); await axe(page, 'reports with subscription'); done();
});
