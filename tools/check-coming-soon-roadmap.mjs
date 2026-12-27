// Gate (offline, a step of npm run verify and so of CI): every coming-soon line is held to the copy
// of Filelayer's ROADMAP.md at ROADMAP_REF that this repository keeps in tools/data/. For each entry
// of src/rules/coming-soon.js: its anchor exists, the cited line has the quoted words, that line
// falls inside the entry its anchor opens, and its planned version is exactly the one version that
// entry states, compared as a whole token (D195).
//
// Exists because until 27 December 2026 the only comparison with ROADMAP.md was in
// tools/check-with-filelayer-cites.mjs, which needs the network and is not a step of verify: with
// FR-U04 planned for 1.0.0-alpha.7 (the ROADMAP says 1.0.0-alpha.8), verify passed 7 of 7. That
// the copy here is byte for byte the file at ROADMAP_REF is checked by the network tool; changing
// ROADMAP_REF without adding its copy fails here, because the copy's name comes from the ref.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { COMING_SOON, ROADMAP_REF } from '../src/rules/coming-soon.js';
import { roadmapProblems, vendoredPath } from './lib/roadmap.mjs';

const root = new URL('..', import.meta.url).pathname;
const ids = Object.keys(COMING_SOON);
if (!ids.length) { console.log('check:coming-soon-roadmap ok: no coming-soon entries'); process.exit(0); }
const file = join(root, vendoredPath(ROADMAP_REF));
if (!existsSync(file)) {
  console.error(`check:coming-soon-roadmap FAILED: ${vendoredPath(ROADMAP_REF)} is missing; add ROADMAP.md at ${ROADMAP_REF} there`);
  process.exit(1);
}
const problems = roadmapProblems(readFileSync(file, 'utf8').split('\n'), COMING_SOON);
if (problems.length) { console.error(`check:coming-soon-roadmap FAILED (${vendoredPath(ROADMAP_REF)}):\n  ${problems.join('\n  ')}`); process.exit(1); }
console.log(`check:coming-soon-roadmap ok: ${ids.length} coming-soon entries, each inside its entry of ${vendoredPath(ROADMAP_REF)} with that entry's version`);
