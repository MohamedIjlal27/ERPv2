// Bundles each Edge Function into supabase/functions/<name>/index.js (self-contained ESM for the Deno runtime).
// Run: npm run build:functions -w @app/server. Deploy (needs YOUR Supabase project + CLI login):
//   supabase functions deploy <name>   (psp-webhook with --no-verify-jwt)
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../supabase/functions');
const names = ['guest-session', 'pay-reserve', 'pay-start', 'refund-create', 'lead-create', 'report-problem', 'card-machine', 'terminal-charge', 'einvoice-issue', 'psp-webhook'];
for (const name of names) {
  const entry = join(here, `.entry-${name}.ts`);
  writeFileSync(entry, `import { functions } from './src/edge/functions';\nimport { serve } from './src/edge/runtime';\nserve(functions[${JSON.stringify(name)}]);\n`);
  mkdirSync(join(out, name), { recursive: true });
  const r = await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', mainFields: ['module', 'main'], conditions: ['deno', 'worker', 'import'], outfile: join(out, name, 'index.js'), minify: true, legalComments: 'none', metafile: true, logLevel: 'warning' });
  const bytes = Object.values(r.metafile.outputs)[0].bytes;
  console.log(`${name.padEnd(16)} ${(bytes / 1024).toFixed(1)} KB`);
  (await import('node:fs')).rmSync(entry);
}
