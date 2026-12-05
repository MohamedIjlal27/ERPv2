import { defineConfig } from '@playwright/test';
// The same app built for a real database (EXPO_PUBLIC_DATA=supabase). The network is mocked in the tests: no real Supabase project is contacted.
export default defineConfig({
  testDir: 'e2e-live', timeout: 45_000, reporter: [['list']],
  use: { baseURL: 'http://localhost:8098', trace: 'off', viewport: { width: 1440, height: 900 } },
  webServer: { command: 'DIST=dist-live PORT=8098 node scripts/serve.mjs', url: 'http://localhost:8098/', reuseExistingServer: true },
  projects: [{ name: 'live-1440', use: { browserName: 'chromium' } }],
});
