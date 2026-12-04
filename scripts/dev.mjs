#!/usr/bin/env node
/**
 * Starts every app at once from the repo root: `npm run dev`.
 *   web   (site, guest pay, dashboard, POS)  http://localhost:8081
 *   staff                                     http://localhost:8082
 *   diner (rewards)                           http://localhost:8083
 * Pick some with names: `npm run dev -- web staff`. Ctrl+C stops them all.
 */
import { spawn } from 'node:child_process';

const APPS = {
  web: { port: 8081, color: 36 },
  staff: { port: 8082, color: 35 },
  diner: { port: 8083, color: 33 },
};

const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const unknown = wanted.filter((a) => !(a in APPS));
if (unknown.length) {
  console.error(`Unknown app: ${unknown.join(', ')}. Choose from: ${Object.keys(APPS).join(', ')}`);
  process.exit(1);
}
const names = wanted.length ? wanted : Object.keys(APPS);
const width = Math.max(...names.map((n) => n.length));
const children = new Map();
let stopping = false;

function prefix(name, stream, out) {
  const tag = `\x1b[${APPS[name].color}m${name.padEnd(width)} |\x1b[0m `;
  let buf = '';
  stream.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const l of lines) out.write(tag + l + '\n');
  });
  stream.on('end', () => { if (buf) out.write(tag + buf + '\n'); });
}

for (const name of names) {
  const { port } = APPS[name];
  const child = spawn('npx', ['expo', 'start', '--web', '--port', String(port)], {
    cwd: new URL(`../apps/${name}/`, import.meta.url),
    env: { ...process.env, CI: '1', FORCE_COLOR: '1', BROWSER: 'none' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  children.set(name, child);
  prefix(name, child.stdout, process.stdout);
  prefix(name, child.stderr, process.stderr);
  child.on('exit', (code, signal) => {
    children.delete(name);
    if (!stopping) {
      console.error(`\x1b[31m${name} stopped (${signal ?? `exit ${code}`}). Stopping the others.\x1b[0m`);
      stop(code || 1);
    } else if (!children.size) process.exit(process.exitCode ?? 0);
  });
}

console.log(names.map((n) => `  ${n.padEnd(width)}  http://localhost:${APPS[n].port}`).join('\n'));

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children.values()) {
    try {
      if (process.platform === 'win32') child.kill();
      else process.kill(-child.pid, 'SIGTERM');
    } catch { /* already gone */ }
  }
  if (!children.size) process.exit(code);
  setTimeout(() => process.exit(code), 5000).unref();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
