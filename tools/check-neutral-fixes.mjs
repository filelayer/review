// Gate: findings are about the user's app, not about us. Every fix must be something the project
// can do with what it already has, so no rule text (title, why, false positives, fix) and no
// generated rule page may name Filelayer or tell the reader to adopt a product. The maker line in
// the report and the README is the one place our name appears.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../src/rules/registry.js';

const root = new URL('..', import.meta.url).pathname;
const BANNED = /filelayer|\buse (our|a) (service|product|platform)\b|\bsign up\b/i;
const problems = [];
for (const r of RULES) {
  for (const k of ['title', 'why', 'falsePositives', 'fix']) if (BANNED.test(r[k])) problems.push(`${r.id}.${k}: ${r[k]}`);
}
const dir = join(root, 'rules');
if (existsSync(dir)) for (const n of readdirSync(dir)) {
  readFileSync(join(dir, n), 'utf8').split('\n').forEach((l, i) => { if (BANNED.test(l)) problems.push(`rules/${n}:${i + 1}: ${l.trim()}`); });
}
// The skill: our name may appear only in the maker line.
const skill = join(root, 'skills/file-review/SKILL.md');
if (existsSync(skill)) readFileSync(skill, 'utf8').split('\n').forEach((l, i) => {
  if (/^@filelayer\/review, made by Filelayer \(https:\/\/filelayer\.dev\)\./.test(l)) return;
  if (/npx @filelayer\/review|@filelayer\/review prove/.test(l) && !/filelayer(?!\/review)/i.test(l.replace(/@filelayer\/review/g, ''))) return;
  if (BANNED.test(l)) problems.push(`skills/file-review/SKILL.md:${i + 1}: ${l.trim()}`);
});
if (problems.length) { console.error(`check:neutral-fixes FAILED\n${problems.join('\n')}`); process.exit(1); }
console.log(`check:neutral-fixes ok: ${RULES.length} rules and their pages name no product`);
