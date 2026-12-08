// Gate: every detector is seen to fail. For each detector, its bad fixture is scanned with that
// detector removed, and the rule must disappear. A detector whose rule is still raised without it
// is either dead or its fixture does not test it, and either way the bad fixture proves nothing.
import { DETECTORS } from '../src/scan/detectors.js';
import { listFixtures, scanOne } from '../test/fixtures.js';

const fx = listFixtures();
const problems = [];
for (const d of DETECTORS) {
  const key = d.id.split('/')[1];
  const f = fx.find((x) => x.rule === d.rule && x.kind === 'bad' && x.key === key);
  if (!f) { problems.push(`${d.id}: no bad fixture`); continue; }
  const withIt = scanOne(f.path, f.name).findings.some((x) => x.rule === d.rule);
  const without = scanOne(f.path, f.name, { disable: [d.id] }).findings.some((x) => x.rule === d.rule);
  if (!withIt) problems.push(`${d.id}: its bad fixture does not raise ${d.rule}`);
  if (without) problems.push(`${d.id}: ${d.rule} is still raised with the detector removed`);
}
if (problems.length) { console.error(`check:mutation FAILED\n${problems.join('\n')}`); process.exit(1); }
console.log(`check:mutation ok: ${DETECTORS.length} detectors, each seen to fail on its own fixture`);
