// Gate: only src/net/client.js can open a connection. Exists because the promise "no telemetry, and
// no network except to the app (prove) or the storage service (storage) you point it at" is only true if no module other than src/net/client.js can open a
// connection, and a dependency or a helper added later could quietly break it. It scans every file
// under src/ (discovered, not listed) for network modules and global network calls, and fails on
// any hit outside the one allowed module. It also fails if package.json gains a runtime
// dependency, since a dependency's own network use would not be scanned here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const ALLOWED = new Set(['src/net/client.js']);
const NETWORK = [
  /from\s+['"](node:)?(http|https|http2|net|tls|dgram|dns|child_process|worker_threads)['"]/,
  /require\(\s*['"](node:)?(http|https|http2|net|tls|dgram|dns|child_process)['"]\s*\)/,
  /import\(\s*['"](node:)?(http|https|http2|net|tls|dgram|dns|child_process)['"]\s*\)/,
  /\bfetch\s*\(/,
  // The global fetch taken under another name (seen in the storage client ported from audit).
  /\b(globalThis|self|window|global)\s*\.\s*fetch\b|\b(globalThis|self|window|global)\s*\[\s*['"]fetch['"]\s*\]/,
  /\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|navigator\.sendBeacon/,
];
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const problems = [];
const files = walk(join(root, 'src')).filter((p) => /\.(m?js|cjs|ts)$/.test(p));
for (const abs of files) {
  const rel = relative(root, abs);
  if (ALLOWED.has(rel)) continue;
  readFileSync(abs, 'utf8').split('\n').forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '');
    if (NETWORK.some((re) => re.test(code))) problems.push(`${rel}:${i + 1}: ${line.trim()}`);
  });
}
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
  if (pkg[field] && Object.keys(pkg[field]).length) problems.push(`package.json: ${field} is not empty; a runtime dependency's network use is not scanned here`);
}
if (problems.length) { console.error(`check:no-network FAILED (${problems.length})\n${problems.join('\n')}`); process.exit(1); }
console.log(`check:no-network ok: ${files.length} files under src/, network only in ${[...ALLOWED].join(', ')}, no runtime dependencies`);
