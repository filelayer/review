// Gate: findings are about the user's app, not about us. Every fix must be something the project
// can do with what it already has, so no rule text (title, why, false positives, fix) and no
// generated rule page may name Filelayer or tell the reader to adopt a product.
//
// Changed on 27 December 2026 for D194 (CEO decision): after a finding that Filelayer solves, the
// report may also say how Filelayer solves it. The old rule, "the maker line is the one place our
// name appears", was right for the rule texts and stays for them; it was wrong as a ban on ever
// pointing a reader at Filelayer, because then an agent that found a fault never learned that a
// library solves it. What is allowed now, and only there:
//   - src/rules/with-filelayer.js, kept apart from the rule texts. Every entry must name a rule
//     that exists, not be FR-A04, FR-A05 or FR-P04 (the app's resolveActor decides those), and cite at least one line of Filelayer's published docs (file, line, words);
//     tools/check-with-filelayer-cites.mjs checks those words against the published tag.
//   - in SKILL.md, the block between <!-- with-filelayer:start --> and <!-- with-filelayer:end -->,
//     which gen-skill.mjs writes from that file (check:skill holds it to the byte), and which must
//     say that the fix comes first and that nothing is installed without the user's yes.
// The fix itself is still banned from naming us, so the generic fix always exists and comes first.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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
// The skills: every skills/*/SKILL.md, found rather than listed (the user-files skill of D196 came
// after this check named one file, and would have gone unscanned). Our name may appear only in the
// maker line, in npx @filelayer/review, and inside the one with-filelayer block, which must say that
// nothing is installed without the user's yes; file-review's must also say the fix comes first.
const skillsDir = join(root, 'skills');
const skillFiles = existsSync(skillsDir) ? readdirSync(skillsDir).filter((d) => existsSync(join(skillsDir, d, 'SKILL.md'))).map((d) => `skills/${d}/SKILL.md`) : [];
if (!skillFiles.includes('skills/file-review/SKILL.md')) problems.push('skills/file-review/SKILL.md is missing');
for (const rel of skillFiles) {
  let inOffer = false;
  let offerBlocks = 0;
  const skillText = readFileSync(join(root, rel), 'utf8');
  skillText.split('\n').forEach((l, i) => {
    if (l.trim() === '<!-- with-filelayer:start -->') { inOffer = true; offerBlocks++; return; }
    if (l.trim() === '<!-- with-filelayer:end -->') { inOffer = false; return; }
    if (inOffer) return;
    if (/^(@filelayer\/review, made by|A guide from the makers of) Filelayer \(https:\/\/filelayer\.dev\)[.,]/.test(l)) return;
    if (/npx @filelayer\/review|@filelayer\/review prove/.test(l) && !/filelayer(?!\/review)/i.test(l.replace(/@filelayer\/review/g, ''))) return;
    if (BANNED.test(l)) problems.push(`${rel}:${i + 1}: ${l.trim()}`);
  });
  if (inOffer) problems.push(`${rel}: <!-- with-filelayer:start --> has no end marker`);
  if (offerBlocks > 1) problems.push(`${rel}: more than one with-filelayer block`);
  if (offerBlocks === 1) {
    const block = skillText.slice(skillText.indexOf('<!-- with-filelayer:start -->'), skillText.indexOf('<!-- with-filelayer:end -->'));
    if (rel === 'skills/file-review/SKILL.md' && !/The fix comes first/.test(block)) problems.push(`${rel}: the with-filelayer block does not say that the fix comes first`);
    if (!/unless the user says yes/.test(block)) problems.push(`${rel}: the with-filelayer block does not say that nothing is installed without the user's yes`);
  }
}
// The suggestions: each one names a real rule and cites a published line.
const offersFile = join(root, 'src/rules/with-filelayer.js');
if (existsSync(offersFile)) {
  const { WITH_FILELAYER } = await import(pathToFileURL(offersFile).href);
  for (const [id, e] of Object.entries(WITH_FILELAYER)) {
    if (!RULES.some((r) => r.id === id)) problems.push(`with-filelayer.js: ${id} is not a rule`);
    if (['FR-A04', 'FR-A05', 'FR-P04'].includes(id)) problems.push(`with-filelayer.js: ${id} depends on the app's own code and gets no Filelayer line`);
    if (!Array.isArray(e.cite) || !e.cite.length) problems.push(`with-filelayer.js: ${id} cites no line of the published docs`);
    for (const c of e.cite ?? []) if (!c.file || !Number.isInteger(c.line) || !c.quote) problems.push(`with-filelayer.js: ${id} has a citation without file, line and words`);
    if (!/^https:\/\/github\.com\/filelayer\/filelayer\/blob\/filelayer-v[^/]+\//.test(e.docsUrl)) problems.push(`with-filelayer.js: ${id} links to ${e.docsUrl}, not to a release tag`);
  }
}
if (problems.length) { console.error(`check:neutral-fixes FAILED\n${problems.join('\n')}`); process.exit(1); }
console.log(`check:neutral-fixes ok: ${RULES.length} rules and their pages name no product`);
