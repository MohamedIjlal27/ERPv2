import { test } from '@playwright/test';
import { axe, guard, signIn } from './helpers';
import { PAGES } from './pages';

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
