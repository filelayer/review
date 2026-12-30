// Check (by hand, needs the network): every withFilelayer sentence rests on a line of Filelayer's
// published documentation (D194). For each entry in src/rules/with-filelayer.js it downloads the
// cited files from the tag FILELAYER_DOCS_TAG and fails if the quoted words are not on the line
// given, or if the docs link's anchor is not a heading of that file. It also says whether that tag
// is still the version on npm's next dist-tag; when it is not, the citations must be redone. And it
// fails when a coming-soon entry's planned version is already on next (or earlier than it).
//
// Not part of npm run verify on purpose: its answer changes when someone else publishes an alpha,
// and verify must not turn red on a publish this repository did not make. Run it before every
// bundle and before every release; the reviewer of the sentences runs it too.
//
//   node tools/check-with-filelayer-cites.mjs            # check
//   node tools/check-with-filelayer-cites.mjs --print    # also print each sentence with its lines
//   node tools/check-with-filelayer-cites.mjs --tag filelayer-v1.0.0-alpha.6
//       # check the same words against another tag, and print where each quote is there now, so
//       # the citations can be redone in one commit the day that release is on npm
//
// Filelayer Managed (src/rules/with-managed.js): each entry's page is downloaded and its text,
// without tags and with spaces collapsed, must contain the quoted words.
import { WITH_FILELAYER, FILELAYER_DOCS_TAG, FILELAYER_ABOUT } from '../src/rules/with-filelayer.js';
import { COMING_SOON, ROADMAP_REF } from '../src/rules/coming-soon.js';
import { WITH_MANAGED } from '../src/rules/with-managed.js';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { roadmapProblems, vendoredPath, shippedBy } from './lib/roadmap.mjs';

const root = new URL('..', import.meta.url).pathname;

const tagArg = process.argv.indexOf('--tag');
const TAG = tagArg > 0 ? process.argv[tagArg + 1] : FILELAYER_DOCS_TAG;
if (!/^filelayer-v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(TAG ?? '')) { console.error(`--tag ${TAG} is not a release tag`); process.exit(2); }
const moved = TAG !== FILELAYER_DOCS_TAG;
const raw = (file) => `https://raw.githubusercontent.com/filelayer/filelayer/${TAG}/packages/a1/${file}`;
const slug = (h) => h.replace(/^#+\s*/, '').trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
const print = process.argv.includes('--print');

const cache = new Map();
async function lines(file) {
  if (!cache.has(file)) {
    const res = await fetch(raw(file));
    if (!res.ok) throw new Error(`${raw(file)}: HTTP ${res.status}`);
    cache.set(file, (await res.text()).split('\n'));
  }
  return cache.get(file);
}

const problems = [];
let cites = 0;
try {
  // The rules' sentences, and what the user-files skill says Filelayer is (FILELAYER_ABOUT).
  for (const [id, e] of [...Object.entries(WITH_FILELAYER), ['about (user-files skill)', FILELAYER_ABOUT]]) {
    if (!e.cite.length) problems.push(`${id}: no citation`);
    if (print) console.log(`\n${id}: ${e.text}\n  docs: ${e.docsUrl}`);
    for (const c of e.cite) {
      cites++;
      const all = await lines(c.file);
      const l = all[c.line - 1] ?? '';
      if (!l.includes(c.quote)) {
        const now = all.flatMap((x, i) => (x.includes(c.quote) ? [i + 1] : []));
        problems.push(`${id}: ${c.file}:${c.line} does not contain "${c.quote}"${moved ? `; at ${TAG} it is on ${now.length ? `line ${now.join(', ')}` : 'no line: rewrite or drop the sentence'}` : `\n    the line is: ${l}`}`);
      }
      if (print) console.log(`  ${c.file}:${c.line}  ${l.trim()}`);
    }
    const anchors = (await lines(e.doc[0])).filter((l) => /^#{1,6} /.test(l)).map(slug);
    if (!anchors.includes(e.doc[1])) problems.push(`${id}: #${e.doc[1]} is not a heading of ${e.doc[0]}`);
  }
  // D195: each coming-soon entry against ROADMAP.md at ROADMAP_REF. The copy in tools/data/, which
  // the offline gate check-coming-soon-roadmap.mjs (a step of verify) reads, must be that file byte
  // for byte; then the same comparison runs on the downloaded file.
  if (Object.keys(COMING_SOON).length) {
    const res = await fetch(`https://raw.githubusercontent.com/filelayer/filelayer/${ROADMAP_REF}/ROADMAP.md`);
    if (!res.ok) throw new Error(`ROADMAP.md at ${ROADMAP_REF}: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const copy = join(root, vendoredPath(ROADMAP_REF));
    if (!existsSync(copy)) problems.push(`${vendoredPath(ROADMAP_REF)} is missing; it must be ROADMAP.md at ${ROADMAP_REF}`);
    else if (!readFileSync(copy).equals(bytes)) problems.push(`${vendoredPath(ROADMAP_REF)} is not byte for byte ROADMAP.md at ${ROADMAP_REF}`);
    const rm = bytes.toString('utf8').split('\n');
    for (const p of roadmapProblems(rm, COMING_SOON)) problems.push(p);
    for (const [id, e] of Object.entries(COMING_SOON)) {
      cites++;
      if (print) console.log(`\n${id} (coming soon): ${e.text} Planned for ${e.planned}.\n  ROADMAP.md:${e.cite.line}  ${(rm[e.cite.line - 1] ?? '').trim()}`);
    }
  }
  // Filelayer Managed: the words must be on the published page.
  for (const [id, e] of Object.entries(WITH_MANAGED)) {
    cites++;
    const res = await fetch(e.page);
    if (!res.ok) throw new Error(`${e.page}: HTTP ${res.status}`);
    const text = (await res.text()).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ');
    if (!text.includes(e.quote.replace(/\s+/g, ' '))) problems.push(`${id} (Managed): ${e.page} does not contain "${e.quote}"`);
    if (print) console.log(`\n${id} (Managed): ${e.text}\n  ${e.page}: "${e.quote}"`);
  }
} catch (err) {
  console.error(`check:with-filelayer-cites UNVERIFIED: ${err.message}`);
  process.exit(2);
}

let next = null;
try {
  const res = await fetch('https://registry.npmjs.org/filelayer');
  next = res.ok ? (await res.json())['dist-tags']?.next ?? null : null;
} catch { next = null; }
const tagVersion = TAG.replace(/^filelayer-v/, '');
// A coming-soon line must still be in the future: once npm's next is its planned version or later,
// "Planned for" names something a reader can already install. Move the entry to with-filelayer.js,
// with its citations from that release, or drop it.
if (next !== null) {
  for (const [id, e] of Object.entries(COMING_SOON)) {
    if (shippedBy(e.planned, next)) problems.push(`${id}: coming soon, planned for ${e.planned}, but npm next is ${next}: move it to with-filelayer.js with citations from filelayer-v${e.planned}, or drop it`);
  }
}

if (problems.length) {
  console.error(`check:with-filelayer-cites FAILED (${TAG}):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check:with-filelayer-cites ok: ${Object.keys(WITH_FILELAYER).length} entries and ${Object.keys(COMING_SOON).length} coming soon and ${Object.keys(WITH_MANAGED).length} Managed, ${cites} citations, all on their lines (${TAG}${Object.keys(COMING_SOON).length ? `; ROADMAP.md at ${ROADMAP_REF}` : ''})`);
if (next === null) { console.log('npm next: UNVERIFIED (registry not reached)'); process.exit(2); }
if (next !== tagVersion) { console.error(`npm next is ${next}, the citations are from ${tagVersion}: redo them against filelayer-v${next}`); process.exit(1); }
console.log(`npm next is ${next}, the same version`);
