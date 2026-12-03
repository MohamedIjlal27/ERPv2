// Serves apps/web/dist like a static host: clean URLs, then [param] folders, then +not-found.
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
const root = new URL('../apps/web/dist/', import.meta.url).pathname;
const port = Number(process.env.PORT ?? 8099);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const isFile = (p) => existsSync(p) && statSync(p).isFile();
function resolve(dir, parts) {
  if (!parts.length) return isFile(join(dir, 'index.html')) ? join(dir, 'index.html') : null;
  const [head, ...rest] = parts;
  if (!rest.length && isFile(join(dir, `${head}.html`))) return join(dir, `${head}.html`);
  if (existsSync(join(dir, head)) && statSync(join(dir, head)).isDirectory()) { const r = resolve(join(dir, head), rest); if (r) return r; }
  for (const d of readdirSync(dir)) {
    if (!d.startsWith('[')) continue;
    const full = join(dir, d);
    if (statSync(full).isDirectory()) { const r = resolve(full, rest); if (r) return r; }
    else if (!rest.length && d.endsWith('].html')) return full;
  }
  return null;
}
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(root, path);
  if (!isFile(file)) file = resolve(root, path.split('/').filter(Boolean)) ?? join(root, '+not-found.html');
  res.writeHead(file.endsWith('+not-found.html') ? 404 : 200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(port, () => console.log(`serving ${root} on ${port}`));
