// Screenshots of the clone for replica/clone-screens (phone + desktop, EN + a few AR). Run: node e2e/screens.mjs (server on 8099)
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = new URL('../replica/clone-screens/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const pages = [['S90-home', '/'], ['S01-landing', '/t/demo-12'], ['S02-bill', '/t/demo-12/bill'], ['S03-split', '/t/demo-12/pay'], ['S16-menu', '/t/demo-12/menu'],
  ['S21-link', '/l/deposit-terrace'], ['S21-link-expired', '/l/event-old'], ['S98-pricing', '/pricing'], ['S94-book-demo', '/book-demo'], ['dev-fake-pos', '/dev/fake-pos']];
const b = await chromium.launch();
for (const [kind, opts] of [['phone', { ...devices['iPhone 13'] }], ['desktop', { viewport: { width: 1366, height: 900 } }]]) {
  for (const lang of ['en', 'ar']) {
    const ctx = await b.newContext(opts);
    await ctx.addInitScript((l) => localStorage.setItem('locale', l), lang);
    const p = await ctx.newPage();
    for (const [name, url] of lang === 'ar' ? pages.slice(1, 5) : pages) {
      await p.goto('http://localhost:8099' + url); await p.waitForTimeout(1500);
      await p.screenshot({ path: `${out}${name}-${kind}-${lang}.png`, fullPage: kind === 'phone' });
    }
    if (lang === 'en') {
      await p.goto('http://localhost:8099/dashboard/login'); await p.waitForTimeout(1000);
      await p.getByRole('button', { name: 'Noura · Owner' }).click(); await p.waitForTimeout(1500);
      for (const d of ['', 'payments', 'reconciliation', 'tips']) { await p.goto('http://localhost:8099/dashboard/' + d); await p.waitForTimeout(1500); await p.screenshot({ path: `${out}D-${d || 'overview'}-${kind}.png` }); }
    }
    await ctx.close();
  }
}
await b.close(); console.log('done');
