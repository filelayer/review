// npm run verify: the whole contract, the same list locally and in CI. A step that cannot run is
// reported as UNRUN and fails verify; nothing is counted as passed that did not run.
import { spawnSync } from 'node:child_process';

const steps = [
  ['test', ['node', '--test', 'test/*.test.js']],
  ['check:rule-docs', ['node', 'tools/gen-rule-docs.mjs', '--check']],
  ['check:no-network', ['node', 'tools/check-no-network.mjs']],
  ['check:neutral-fixes', ['node', 'tools/check-neutral-fixes.mjs']],
  ['check:coming-soon-roadmap', ['node', 'tools/check-coming-soon-roadmap.mjs']],
  ['check:skill', ['node', 'tools/gen-skill.mjs', '--check']],
  ['check:demo-version', ['node', 'tools/check-demo-version.mjs']],
  ['check:tarball', ['node', 'tools/check-tarball.mjs']],
  ['check:mutation', ['node', 'tools/check-mutation.mjs']],
];
let failed = 0;
for (const [name, [cmd, ...args]] of steps) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname });
  const state = r.error ? 'UNRUN' : r.status === 0 ? 'ok' : 'FAILED';
  if (state !== 'ok') failed++;
  console.log(`verify: ${name} ${state}`);
}
console.log(failed ? `verify: ${failed} of ${steps.length} steps did not pass` : `verify: all ${steps.length} steps passed`);
process.exit(failed ? 1 : 0);
