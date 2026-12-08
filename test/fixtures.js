// Discovers fixtures rather than listing them: test/fixtures/<rule>/<detector key>.bad.<ext> must
// raise <rule>; any *.good.* must not. Each fixture is scanned alone in a fresh temp folder.
import { readdirSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scan } from '../src/scan/index.js';

export const FIXTURES = new URL('./fixtures/', import.meta.url).pathname;

export function listFixtures() {
  const out = [];
  for (const rule of readdirSync(FIXTURES)) for (const name of readdirSync(join(FIXTURES, rule))) {
    const m = /^(.+)\.(bad|good)\.[^.]+$/.exec(name);
    if (m) out.push({ rule, key: m[1], kind: m[2], name, path: join(FIXTURES, rule, name) });
  }
  return out;
}

export function scanOne(path, name, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'review-fx-'));
  try {
    copyFileSync(path, join(dir, name.replace(/\.(bad|good)\./, '.')));
    return scan(dir, { ignores: [], ...options });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
