// D195: a coming-soon line's planned version is exactly the version of its ROADMAP.md entry. These
// helpers are shared by the offline gate (tools/check-coming-soon-roadmap.mjs, a step of verify),
// the network tool (tools/check-with-filelayer-cites.mjs) and check-neutral-fixes.mjs, so all
// three compare the same way.
//
// Versions are compared as whole tokens, never as substrings: until 27 December 2026 the checks
// used includes(), so planned 1.0.0-alpha.1 passed against a line that says 1.0.0-alpha.10.
//
// An entry of ROADMAP.md runs from the line with its <a id="..."> (or its heading) to the line
// before the next <a id> or heading. A citation must fall inside its own entry: until 27 December
// 2026 FR-U04 could cite line 34, the line of another entry with another version, and pass.

/** The pinned copy of ROADMAP.md for a ROADMAP_REF, relative to the repository root. */
export const vendoredPath = (ref) => `tools/data/ROADMAP-${ref.slice(0, 7)}.md`;

const VERSION = /(?<![0-9A-Za-z.-])\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?![0-9A-Za-z-]|\.[0-9A-Za-z])/g;

/** Every semver-shaped token in a text, whole: "1.0.0-alpha.10" is one token, never "1.0.0-alpha.1". */
export const versionTokens = (text) => [...String(text).matchAll(VERSION)].map((m) => m[0]);

/** True when the text states that exact version as a whole token. */
export const hasVersion = (text, v) => versionTokens(text).includes(v);

const slug = (h) => h.replace(/^#+\s*/, '').trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');

/** The anchors of ROADMAP.md, each with the 1-based line it starts on. */
export function anchorsOf(lines) {
  const out = [];
  lines.forEach((l, i) => {
    if (/^#{1,6} /.test(l)) out.push({ id: slug(l), line: i + 1 });
    for (const m of l.matchAll(/<a id="([^"]+)"><\/a>/g)) out.push({ id: m[1], line: i + 1 });
  });
  return out;
}

/** The entry an anchor opens: its first and last line (1-based) and its text. */
export function entryOf(lines, anchor) {
  const all = anchorsOf(lines);
  const at = all.findIndex((a) => a.id === anchor);
  if (at < 0) return null;
  const start = all[at].line;
  const next = all.slice(at + 1).find((a) => a.line > start);
  const end = next ? next.line - 1 : lines.length;
  return { start, end, text: lines.slice(start - 1, end).join('\n') };
}

/** The problems of the coming-soon entries against ROADMAP.md's lines; empty when all hold. */
export function roadmapProblems(lines, entries) {
  const problems = [];
  for (const [id, e] of Object.entries(entries)) {
    const entry = entryOf(lines, e.anchor);
    if (!entry) { problems.push(`${id}: #${e.anchor} is not a heading or an <a id> of ROADMAP.md`); continue; }
    const l = lines[e.cite.line - 1] ?? '';
    if (!l.includes(e.cite.quote)) problems.push(`${id}: ROADMAP.md:${e.cite.line} does not contain "${e.cite.quote}"\n    the line is: ${l}`);
    if (e.cite.line < entry.start || e.cite.line > entry.end) problems.push(`${id}: ROADMAP.md:${e.cite.line} is outside its entry #${e.anchor} (lines ${entry.start}-${entry.end})`);
    if (!hasVersion(e.cite.quote, e.planned)) problems.push(`${id}: the cited words do not state ${e.planned} as a whole version`);
    const stated = [...new Set(versionTokens(entry.text))];
    if (stated.length !== 1) problems.push(`${id}: entry #${e.anchor} states ${stated.length ? stated.join(', ') : 'no version'}, not exactly one`);
    else if (stated[0] !== e.planned) problems.push(`${id}: planned for ${e.planned}, but entry #${e.anchor} says ${stated[0]}`);
  }
  return problems;
}

/**
 * True when `planned` is already out at `published` (the version on npm's next tag): the same or
 * an earlier version. A coming-soon line then says "Planned for" something a reader can install,
 * so the network tool fails until the entry moves to with-filelayer.js or goes. Semver order:
 * numbers first, then a release beats any of its pre-releases, then pre-release fields one by one,
 * numeric fields by value (alpha.10 after alpha.9), others as text. Null when either is no version.
 */
export function shippedBy(planned, published) {
  const parse = (v) => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v ?? ''));
    return m ? { core: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null;
  };
  const a = parse(planned), b = parse(published);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i];
  if (!a.pre.length || !b.pre.length) return a.pre.length >= b.pre.length;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i];
    if (x === undefined) return true;
    if (y === undefined) return false;
    if (x === y) continue;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) return +x < +y;
    if (nx !== ny) return nx;
    return x < y;
  }
  return true;
}
