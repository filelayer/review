// D194 (27 December 2026): after a finding that Filelayer solves, the report also says how
// Filelayer solves it. This file is the one place that says so; the rule texts in registry.js stay
// neutral (tools/check-neutral-fixes.mjs), and the generic fix is always shown first.
//
// A rule is here only when a line of Filelayer's published documentation says Filelayer does it
// today. Each entry cites that line: `cite` gives the file inside the published package, the line
// number and the exact words, all from the tag named in FILELAYER_DOCS_TAG, which is the version
// on the npm dist-tag next. tools/check-with-filelayer-cites.mjs downloads that tag's files and
// fails if any quoted words are not on the line given. When a new alpha is published, the tag, the
// lines and the words are redone together, in one commit.
//
// Rules Filelayer does not solve have no entry, on purpose: FR-A04, FR-A05 and FR-P04 (the app's
// resolveActor still decides), FR-B01, FR-B02, FR-B04, FR-B06 (keeping the bucket private is the
// app's job), FR-B08, FR-C01, FR-C02, FR-C03, FR-P06, FR-L03, FR-U04 (Filelayer also takes the declared
// type), FR-U05, FR-U06, FR-O01, FR-O02 and FR-O03 (no sentence of the published docs checked for
// them yet, D196 item 7), and FR-T02: with the default delivery the download is served by storage,
// and nothing in the published package makes it carry nosniff (02, 27 December 2026).

export const FILELAYER_INSTALL = 'npm install filelayer@next';
export const FILELAYER_DOCS_TAG = 'filelayer-v1.0.0-alpha.6';

const BASE = `https://github.com/filelayer/filelayer/blob/${FILELAYER_DOCS_TAG}/packages/a1`;
const FILES = {
  'docs/REFERENCE.md': `${BASE}/docs/REFERENCE.md`,
  'LIMITATIONS.md': `${BASE}/LIMITATIONS.md`,
  'README.md': `${BASE}/README.md`,
};
// Where the same text sits after `npm install filelayer@next`, for a reader with no browser.
const local = (file) => `node_modules/filelayer/${file}`;

const REF = 'docs/REFERENCE.md';
const LIM = 'LIMITATIONS.md';
const README = 'README.md';

/** @typedef {{file:string,line:number,quote:string}} Cite */
/** @type {Record<string,{text:string,doc:[string,string],cite:Cite[]}>} */
const ENTRIES = {
  'FR-A01': {
    text: 'Through Filelayer\'s API a user reads only the files they may see, and nobody sees a file of another workspace; a file they may not see answers 404 not_found, the same as one that does not exist. A public file, and a file behind a share link, are served to anyone with the URL.',
    doc: [REF, 'who-is-asking'],
    cite: [
      { file: REF, line: 11, quote: 'Nobody sees a file of another workspace through the API' },
      { file: REF, line: 416, quote: '- Who: whoever may read the file' },
      { file: REF, line: 28, quote: '404 not_found when the file, upload or share does not exist or is not visible to the actor. The two cases answer the same.' },
      { file: REF, line: 11, quote: 'A public file\'s bytes are served to anyone at its publicUrl' },
      { file: REF, line: 755, quote: '- Who: anyone holding the link' },
    ],
  },
  'FR-A02': {
    text: 'With Filelayer an upload is started by uploads.create, whose answer carries what the browser sends: requests signed to the bucket with s3() or Filelayer Managed, or requests to your mounted handler with a store that does not sign (the r2() binding, disk(), memory()). Only the uploader, or an admin or owner who can see the file, may trash it.',
    doc: [REF, 'filesdelete'],
    cite: [
      { file: REF, line: 81, quote: 'Start an upload. The answer carries what the browser sends' },
      { file: REF, line: 81, quote: 'With a store that signs URLs (s3(), and Filelayer Managed) they are signed requests to the bucket' },
      { file: REF, line: 81, quote: 'with one that does not (the r2() binding, disk(), memory()) they go to the app\'s mounted handler' },
      { file: REF, line: 480, quote: '- Who: the uploader; admins and owners for files they can see' },
    ],
  },
  'FR-A03': {
    text: 'Filelayer\'s mounted handler answers 401 when resolveActor returns no one, except for public files and share links, which are served to anyone with the URL.',
    doc: [REF, 'refusals'],
    cite: [
      { file: REF, line: 30, quote: '401 unauthenticated when there is no valid API key (managed) or resolveActor returned nothing (mounted handler)' },
      { file: REF, line: 609, quote: '- Who: anyone, while the file is public' },
      { file: REF, line: 755, quote: '- Who: anyone holding the link' },
    ],
  },
  'FR-B03': {
    text: 'In Filelayer a file is private by default; it can be public only when the project sets allowPublic to true and someone asks for it, file by file, and the uploader, admins and owners can take it back. Self-hosted, a public file is served by your app\'s handler, or by a redirect to a signed URL when the storage signs.',
    doc: [REF, 'publiccontent'],
    cite: [
      { file: REF, line: 1248, quote: '| `defaultAccess` | `"private"` | Access of a new file when the upload does not say. Never public.' },
      { file: REF, line: 13, quote: '"public" is an explicit choice per file, allowed only when the project sets allowPublic to true' },
      { file: REF, line: 13, quote: 'The uploader, admins and owners may make a file public or take it back.' },
      { file: REF, line: 604, quote: 'self-hosted, by the handler, or by a redirect to a signed URL when the storage signs' },
    ],
  },
  'FR-B05': {
    text: 'Through Filelayer\'s API, a file is visible to its uploader and, when its access is workspace or public, to the members of its workspace, and nobody sees a file of another workspace. Public files and share links are served to anyone with the URL.',
    doc: [REF, 'who-is-asking'],
    cite: [
      { file: REF, line: 11, quote: 'A file is visible to its uploader, and to every member of its workspace when its access is "workspace" or "public".' },
      { file: REF, line: 11, quote: 'Nobody sees a file of another workspace through the API' },
      { file: REF, line: 11, quote: 'A public file\'s bytes are served to anyone at its publicUrl' },
      { file: REF, line: 609, quote: '- Who: anyone, while the file is public' },
      { file: REF, line: 755, quote: '- Who: anyone holding the link' },
    ],
  },
  'FR-B07': {
    text: 'Self-hosted, Filelayer removes expired and abandoned uploads only when jobs.run runs: by itself after requests at most every ten minutes, or, with migrations set to \'deploy\', only when you call it. A short-lived process may never run it: call jobs.run on a schedule.',
    doc: [LIM, 'files'],
    cite: [
      { file: README, line: 98, quote: 'expired or abandoned uploads removed, when `/api/cron/filelayer-jobs` runs' },
      { file: LIM, line: 121, quote: 'Self-hosted, purges, expiries and orphan cleanup happen only when `jobs.run`' },
      { file: LIM, line: 122, quote: 'runs: by itself after requests at most every ten minutes, or, with' },
      { file: LIM, line: 123, quote: '`migrations: \'deploy\'`, when you call it. A short-lived process, such as a' },
      { file: LIM, line: 124, quote: 'may never run them: call `jobs.run` on a schedule' },
    ],
  },
  'FR-L01': {
    text: 'Every Filelayer share link expires: a link never lives forever. By default a link lasts 7 days and may ask for at most 30; both are settings (linkLifetimeDefault, linkLifetimeMax).',
    doc: [REF, 'settings'],
    cite: [
      { file: REF, line: 1255, quote: '| `linkLifetimeDefault` | `"7d"` | Lifetime of a link when the call does not say.' },
      { file: REF, line: 1256, quote: '| `linkLifetimeMax` | `"30d"` | Longest lifetime a link may ask for. A link never lives forever.' },
    ],
  },
  'FR-L02': {
    text: 'A revoked Filelayer link stops working on the next request; a download URL it handed out before keeps working for up to 60 seconds by default. Self-hosted with delivery set to proxy, a link is streamed by the handler and checked on every request, so a revoked link stops on the next one, a Range included.',
    doc: [REF, 'sharesrevoke'],
    cite: [
      { file: REF, line: 717, quote: 'A link stops working on the very next request.' },
      { file: LIM, line: 46, quote: 'A signed download URL keeps working for `downloadUrlLifetime` (60 seconds by' },
      { file: LIM, line: 48, quote: 'Self-hosted with `delivery: "proxy"`, links,' },
      { file: LIM, line: 49, quote: 'are streamed by the handler and checked on' },
      { file: LIM, line: 50, quote: 'every request, so a revoked link stops on the next one, a Range included.' },
    ],
  },
  'FR-P01': {
    text: 'Through Filelayer\'s API nobody sees a file of another workspace, and a file the user may not see answers 404 not_found; admins and owners do not see other members\' private files unless the project sets adminPrivateAccess to "read". A public file, and a file behind a share link, are served to anyone with the URL.',
    doc: [REF, 'who-is-asking'],
    cite: [
      { file: REF, line: 11, quote: 'Nobody sees a file of another workspace through the API' },
      { file: REF, line: 28, quote: '404 not_found when the file, upload or share does not exist or is not visible to the actor.' },
      { file: REF, line: 11, quote: 'Admins and owners do not see other people\'s private files unless the project sets adminPrivateAccess to "read".' },
      { file: REF, line: 11, quote: 'A public file\'s bytes are served to anyone at its publicUrl' },
      { file: REF, line: 755, quote: '- Who: anyone holding the link' },
    ],
  },
  'FR-P02': {
    text: 'Filelayer lists only the files the user may read, with the permission check inside the query.',
    doc: [REF, 'fileslist'],
    cite: [{ file: REF, line: 312, quote: 'Filelayer\'s permission filter is part of the query, never applied afterwards.' }],
  },
  'FR-P03': {
    text: 'Filelayer\'s mounted handler answers 401 when resolveActor returns no one, except for public files and share links, which are served to anyone with the URL.',
    doc: [REF, 'refusals'],
    cite: [
      { file: REF, line: 30, quote: '401 unauthenticated when there is no valid API key (managed) or resolveActor returned nothing (mounted handler)' },
      { file: REF, line: 609, quote: '- Who: anyone, while the file is public' },
      { file: REF, line: 755, quote: '- Who: anyone holding the link' },
    ],
  },
  'FR-P05': {
    text: 'A revoked or expired Filelayer link answers not found; a download URL it handed out before keeps working for up to 60 seconds by default. Self-hosted with delivery set to proxy, a link is streamed by the handler and checked on every request, so a revoked link stops on the next one, a Range included.',
    doc: [REF, 'linkscontent'],
    cite: [
      { file: REF, line: 751, quote: 'An unknown, expired, revoked or used-up link, and a link whose file is in the trash, all answer 404 not_found' },
      { file: LIM, line: 46, quote: 'A signed download URL keeps working for `downloadUrlLifetime` (60 seconds by' },
      { file: LIM, line: 48, quote: 'Self-hosted with `delivery: "proxy"`, links,' },
      { file: LIM, line: 49, quote: 'are streamed by the handler and checked on' },
      { file: LIM, line: 50, quote: 'every request, so a revoked link stops on the next one, a Range included.' },
    ],
  },
  'FR-P07': {
    text: 'With Filelayer only the uploader, or an admin or owner who can see the file, may trash it or change its access. A share link also lets people read it: by default only those same people may create one, and with linkSharing set to members, any member who is not a viewer may create a link to a workspace file.',
    doc: [REF, 'filesdelete'],
    cite: [
      { file: REF, line: 480, quote: '- Who: the uploader; admins and owners for files they can see' },
      { file: REF, line: 558, quote: '- Who: the uploader; admins and owners for files they can see' },
      { file: REF, line: 638, quote: '- Who: the uploader; admins and owners for files they can see; any member who is not a viewer when linkSharing is members and the file\'s access is workspace' },
      { file: REF, line: 1251, quote: '| `linkSharing` | `"owner"` |' },
    ],
  },
  'FR-T01': {
    text: 'Self-hosted, Filelayer downloads redirect to a signed storage URL by default, not to your app\'s origin; with delivery set to proxy, and always with a store that cannot sign, they stream through the handler. Filelayer Managed serves downloads from its own content domain. A public file is served inline only if it is a PNG, JPEG, GIF, WebP or AVIF image, video, audio, PDF or UTF-8 plain text; every other type is served as an attachment.',
    doc: [REF, 'publiccontent'],
    cite: [
      { file: REF, line: 1260, quote: '| `delivery` | `"redirect"` | Self-hosted downloads redirect to a signed storage URL, or stream through the handler' },
      { file: REF, line: 1260, quote: '(stores that cannot sign always proxy). Managed serves downloads from its content domain whatever this says.' },
      { file: REF, line: 606, quote: 'Inline only for PNG, JPEG, GIF, WebP and AVIF images, video, audio, PDF and UTF-8 plain text; every other type is served as attachment.' },
    ],
  },
  'FR-U01': {
    text: 'Filelayer\'s signed download URLs last 60 seconds by default.',
    doc: [REF, 'settings'],
    cite: [{ file: REF, line: 1257, quote: '| `downloadUrlLifetime` | `"60s"` |' }],
  },
  'FR-U02': {
    text: 'In Filelayer a file is never public by default: it is public only when the project sets allowPublic to true, which is off by default, and someone asks for it, file by file.',
    doc: [REF, 'who-is-asking'],
    cite: [
      { file: REF, line: 13, quote: '"public" is an explicit choice per file, allowed only when the project sets allowPublic to true' },
      { file: REF, line: 13, quote: 'Never a default: defaultAccess cannot be public.' },
      { file: REF, line: 1249, quote: '| `allowPublic` | `false` |' },
    ],
  },
  'FR-U03': {
    text: 'Filelayer signs the declared size into every upload URL, so storage refuses a different size, and it refuses files over maxUploadBytes (5 GiB by default).',
    doc: [REF, 'uploadscreate'],
    cite: [
      { file: REF, line: 83, quote: 'The size and content type are signed into each request, so storage refuses anything else.' },
      { file: REF, line: 1252, quote: '| `maxUploadBytes` | `5368709120` | Largest file accepted. Default 5 GiB.' },
    ],
  },
};

/** What a finding or a rule carries about Filelayer, or null when Filelayer does not solve it. */
export function withFilelayer(ruleId) {
  const e = ENTRIES[ruleId];
  if (!e) return null;
  const [file, anchor] = e.doc;
  return { text: e.text, install: FILELAYER_INSTALL, docs: `${FILES[file]}#${anchor}`, local: local(file) };
}

/** Every entry with its citations, for the checks. */
export const WITH_FILELAYER = Object.fromEntries(Object.entries(ENTRIES).map(([id, e]) => [id, { ...e, docsUrl: `${FILES[e.doc[0]]}#${e.doc[1]}` }]));
export const FILELAYER_DOC_FILES = FILES;

// What Filelayer is and what it needs, for the neutral user-files skill (D196 item 4): the skill
// may mention Filelayer once, as an option, only for an app that fits this. Every clause is a line
// of the README at FILELAYER_DOCS_TAG; the citation tool checks them with the entries above.
export const FILELAYER_ABOUT = {
  text: 'The file layer for SaaS applications: private user files per workspace, with direct uploads, listing, downloads, share links, public assets and trash, and the access check and the audit record built in. It runs in your app, on your Postgres and an S3-compatible bucket (tested on Cloudflare R2). Its `init` command detects Next.js or Express. It is a pre-release of 1.0, and until 1.0.0 any alpha may change the API, the schema or a format.',
  doc: ['README.md', 'filelayer'],
  cite: [
    { file: 'README.md', line: 3, quote: 'The file layer for SaaS applications. Private user files per workspace:' },
    { file: 'README.md', line: 4, quote: 'direct uploads, listing, downloads, share links, public assets and trash, with' },
    { file: 'README.md', line: 5, quote: 'the access check and the audit record built in. It runs in your app, on your' },
    { file: 'README.md', line: 6, quote: 'Postgres and an S3-compatible bucket (tested on Cloudflare R2).' },
    { file: 'README.md', line: 8, quote: 'This is a pre-release of 1.0, published under the `next` dist-tag.' },
    { file: 'README.md', line: 20, quote: 'Until 1.0.0, any alpha may change the API, the schema or a format.' },
    { file: 'README.md', line: 32, quote: '`init` detects your framework (Next.js or Express)' },
  ],
};
FILELAYER_ABOUT.docsUrl = `${FILES[FILELAYER_ABOUT.doc[0]]}#${FILELAYER_ABOUT.doc[1]}`;
