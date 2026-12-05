import { test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

const PAGES = ['/hr', '/hr/employees', '/hr/employees/e-maya', '/hr/org', '/hr/leave', '/hr/attendance', '/hr/expenses', '/hr/recruitment', '/hr/expiry', '/hr/payroll'];
for (const p of PAGES) {
  test(`HR page opens and is accessible: ${p}`, async ({ page }) => {
    const done = guard(page);
    await signIn(page, p === '/hr/payroll' ? 'u-hamad' : 'u-dana');
    await page.goto(p);
    await page.locator('h1').first().waitFor();
    await page.waitForTimeout(500);
    await axe(page, p);
    done();
  });
}
test('an employee sees the HR pages that apply to them', async ({ page }) => {
  const done = guard(page);
  await signIn(page, 'u-maya');
  for (const p of ['/hr', '/hr/leave', '/hr/attendance', '/hr/expenses', '/hr/org']) { await page.goto(p); await page.locator('h1').first().waitFor(); await axe(page, `maya ${p}`); }
  done();
});
