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
// app's job), FR-B08, FR-C01, FR-C02, FR-P06, FR-L03, FR-U04 (Filelayer also takes the declared
// type), FR-U05, FR-U06.

export const FILELAYER_INSTALL = 'npm install filelayer@next';
export const FILELAYER_DOCS_TAG = 'filelayer-v1.0.0-alpha.5';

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
    text: 'Filelayer checks every download against the user and workspace your resolveActor returns: a file of another workspace, or another member\'s private file, answers not found.',
    doc: [REF, 'who-is-asking'],
    cite: [
      { file: REF, line: 11, quote: 'Nobody sees a file of another workspace through the API' },
      { file: REF, line: 413, quote: '- Who: whoever may read the file' },
    ],
  },
  'FR-A02': {
    text: 'With Filelayer the server signs each upload itself, and only the uploader, or an admin or owner who can see the file, may trash it.',
    doc: [REF, 'filesdelete'],
    cite: [
      { file: REF, line: 78, quote: 'The answer carries what the browser sends straight to storage' },
      { file: REF, line: 477, quote: '- Who: the uploader; admins and owners for files they can see' },
    ],
  },
  'FR-A03': {
    text: 'Filelayer\'s mounted handler answers 401 to every file request when resolveActor finds no signed-in user.',
    doc: [REF, 'refusals'],
    cite: [{ file: REF, line: 30, quote: '401 unauthenticated when there is no valid API key (managed) or resolveActor returned nothing (mounted handler)' }],
  },
  'FR-B03': {
    text: 'Filelayer keeps new files private and makes a file public only when the project allows public files and someone asks for it, file by file; a public file is served by your app\'s handler or a signed redirect, so the bucket does not need public objects.',
    doc: [REF, 'publiccontent'],
    cite: [
      { file: REF, line: 1209, quote: 'Never public.' },
      { file: REF, line: 1210, quote: '| `allowPublic` | `false` |' },
      { file: REF, line: 600, quote: 'self-hosted, by the handler, or by a redirect to a signed URL when the storage signs' },
    ],
  },
  'FR-B05': {
    text: 'Filelayer checks every call against the workspace and role your resolveActor returns: a member sees their own files and the files shared with the workspace, and nobody sees another workspace\'s files.',
    doc: [REF, 'who-is-asking'],
    cite: [{ file: REF, line: 11, quote: 'A file is visible to its uploader, and to every member of its workspace when its access is "workspace" or "public".' }],
  },
  'FR-B07': {
    text: 'Filelayer removes expired and abandoned uploads when its cleanup job runs; on a server that is not always running, schedule the job.',
    doc: [README, 'your-database-and-your-bucket'],
    cite: [
      { file: README, line: 96, quote: 'expired or abandoned uploads removed, when `/api/cron/filelayer-jobs` runs' },
      { file: LIM, line: 63, quote: 'call `jobs.run` on a schedule' },
    ],
  },
  'FR-L01': {
    text: 'Every Filelayer share link expires: after 7 days by default and 30 days at most.',
    doc: [REF, 'settings'],
    cite: [
      { file: REF, line: 1216, quote: '| `linkLifetimeDefault` | `"7d"` |' },
      { file: REF, line: 1217, quote: 'A link never lives forever.' },
    ],
  },
  'FR-L02': {
    text: 'A revoked Filelayer link stops working on the next request; a download URL it handed out before keeps working for up to 60 seconds by default.',
    doc: [REF, 'sharesrevoke'],
    cite: [
      { file: REF, line: 713, quote: 'A link stops working on the very next request.' },
      { file: LIM, line: 46, quote: 'A signed download URL keeps working for `downloadUrlLifetime` (60 seconds by' },
    ],
  },
  'FR-P01': {
    text: 'Filelayer answers not found when a user asks for a file of another workspace, or for another member\'s private file.',
    doc: [REF, 'who-is-asking'],
    cite: [
      { file: REF, line: 11, quote: 'A file is visible to its uploader, and to every member of its workspace when its access is "workspace" or "public".' },
      { file: REF, line: 11, quote: 'Nobody sees a file of another workspace through the API' },
    ],
  },
  'FR-P02': {
    text: 'Filelayer lists only the files the user may read, with the permission check inside the query.',
    doc: [REF, 'fileslist'],
    cite: [{ file: REF, line: 309, quote: 'The permission filter is part of the query, never applied afterwards.' }],
  },
  'FR-P03': {
    text: 'Filelayer\'s mounted handler answers 401 to every file request when resolveActor finds no signed-in user.',
    doc: [REF, 'refusals'],
    cite: [{ file: REF, line: 30, quote: '401 unauthenticated when there is no valid API key (managed) or resolveActor returned nothing (mounted handler)' }],
  },
  'FR-P05': {
    text: 'A revoked or expired Filelayer link answers not found; a download URL it handed out before keeps working for up to 60 seconds by default.',
    doc: [REF, 'linkscontent'],
    cite: [
      { file: REF, line: 747, quote: 'An unknown, expired, revoked or used-up link, and a link whose file is in the trash, all answer 404 not_found' },
      { file: LIM, line: 46, quote: 'A signed download URL keeps working for `downloadUrlLifetime` (60 seconds by' },
    ],
  },
  'FR-P07': {
    text: 'With Filelayer only the uploader, or an admin or owner who can see the file, may trash it or change who can read it.',
    doc: [REF, 'filesdelete'],
    cite: [
      { file: REF, line: 477, quote: '- Who: the uploader; admins and owners for files they can see' },
      { file: REF, line: 555, quote: '- Who: the uploader; admins and owners for files they can see' },
    ],
  },
  'FR-T01': {
    text: 'Filelayer downloads redirect to a signed storage URL by default, not to your app\'s origin, and a public file is served inline only if it is an image, video, audio, PDF or plain text.',
    doc: [REF, 'publiccontent'],
    cite: [
      { file: REF, line: 1221, quote: '| `delivery` | `"redirect"` | Downloads redirect to a signed storage URL' },
      { file: REF, line: 602, quote: 'Inline only for PNG, JPEG, GIF, WebP and AVIF images, video, audio, PDF and UTF-8 plain text; every other type is served as attachment.' },
    ],
  },
  'FR-T02': {
    text: 'Filelayer sends downloads with X-Content-Type-Options: nosniff.',
    doc: [LIM, 'files'],
    cite: [{ file: LIM, line: 57, quote: '`X-Content-Type-Options: nosniff`.' }],
  },
  'FR-U01': {
    text: 'Filelayer\'s signed download URLs last 60 seconds by default.',
    doc: [REF, 'settings'],
    cite: [{ file: REF, line: 1218, quote: '| `downloadUrlLifetime` | `"60s"` |' }],
  },
  'FR-U02': {
    text: 'In Filelayer a new file is never public; a file becomes public only when the project allows public files and someone asks for it, file by file.',
    doc: [REF, 'who-is-asking'],
    cite: [
      { file: REF, line: 13, quote: '"public" is an explicit choice per file, allowed only when the project sets allowPublic to true' },
      { file: REF, line: 1209, quote: 'Never public.' },
    ],
  },
  'FR-U03': {
    text: 'Filelayer signs the declared size into every upload URL, so storage refuses a different size, and it refuses files over maxUploadBytes (5 GiB by default).',
    doc: [REF, 'uploadscreate'],
    cite: [
      { file: REF, line: 80, quote: 'The size and content type are signed into each request, so storage refuses anything else.' },
      { file: REF, line: 1213, quote: '| `maxUploadBytes` | `5368709120` | Largest file accepted. Default 5 GiB.' },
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
