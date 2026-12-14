// Server functions are bundled on their own, so they cannot import from the app or the monorepo. This copies the one generic file they need (the field-encryption helpers),
// byte for byte. A unit test fails if the copies drift from the originals.
import { copyFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
for (const [from, to] of [['../../../packages/crypto/src/index.ts', '../server/src/shared/crypto.ts'], ['../src/core/card.ts', '../server/src/shared/card.ts'], ['../src/core/pdf.ts', '../server/src/shared/pdf.ts']]) copyFileSync(new URL(from, `file://${here}`), new URL(to, `file://${here}`));
console.log('server function shared files synced');
