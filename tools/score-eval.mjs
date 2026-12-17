// Scores one agent answer against one eval case. Exit 0 when every expected finding is named (rule
// id and file) and no mustNotReport entry is named outside the Notes section.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function score(expected, answer) {
  const body = answer.split(/^#*\s*\**Notes\**/im)[0];
  const blocks = body.split(/\n(?=\s*\[?FR-[A-Z]\d{2})/);
  const names = (rule, file) => blocks.some((b) => b.includes(rule) && b.includes(file));
  const missed = expected.findings.filter((f) => !names(f.rule, f.file));
  const wrong = expected.mustNotReport.filter((f) => names(f.rule, f.file));
  return { ok: !missed.length && !wrong.length, missed, wrong };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir, answerPath] = process.argv.slice(2);
  if (!dir || !answerPath) { console.error('usage: node tools/score-eval.mjs <case folder> <answer file>'); process.exit(2); }
  const r = score(JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8')), readFileSync(answerPath, 'utf8'));
  for (const m of r.missed) console.log(`missed  ${m.rule} ${m.file}: ${m.why}`);
  for (const w of r.wrong) console.log(`wrong   ${w.rule} ${w.file}: ${w.why}`);
  console.log(r.ok ? 'pass' : 'fail');
  process.exit(r.ok ? 0 : 1);
}
