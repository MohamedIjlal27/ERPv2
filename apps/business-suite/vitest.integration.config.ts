import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
// Adapter tests against a real Postgres with the real migrations. Started by supabase/tests/integration.sh (they skip themselves if no database is running).
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/**/*.int.test.ts', 'server/**/*.int.test.ts'], testTimeout: 120_000, hookTimeout: 120_000, fileParallelism: false, pool: 'forks' },
});
