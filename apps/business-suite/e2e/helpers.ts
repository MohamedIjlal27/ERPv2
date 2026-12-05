import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Fails the test on console errors and 5xx responses. */
export function guard(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Download the React DevTools/.test(m.text())) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`); });
  return () => expect(problems, problems.join('\n')).toEqual([]);
}
export async function signIn(page: Page, id = 'u-noura') {
  await page.goto('/login');
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
  await page.reload();
  await page.getByTestId(`login-${id}`).click();
  await page.waitForURL(/\/crm/);
}
export async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`), `axe on ${label}`).toEqual([]);
}

/** Change who is signed in without wiping the demo data (the demo keeps its session inside the same store). */
export async function switchUser(page: Page, id: string) {
  const has = await page.evaluate(() => !!localStorage.getItem('bs:fake:v4'));
  if (!has) { await page.goto('/login'); await page.getByTestId(`login-${id}`).click(); await page.waitForURL(/\/crm/); return; }
  await page.evaluate((uid) => { const db = JSON.parse(localStorage.getItem('bs:fake:v4')!); db.session = uid; localStorage.setItem('bs:fake:v4', JSON.stringify(db)); }, id);
  await page.goto('/crm'); await page.reload();
}
