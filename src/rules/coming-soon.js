// D195 (27 December 2026): for a rule on which Filelayer's published ROADMAP.md plans work in a
// named release, the report says so after the fix, as "coming soon", quoting the plan, until that
// release is on npm's next dist-tag. Then the rule moves from here to with-filelayer.js, in one
// commit, if the release does what the rule asks; the line says what the roadmap plans and never
// that the release solves the rule (FR-U04's plan checks the first bytes of PNG, JPEG, PDF and ZIP
// and nothing about HTML or SVG).
//
// A rule is here only when ROADMAP.md has an entry for it that plans a change in Filelayer. Each
// entry cites that entry: the anchor (its <a id> or heading), the line and the exact words, which
// must state the planned version. ROADMAP_REF is a release tag or a commit of main that holds the
// file, never a branch name, so the link shows the words that were checked.
//   - tools/check-coming-soon-roadmap.mjs (offline, a step of verify) checks each entry against the
//     copy of ROADMAP.md at ROADMAP_REF in tools/data/: the anchor, the words on the line, the line
//     inside its own entry, and the planned version equal to the entry's one version, as a whole
//     token (1.0.0-alpha.1 is not 1.0.0-alpha.10).
//   - tools/check-with-filelayer-cites.mjs (network, by hand) checks that the copy is byte for byte
//     ROADMAP.md at ROADMAP_REF, and runs the same comparison on the downloaded file.
//   - tools/check-neutral-fixes.mjs checks the shape and that no rule is here and in
//     with-filelayer.js at once.
//
// FR-A04, FR-A05 and FR-P04 never come here: what they need is in the app's own code. FR-L03,
// FR-U06, FR-C02 and FR-P06 left on 27 December 2026 (06, P3): their entries plan only
// documentation of what 1.0.0-alpha.5 already does (randomBytes(32), SigV4, no CORS headers), so
// no release is planned that changes anything for them.

// Shape of an entry:
//   'FR-B01': { text: 'what the entry says Filelayer will do', planned: '1.0.0-alpha.7',
//               anchor: 'heading-anchor', cite: { line: 44, quote: 'words with 1.0.0-alpha.7' } },
// From ROADMAP.md at ROADMAP_REF (02's mapping of entries to rules, from/done/2026-12-27T1930-02;
// FR-B04 goes with check-public-bucket, not check-listable-bucket: a bucket declared public is one
// anyone can read). The texts say what each entry says, in its words.
const ENTRIES = {
  'FR-B01': {
    text: 'filelayer check will warn about a bucket anyone can read, by reading a test object without credentials.',
    planned: '1.0.0-alpha.7', anchor: 'check-public-bucket', cite: { line: 44, quote: '1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-B04': {
    text: 'filelayer check will warn about a bucket anyone can read, by reading a test object without credentials.',
    planned: '1.0.0-alpha.7', anchor: 'check-public-bucket', cite: { line: 44, quote: '1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-B06': {
    text: 'filelayer check will warn about a bucket anyone can list, by listing it without credentials.',
    planned: '1.0.0-alpha.7', anchor: 'check-listable-bucket', cite: { line: 46, quote: 'by listing it without credentials. 1.0.0-alpha.7,' },
  },
  'FR-C01': {
    text: 'filelayer check will warn about bucket CORS open to any origin, unless the rule allows only PUT, with a closed list of headers, no credentials and no exposed header but ETag, which it will show as information.',
    planned: '1.0.0-alpha.7', anchor: 'check-bucket-cors-wildcard', cite: { line: 53, quote: '1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-B02': {
    text: 'filelayer check will read the bucket\'s public access block on AWS. If the app\'s key may not read it, the answer is "not verified", never a pass.',
    planned: '1.0.0-alpha.7', anchor: 'check-public-access-block', cite: { line: 56, quote: '"not verified", never a pass. 1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-B08': {
    text: 'filelayer check will warn about bucket versioning that keeps old versions forever. If the app\'s key may not read the bucket\'s versioning and lifecycle, the answer is "not verified", never a pass.',
    planned: '1.0.0-alpha.7', anchor: 'check-old-versions', cite: { line: 60, quote: 'pass. 1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-U04': {
    text: "Filelayer will check an upload's type against its first bytes: when an upload completes and its declared type is one Filelayer can recognise by its first bytes, such as PNG, JPEG, PDF or ZIP, a file whose first bytes show a different kind of file is refused, by default. Other declared types are not checked.",
    planned: '1.0.0-alpha.8', anchor: 'content-type-check', cite: { line: 65, quote: 'Other declared types are not checked. 1.0.0-alpha.8, 25 January 2027.' },
  },
};

export const ROADMAP_REF = 'ee062e34ce14439a337585b6e447f6c411850982'; // a tag (filelayer-v...) or a 40-character commit of main
const roadmapUrl = (anchor) => `https://github.com/filelayer/filelayer/blob/${ROADMAP_REF}/ROADMAP.md#${anchor}`;

/** What a finding or a rule carries about planned Filelayer support, or null. */
export function comingSoon(ruleId) {
  const e = ENTRIES[ruleId];
  if (!e) return null;
  return { text: `${e.text} Planned for ${e.planned}.`, planned: e.planned, roadmap: roadmapUrl(e.anchor) };
}

/** Every entry with its citation, for the checks. */
export const COMING_SOON = Object.fromEntries(Object.entries(ENTRIES).map(([id, e]) => [id, { ...e, roadmapUrl: roadmapUrl(e.anchor) }]));
