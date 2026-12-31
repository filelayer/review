// Gate (offline, a step of npm run verify and so of CI): the live demo in demo/ runs the version of
// @filelayer/review this checkout is, named exactly: demo/package.json's start script calls
// @filelayer/review@<package.json version> and no other version or tag of it.
//
// Exists because the README's first line opens demo/ on StackBlitz, and 06 asked on PR 25
// (31 Dec 2026) that it install a fixed version rather than @latest: a pinned version shows what this
// README describes, and changes only through a reviewed commit. The release commit moves it with the
// version; until that version is on npm, the demo of main names one that is about to be published.
//
//   node tools/check-demo-version.mjs [root]     # root defaults to this checkout (a test passes another)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? new URL('..', import.meta.url).pathname;
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const demo = JSON.parse(readFileSync(join(root, 'demo', 'package.json'), 'utf8'));
const start = demo.scripts?.start ?? '';
const named = [...start.matchAll(/@filelayer\/review(?:@(\S+))?/g)].map((m) => m[1] ?? '(no version)');
const problems = [];
if (!named.length) problems.push('demo/package.json start script does not run @filelayer/review');
for (const v of named) if (v !== version) problems.push(`demo/package.json start script runs @filelayer/review@${v}; this checkout is ${version}`);
if (problems.length) { console.error(`check:demo-version FAILED\n${problems.join('\n')}`); process.exit(1); }
console.log(`check:demo-version ok: demo/ runs @filelayer/review@${version}`);
