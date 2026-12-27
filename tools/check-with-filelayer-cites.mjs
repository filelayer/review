// Check (by hand, needs the network): every withFilelayer sentence rests on a line of Filelayer's
// published documentation (D194). For each entry in src/rules/with-filelayer.js it downloads the
// cited files from the tag FILELAYER_DOCS_TAG and fails if the quoted words are not on the line
// given, or if the docs link's anchor is not a heading of that file. It also says whether that tag
// is still the version on npm's next dist-tag; when it is not, the citations must be redone.
//
// Not part of npm run verify on purpose: its answer changes when someone else publishes an alpha,
// and verify must not turn red on a publish this repository did not make. Run it before every
// bundle and before every release; the reviewer of the sentences runs it too.
//
//   node tools/check-with-filelayer-cites.mjs            # check
//   node tools/check-with-filelayer-cites.mjs --print    # also print each sentence with its lines
import { WITH_FILELAYER, FILELAYER_DOCS_TAG } from '../src/rules/with-filelayer.js';
import { COMING_SOON, ROADMAP_REF } from '../src/rules/coming-soon.js';

const raw = (file) => `https://raw.githubusercontent.com/filelayer/filelayer/${FILELAYER_DOCS_TAG}/packages/a1/${file}`;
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
  for (const [id, e] of Object.entries(WITH_FILELAYER)) {
    if (!e.cite.length) problems.push(`${id}: no citation`);
    if (print) console.log(`\n${id}: ${e.text}\n  docs: ${e.docsUrl}`);
    for (const c of e.cite) {
      cites++;
      const l = (await lines(c.file))[c.line - 1] ?? '';
      if (!l.includes(c.quote)) problems.push(`${id}: ${c.file}:${c.line} does not contain "${c.quote}"\n    the line is: ${l}`);
      if (print) console.log(`  ${c.file}:${c.line}  ${l.trim()}`);
    }
    const anchors = (await lines(e.doc[0])).filter((l) => /^#{1,6} /.test(l)).map(slug);
    if (!anchors.includes(e.doc[1])) problems.push(`${id}: #${e.doc[1]} is not a heading of ${e.doc[0]}`);
  }
  // D195: each coming-soon entry against ROADMAP.md at ROADMAP_REF.
  if (Object.keys(COMING_SOON).length) {
    const res = await fetch(`https://raw.githubusercontent.com/filelayer/filelayer/${ROADMAP_REF}/ROADMAP.md`);
    if (!res.ok) throw new Error(`ROADMAP.md at ${ROADMAP_REF}: HTTP ${res.status}`);
    const rm = (await res.text()).split('\n');
    const anchors = rm.filter((l) => /^#{1,6} /.test(l)).map(slug);
    for (const [id, e] of Object.entries(COMING_SOON)) {
      cites++;
      const l = rm[e.cite.line - 1] ?? '';
      if (!l.includes(e.cite.quote)) problems.push(`${id}: ROADMAP.md:${e.cite.line} does not contain "${e.cite.quote}"\n    the line is: ${l}`);
      if (!l.includes(e.planned)) problems.push(`${id}: ROADMAP.md:${e.cite.line} does not say ${e.planned}`);
      if (!anchors.includes(e.anchor)) problems.push(`${id}: #${e.anchor} is not a heading of ROADMAP.md at ${ROADMAP_REF}`);
      if (print) console.log(`\n${id} (coming soon): ${e.text} Planned for ${e.planned}.\n  ROADMAP.md:${e.cite.line}  ${l.trim()}`);
    }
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
const tagVersion = FILELAYER_DOCS_TAG.replace(/^filelayer-v/, '');

if (problems.length) {
  console.error(`check:with-filelayer-cites FAILED (${FILELAYER_DOCS_TAG}):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check:with-filelayer-cites ok: ${Object.keys(WITH_FILELAYER).length} entries and ${Object.keys(COMING_SOON).length} coming soon, ${cites} citations, all on their lines (${FILELAYER_DOCS_TAG}${Object.keys(COMING_SOON).length ? `; ROADMAP.md at ${ROADMAP_REF}` : ''})`);
if (next === null) { console.log('npm next: UNVERIFIED (registry not reached)'); process.exit(2); }
if (next !== tagVersion) { console.error(`npm next is ${next}, the citations are from ${tagVersion}: redo them against filelayer-v${next}`); process.exit(1); }
console.log(`npm next is ${next}, the same version`);
