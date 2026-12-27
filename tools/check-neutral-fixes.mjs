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
//
// Extended on 27 December 2026 for D195: src/rules/coming-soon.js may say that a Filelayer release
// is planned for a rule. Each entry must name a rule that exists, not be in with-filelayer.js too,
// not be FR-A04, FR-A05 or FR-P04 (the app's own code decides those), and cite a line of ROADMAP.md
// whose words contain the planned version; ROADMAP_REF must be a release tag or a commit, never a
// branch. tools/check-with-filelayer-cites.mjs checks the anchor and the words against that file.
// The version is compared as a whole token (tools/lib/roadmap.mjs): until 27 December 2026 this
// used includes(), and 1.0.0-alpha.1 passed against words that say 1.0.0-alpha.10.
//
// Extended again on 27 December 2026 for Filelayer Managed: src/rules/with-managed.js may give a
// bucket rule a line on what Managed does for its own buckets. Each entry must name a rule that
// exists, not be in with-filelayer.js (it may also be in coming-soon.js: 00 chose to show both
// when both are true, 27 December 2026), not be FR-A04, FR-A05 or FR-P04, cite a page on
// https://filelayer.dev with the exact words, and claim no key rotation, encryption or certification
// (00, D195: the bucket sentence makes none). The citation tool checks the words on the page.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RULES } from '../src/rules/registry.js';
import { hasVersion } from './lib/roadmap.mjs';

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
const soonFile = join(root, 'src/rules/coming-soon.js');
if (existsSync(soonFile)) {
  const { COMING_SOON, ROADMAP_REF } = await import(pathToFileURL(soonFile).href);
  const { WITH_FILELAYER: offered } = existsSync(offersFile) ? await import(pathToFileURL(offersFile).href) : { WITH_FILELAYER: {} };
  const ids = Object.keys(COMING_SOON);
  if (ids.length && !(/^filelayer-v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(ROADMAP_REF ?? '') || /^[0-9a-f]{40}$/.test(ROADMAP_REF ?? ''))) problems.push(`coming-soon.js: ROADMAP_REF ${ROADMAP_REF} is not a release tag or a full commit`);
  for (const [id, e] of Object.entries(COMING_SOON)) {
    if (!RULES.some((r) => r.id === id)) problems.push(`coming-soon.js: ${id} is not a rule`);
    if (offered[id]) problems.push(`coming-soon.js: ${id} is also in with-filelayer.js; a rule has one or the other`);
    if (['FR-A04', 'FR-A05', 'FR-P04'].includes(id)) problems.push(`coming-soon.js: ${id} depends on the app's own code and gets no Filelayer line`);
    if (!e.text || !e.planned || !e.anchor) problems.push(`coming-soon.js: ${id} needs text, planned and anchor`);
    if (!e.cite || !Number.isInteger(e.cite.line) || !e.cite.quote) problems.push(`coming-soon.js: ${id} cites no line of ROADMAP.md`);
    else if (e.planned && !hasVersion(e.cite.quote, e.planned)) problems.push(`coming-soon.js: ${id} is planned for ${e.planned}, but the words it cites do not say that version as a whole token`);
  }
}
const managedFile = join(root, 'src/rules/with-managed.js');
if (existsSync(managedFile)) {
  const { WITH_MANAGED, MANAGED_ORIGIN } = await import(pathToFileURL(managedFile).href);
  const { WITH_FILELAYER: offered } = existsSync(offersFile) ? await import(pathToFileURL(offersFile).href) : { WITH_FILELAYER: {} };
  const { COMING_SOON: soon } = existsSync(soonFile) ? await import(pathToFileURL(soonFile).href) : { COMING_SOON: {} };
  if (MANAGED_ORIGIN !== 'https://filelayer.dev') problems.push(`with-managed.js: MANAGED_ORIGIN is ${MANAGED_ORIGIN}, not https://filelayer.dev`);
  for (const [id, e] of Object.entries(WITH_MANAGED)) {
    if (!RULES.some((r) => r.id === id)) problems.push(`with-managed.js: ${id} is not a rule`);
    if (offered[id]) problems.push(`with-managed.js: ${id} is also in with-filelayer.js; a rule with the Filelayer line has no other`);
    if (['FR-A04', 'FR-A05', 'FR-P04'].includes(id)) problems.push(`with-managed.js: ${id} depends on the app's own code and gets no Filelayer line`);
    if (!e.text || !e.page || !e.quote) problems.push(`with-managed.js: ${id} needs text, page and quote`);
    let u = null; try { u = new URL(e.page); } catch { /* reported below */ }
    if (!u || u.origin !== 'https://filelayer.dev') problems.push(`with-managed.js: ${id} cites ${e.page}, not a page on https://filelayer.dev`);
    if (/rotat|encrypt|certif|\biso\b|gdpr|soc ?2/i.test(e.text ?? '')) problems.push(`with-managed.js: ${id} claims rotation, encryption or a certification, which no published sentence supports`);
  }
}
if (problems.length) { console.error(`check:neutral-fixes FAILED\n${problems.join('\n')}`); process.exit(1); }
console.log(`check:neutral-fixes ok: ${RULES.length} rules and their pages name no product`);
