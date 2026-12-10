import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
// Own config: runs this app's unit tests only (the monorepo root config covers the shared packages).
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts'], exclude: ['**/node_modules/**', '**/*.int.test.ts'] },
});
