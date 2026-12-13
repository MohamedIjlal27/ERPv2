import { defineConfig } from '@playwright/test';
// The whole app, built for the Node server (npm run export:server), served by the real server over a real PostgreSQL database.
// Start it with: bash scripts/e2e-server.sh  (it prepares the database, builds the app and runs this file).
const port = Number(process.env.E2E_SERVER_PORT ?? 8798);
export default defineConfig({
  testDir: 'e2e-server', timeout: 60_000, fullyParallel: false, workers: 1, globalSetup: './e2e-server/setup.ts',
  reporter: [['list']], use: { baseURL: `http://127.0.0.1:${port}`, trace: 'off', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run server', url: `http://127.0.0.1:${port}/healthz`, reuseExistingServer: false, timeout: 60_000,
    env: { DATABASE_URL: process.env.E2E_DATABASE_URL ?? '', PORT: String(port), HOST: '127.0.0.1', STATIC_DIR: `${process.cwd()}/dist-server`, JOBS: 'off', AUTH_RATE_PER_MIN: '1000', MAIL_MODE: 'console', LOG_LEVEL: 'warn', FILES_DIR: '/tmp/suite-e2e-files' } },
  projects: [
    { name: 'phone-390', use: { browserName: 'chromium', viewport: { width: 390, height: 844 } } },
    { name: 'desktop-1440', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
  ],
});
