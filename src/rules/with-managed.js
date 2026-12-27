// Filelayer Managed (27 December 2026, for 00): some bucket rules are about keeping a bucket
// private, its CORS and its copies, which the app's own library cannot do and Filelayer's hosted
// service does for its own buckets. For those rules, once filelayer.dev publishes the sentence that
// says so, a finding carries an optional line after the fix: what Managed does, and the page that
// says it. Never together with the Filelayer line (with-filelayer.js). Beside coming soon
// (coming-soon.js) when both are true: 00 chose to show both (27 December 2026).
//
// Each entry cites the published page: its URL on https://filelayer.dev and the exact words on it.
// tools/check-with-filelayer-cites.mjs downloads the page and checks that the words are there;
// tools/check-neutral-fixes.mjs checks the shape, the origin, that the rule is not in the other two
// lists, and that the text claims nothing the bucket sentence may not (no rotation, no encryption,
// no certification). The text says only what the quoted words say.
//
// Candidates, each only when the page has its sentence (00, 27 December 2026): FR-B01, FR-B04,
// FR-B06 (no r2.dev, no custom domain, no listing without credentials), FR-B08 (the "no copy"
// sentence, not the 35 days), FR-U05. FR-C01 waits while the bucket CORS rule may change; FR-B02
// only if the sentence supports it. FR-A04, FR-A05 and FR-P04 never come here.

// Empty until /trust (or /managed) publishes the sentence. Shape of an entry:
//   'FR-B06': { text: 'what the page says Managed does', page: 'https://filelayer.dev/trust#buckets',
//               quote: 'the exact words on that page' },
const ENTRIES = {};

export const MANAGED_ORIGIN = 'https://filelayer.dev';

/** What a finding or a rule carries about Filelayer Managed, or null. */
export function withManaged(ruleId) {
  const e = ENTRIES[ruleId];
  return e ? { text: e.text, page: e.page } : null;
}

/** Every entry with its citation, for the checks. */
export const WITH_MANAGED = Object.fromEntries(Object.entries(ENTRIES).map(([id, e]) => [id, { ...e }]));
