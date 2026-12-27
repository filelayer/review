// D195 (27 December 2026): for a rule that Filelayer is going to solve and does not solve yet,
// the report says so after the fix, as "coming soon", until the release that solves it is on npm's
// next dist-tag. Then the rule moves from here to with-filelayer.js, in one commit.
//
// A rule is here only when Filelayer's published ROADMAP.md has an entry for it. Each entry cites
// that entry: the anchor of its heading, the line and the exact words, which must contain the
// planned version. ROADMAP_REF is a release tag or a commit of main that holds the file, never a
// branch name, so the link shows the words that were checked. tools/check-with-filelayer-cites.mjs
// downloads the file at ROADMAP_REF and checks the anchor, the line and the version;
// tools/check-neutral-fixes.mjs checks the shape and that no rule is here and in
// with-filelayer.js at once. The text says "planned for <version>" and promises nothing the
// entry does not say.
//
// FR-A04, FR-A05 and FR-P04 never come here: what they need is in the app's own code.

// Empty until ROADMAP.md has the entries (02 adds them). Shape of an entry:
//   'FR-L03': { text: 'what the entry says Filelayer will do', planned: '1.0.0-alpha.7',
//               anchor: 'heading-anchor', cite: { line: 12, quote: 'words with 1.0.0-alpha.7' } },
const ENTRIES = {};

export const ROADMAP_REF = null; // a tag (filelayer-v...) or a 40-character commit of main
const roadmapUrl = (anchor) => `https://github.com/filelayer/filelayer/blob/${ROADMAP_REF}/ROADMAP.md#${anchor}`;

/** What a finding or a rule carries about planned Filelayer support, or null. */
export function comingSoon(ruleId) {
  const e = ENTRIES[ruleId];
  if (!e) return null;
  return { text: `${e.text} Planned for ${e.planned}.`, planned: e.planned, roadmap: roadmapUrl(e.anchor) };
}

/** Every entry with its citation, for the checks. */
export const COMING_SOON = Object.fromEntries(Object.entries(ENTRIES).map(([id, e]) => [id, { ...e, roadmapUrl: roadmapUrl(e.anchor) }]));
