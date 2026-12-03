import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';

/** Every spec: fail on console errors, page errors and 5xx; `axe(page, name)` scans WCAG 2.1 A/AA. */
export const test = base.extend<{ guard: void }>({
  guard: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ROUTE_NAMES_CHANGED/.test(m.text())) problems.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 500) problems.push(`5xx: ${r.url()}`); });
    await use();
    expect(problems, 'console errors / 5xx').toEqual([]);
  }, { auto: true }],
});
export { expect };

export async function axe(page: Page, screen: string) {
  await page.waitForTimeout(400);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${screen}: ${v.id} (${v.impact}) x${v.nodes.length} e.g. ${v.nodes[0]?.target.join(' ')}`), `axe ${screen}`).toEqual([]);
}

/** Money strings are wrapped in Unicode isolates (⁨…⁩); match on the digits. */
export const aed = (s: string) => new RegExp(`AED\\s*${s.replace('.', '\\.')}`);

export async function payFrom(page: Page, method: 'Pay by card' | 'Apple Pay' = 'Pay by card', outcome = 'Approve') {
  await expect(page.getByRole('heading', { name: 'Add a tip?' })).toBeVisible();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('heading', { name: 'Check and pay' })).toBeVisible();
  await page.getByRole('button', { name: method }).click();
  await expect(page).toHaveURL(/dev\/fake-psp/);
  await page.getByRole('button', { name: outcome, exact: true }).click();
}

export async function login(page: Page, who: string) {
  await page.goto('/dashboard/login');
  await page.getByRole('button', { name: who }).click();
  await expect(page).not.toHaveURL(/login/);
}
