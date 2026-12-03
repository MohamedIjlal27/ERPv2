import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: true,
  workers: 3,
  reporter: [['list'], ['json', { outputFile: 'replica/e2e-results.json' }]],
  use: { baseURL: 'http://localhost:8099', trace: 'off', screenshot: 'only-on-failure' }, // trace recorder hangs on RN-web pages (see bugs.md)
  webServer: { command: 'node e2e/serve.mjs', url: 'http://localhost:8099/', reuseExistingServer: true },
  projects: [
    { name: 'phone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
});
