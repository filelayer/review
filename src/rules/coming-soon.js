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
// From ROADMAP.md at ROADMAP_REF (02's mapping of entries to rules, from/done/2026-12-27T1930-02;
// FR-B04 goes with check-public-bucket, not check-listable-bucket: a bucket declared public is one
// anyone can read). The texts say what each entry says, in its words.
const ENTRIES = {
  'FR-L03': {
    text: "Filelayer's reference will say where a share link's secret comes from: 32 bytes from Node's cryptographic random generator, of which only a SHA-256 hash is stored.",
    planned: '1.0.0-alpha.7', anchor: 'doc-link-secret', cite: { line: 34, quote: 'By 1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-U06': {
    text: "Filelayer's reference will say how its s3() storage signs: every request and every presigned URL with AWS Signature Version 4, with no Signature Version 2 path.",
    planned: '1.0.0-alpha.7', anchor: 'doc-sigv4', cite: { line: 37, quote: 'By 1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-C02': {
    text: "Filelayer's reference will say what its mounted handler does with CORS: it sends no CORS headers, so a page on another origin cannot read what it answers, and it refuses changes from other origins.",
    planned: '1.0.0-alpha.7', anchor: 'doc-cors-reads', cite: { line: 41, quote: '1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-P06': {
    text: "Filelayer's reference will say what its mounted handler does with CORS: it sends no CORS headers, so a page on another origin cannot read what it answers, and it refuses changes from other origins.",
    planned: '1.0.0-alpha.7', anchor: 'doc-cors-reads', cite: { line: 41, quote: '1.0.0-alpha.7, 9 January 2027.' },
  },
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
    text: 'filelayer check will warn about bucket CORS that allows any origin.',
    planned: '1.0.0-alpha.7', anchor: 'check-bucket-cors-wildcard', cite: { line: 49, quote: 'CORS that allows any origin.** 1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-B02': {
    text: 'filelayer check will read the bucket\'s public access block on AWS. If the app\'s key may not read it, the answer is "not verified", never a pass.',
    planned: '1.0.0-alpha.7', anchor: 'check-public-access-block', cite: { line: 52, quote: '"not verified", never a pass. 1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-B08': {
    text: 'filelayer check will warn about bucket versioning that keeps old versions forever. If the app\'s key may not read the bucket\'s versioning and lifecycle, the answer is "not verified", never a pass.',
    planned: '1.0.0-alpha.7', anchor: 'check-old-versions', cite: { line: 56, quote: 'pass. 1.0.0-alpha.7, 9 January 2027.' },
  },
  'FR-U04': {
    text: "Filelayer will check an upload's type against its first bytes: when an upload completes and its declared type is one Filelayer can recognise by its first bytes, such as PNG, JPEG, PDF or ZIP, a file whose first bytes show a different kind of file is refused, by default. Other declared types are not checked.",
    planned: '1.0.0-alpha.8', anchor: 'content-type-check', cite: { line: 61, quote: 'Other declared types are not checked. 1.0.0-alpha.8, 25 January 2027.' },
  },
};

export const ROADMAP_REF = '622f217c0e22599ee524296505f62bc5dbccae54'; // a tag (filelayer-v...) or a 40-character commit of main
const roadmapUrl = (anchor) => `https://github.com/filelayer/filelayer/blob/${ROADMAP_REF}/ROADMAP.md#${anchor}`;

/** What a finding or a rule carries about planned Filelayer support, or null. */
export function comingSoon(ruleId) {
  const e = ENTRIES[ruleId];
  if (!e) return null;
  return { text: `${e.text} Planned for ${e.planned}.`, planned: e.planned, roadmap: roadmapUrl(e.anchor) };
}

/** Every entry with its citation, for the checks. */
export const COMING_SOON = Object.fromEntries(Object.entries(ENTRIES).map(([id, e]) => [id, { ...e, roadmapUrl: roadmapUrl(e.anchor) }]));
