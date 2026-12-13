import { test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';

const PAGES = ['/crm/inbox', '/crm/outreach', '/crm/collab', '/crm/automation', '/crm/platform', '/crm', '/crm/today', '/crm/leads', '/crm/accounts', '/crm/contacts', '/crm/opportunities', '/crm/pipeline', '/crm/quotes', '/crm/activities', '/crm/products', '/crm/forecast', '/crm/reports', '/crm/dashboards', '/crm/import', '/admin/users', '/admin/permissions', '/admin/fields', '/admin/audit', '/admin/privacy', '/admin/settings'];
for (const p of PAGES) {
  test(`opens and is accessible: ${p}`, async ({ page }) => {
    const done = guard(page);
    await signIn(page);
    await page.goto(p);
    await page.locator('h1').first().waitFor();
    await page.waitForTimeout(400);
    await axe(page, p);
    done();
  });
}
