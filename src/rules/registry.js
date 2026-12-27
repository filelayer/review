// The one source for every rule. The CLI, the Agent Skill, the MCP server, the rule pages in
// rules/ and the README table are all generated from this list or read it at run time, so a rule
// cannot say one thing in one form and another thing in another.
//
// Fields:
//   id         stable, never reused (FR-<category letter><two digits>)
//   category   access | ownership | bucket | url | link | cors | type | proof
//   title      one line, what is wrong
//   severity   high | medium | low
//   detector   which form can raise it: static (the CLI reading files), skill (a coding agent
//              following the skill), prove (two real sessions against the running app),
//              url (a signed URL the user pastes; read offline, signature removed first),
//              storage (the user's own bucket, read with credentials they give, GET/HEAD/OPTIONS only)
//   claims     confirmed: raised only on a literal setting or an observed answer from the app
//              suspected: inferred from code; the finding says what it depends on
//   why, falsePositives, fix: plain text. A fix is always something the project can do with
//              what it already has. tools/check-neutral-fixes.mjs fails the build if any rule
//              text names a product of ours.

/** @typedef {{id:string,category:string,title:string,severity:'high'|'medium'|'low',detector:string[],claims:'confirmed'|'suspected',why:string,falsePositives:string,fix:string}} Rule */

/** @type {Rule[]} */
export const RULES = [
  // Access in code: who can read or write whose files.
  {
    id: 'FR-A01', category: 'access', severity: 'high', detector: ['skill'], claims: 'suspected',
    title: 'A file is read, streamed or signed for download without checking it belongs to the caller',
    why: 'Any signed-in user, or anyone, who learns or guesses another file id can read that file.',
    falsePositives: 'The ownership check lives in middleware, a wrapper, a helper or the query where clause; the files are public by design; the id needed first is a secret only the owner sees and nothing else exposes the object.',
    fix: 'Load the file record with the caller in the query (owner or workspace condition), return not found when it does not match, and only then read or sign the object.',
  },
  {
    id: 'FR-A02', category: 'access', severity: 'high', detector: ['skill'], claims: 'suspected',
    title: 'A file is written, replaced or deleted at a key or record chosen by the request',
    why: 'A caller can overwrite or delete another user\'s file by naming its key or id.',
    falsePositives: 'The key is built on the server under a prefix tied to the caller, or gets an unguessable server-generated part; a unique constraint makes the collision impossible; the route can only add new objects.',
    fix: 'Build object keys on the server from the caller\'s user or workspace id plus a random part, and check ownership of the record before any replace or delete.',
  },
  {
    id: 'FR-A03', category: 'access', severity: 'high', detector: ['skill'], claims: 'suspected',
    title: 'A route that serves, signs, lists, replaces or deletes private files has no authentication',
    why: 'Anyone on the internet can reach existing private files through it.',
    falsePositives: 'The route is a declared public surface (a share page limited to shared files); middleware covers it (check its matcher); the route can only add new objects.',
    fix: 'Require a session in the handler itself or in middleware whose matcher covers the route, and return 401 before touching storage.',
  },
  {
    id: 'FR-A04', category: 'access', severity: 'high', detector: ['static', 'skill'], claims: 'suspected',
    title: 'The workspace, organization or tenant is taken from what the browser sends',
    why: 'A user of one workspace can name another workspace in a header, the query or the body and act on its files.',
    falsePositives: 'The value from the request is then checked against the caller\'s memberships before use.',
    fix: 'Take the workspace from the session, or check the requested workspace against the caller\'s memberships and refuse when it is not one of them.',
  },
  {
    id: 'FR-A05', category: 'access', severity: 'high', detector: ['static', 'skill'], claims: 'suspected',
    title: 'A role or permission is granted by default when the membership lookup finds nothing',
    why: 'Someone your records do not place in the workspace still gets a role, and with it access to the workspace\'s files.',
    falsePositives: 'Every branch of the expression comes from a membership you already checked.',
    fix: 'Return no role (and refuse) when the user is not a member; never fall back to a fixed role.',
  },

  // Buckets and storage configuration.
  {
    id: 'FR-B01', category: 'bucket', severity: 'high', detector: ['static', 'storage'], claims: 'confirmed',
    title: 'A bucket policy lets anyone read objects',
    why: 'Every object in the bucket, or under the prefix the policy names, is readable by anyone who knows or guesses its key.',
    falsePositives: 'The bucket holds only files that are public by design (marketing assets, public avatars) and no user files.',
    fix: 'Remove the public statement; serve private files through short-lived signed URLs or through your app after an access check. Keep public assets in a separate bucket.',
  },
  {
    id: 'FR-B02', category: 'bucket', severity: 'medium', detector: ['static', 'storage'], claims: 'confirmed',
    title: 'Public access blocking is turned off for a bucket',
    why: 'One later policy or ACL change is enough to make user files public, with nothing to stop it.',
    falsePositives: 'The bucket is meant to be public and holds no user files.',
    fix: 'Turn on all four public access block settings for buckets that hold user files.',
  },
  {
    id: 'FR-B03', category: 'bucket', severity: 'medium', detector: ['static'], claims: 'confirmed',
    title: 'Objects are written with a public-read ACL',
    why: 'Each object written this way can be read by anyone with its URL, whatever the app checks.',
    falsePositives: 'These objects are public by design and are not user files.',
    fix: 'Write user files without a public ACL (private is the default) and hand out signed URLs after an access check.',
  },
  {
    id: 'FR-B04', category: 'bucket', severity: 'high', detector: ['static', 'storage'], claims: 'confirmed',
    title: 'A storage bucket or file store is declared public',
    why: 'Files stored there are served to anyone with the URL, with no access check by the app.',
    falsePositives: 'The store holds only files that are public by design.',
    fix: 'Declare the bucket private and serve user files through signed URLs or through the app after an access check.',
  },
  {
    id: 'FR-B05', category: 'bucket', severity: 'high', detector: ['static', 'skill'], claims: 'suspected',
    title: 'Storage access rules let any signed-in user reach every file in a bucket',
    why: 'A rule that checks only that the caller is signed in, or only the bucket name, gives every user every other user\'s files.',
    falsePositives: 'A second rule or the object path already limits each user to their own folder.',
    fix: 'Tie the rule to the caller: compare the owner field or the first path segment with the signed-in user id, or with a workspace the user belongs to.',
  },
  {
    id: 'FR-B06', category: 'bucket', severity: 'high', detector: ['storage'], claims: 'confirmed',
    title: 'Anyone can list the bucket',
    why: 'A listing hands out every object key, so private files with unguessable names stop being unguessable.',
    falsePositives: 'The bucket holds only files that are public by design.',
    fix: 'Remove list permission for anonymous principals from the bucket policy and ACL, and keep public access blocking on.',
  },
  {
    id: 'FR-B07', category: 'bucket', severity: 'low', detector: ['storage'], claims: 'confirmed',
    title: 'Incomplete multipart uploads are never cleaned up',
    why: 'Parts of abandoned uploads stay in the bucket, invisible in listings, holding data no one can see and costing storage.',
    falsePositives: 'The app never uses multipart uploads.',
    fix: 'Add a lifecycle rule that aborts incomplete multipart uploads after a few days.',
  },
  {
    id: 'FR-B08', category: 'bucket', severity: 'medium', detector: ['storage'], claims: 'confirmed',
    title: 'Deleted files stay retrievable as old versions',
    why: 'With versioning on and no expiry for old versions, a file a user deleted can still be read by anyone with access to versions.',
    falsePositives: 'Keeping old versions is a deliberate retention policy that users are told about.',
    fix: 'Add a lifecycle rule that expires noncurrent versions, with the retention your users were promised.',
  },

  // Signed and public URLs.
  {
    id: 'FR-U01', category: 'url', severity: 'medium', detector: ['static', 'prove', 'url'], claims: 'confirmed',
    title: 'A signed download URL lives longer than one hour',
    why: 'Anyone who gets the URL (a forwarded email, a log, browser history) can read the file until it expires, and a signed URL cannot be taken back before that.',
    falsePositives: 'The files are public by design, or the long lifetime is a deliberate, documented choice for a known client.',
    fix: 'Sign downloads for minutes, not hours or days, and sign again when the user asks again.',
  },
  {
    id: 'FR-U02', category: 'url', severity: 'high', detector: ['skill'], claims: 'suspected',
    title: 'A permanent public URL is handed out for a file that looks private',
    why: 'An unsigned URL never expires and needs no session, so whoever gets it keeps access for good.',
    falsePositives: 'The file is public by design.',
    fix: 'Return a short-lived signed URL, or stream the file through the app after an access check.',
  },
  {
    id: 'FR-U03', category: 'url', severity: 'medium', detector: ['static', 'url'], claims: 'confirmed',
    title: 'A presigned upload does not limit the size of what is uploaded',
    why: 'Whoever holds the URL can upload a file of any size into your bucket, at your cost.',
    falsePositives: 'The size is limited elsewhere before the object is accepted (a check on completion that deletes oversized objects).',
    fix: 'Add a content-length-range condition to presigned POST policies, or sign the exact ContentLength into presigned PUT URLs.',
  },
  {
    id: 'FR-U04', category: 'url', severity: 'medium', detector: ['static', 'skill'], claims: 'suspected',
    title: 'The content type of an upload or a signed download is taken from the client',
    why: 'A user can store or serve HTML, SVG or script under your domain and have it run in another user\'s browser.',
    falsePositives: 'The type is checked against an allow-list on the server before it is used, and risky types are served as attachments.',
    fix: 'Check the type on the server against an allow-list, and serve anything that can run in a browser as an attachment.',
  },
  {
    id: 'FR-U05', category: 'url', severity: 'medium', detector: ['url'], claims: 'confirmed',
    title: 'A signed URL was signed with a long-term access key',
    why: 'A signed URL cannot be revoked on its own. Taking it back means disabling the key, and with it every other URL signed with that key.',
    falsePositives: 'None for the key type: it is read from the URL. Whether that matters depends on how many URLs the key signs.',
    fix: 'Sign URLs with temporary credentials from a role (for example AWS STS) or, on Azure, with a user delegation key, so one key does not stand behind every URL you have issued. On Azure you can also bind a service SAS to a stored access policy, which can be revoked without rotating the account key.',
  },
  {
    id: 'FR-U06', category: 'url', severity: 'low', detector: ['url'], claims: 'confirmed',
    title: 'A signed URL uses a legacy version 2 signature',
    why: 'Signature Version 2 for S3 and V2 signing for Google Cloud Storage are both superseded, and record only an absolute expiry, so the lifetime the URL was given cannot be read back.',
    falsePositives: 'None: the version is read from the URL.',
    fix: 'Sign with version 4 (Signature Version 4 for S3, V4 signing for Google Cloud Storage).',
  },

  // Share links.
  {
    id: 'FR-L01', category: 'link', severity: 'medium', detector: ['skill'], claims: 'suspected',
    title: 'Share links never expire',
    why: 'A link shared once keeps working for anyone who has it, long after it was needed.',
    falsePositives: 'Links are meant to be permanent and the files behind them are public by design.',
    fix: 'Store an expiry with each link and refuse it after that time; let the owner choose a shorter one.',
  },
  {
    id: 'FR-L02', category: 'link', severity: 'medium', detector: ['skill', 'prove'], claims: 'suspected',
    title: 'A share link cannot be revoked, or still works after it is revoked',
    why: 'An owner who shared by mistake has no way to take access back.',
    falsePositives: 'Revocation exists and is checked on every request.',
    fix: 'Keep links as records, check the record on every request, and delete or mark it revoked when the owner takes it back.',
  },
  {
    id: 'FR-L03', category: 'link', severity: 'high', detector: ['static'], claims: 'confirmed',
    title: 'Share tokens or file ids are generated with a guessable source',
    why: 'Math.random, timestamps and counters can be predicted or enumerated, so links and ids can be found without being given.',
    falsePositives: 'The value is not used as an access secret anywhere.',
    fix: 'Generate tokens with a cryptographic source (crypto.randomBytes, crypto.randomUUID) and at least 122 random bits, as crypto.randomUUID gives.',
  },

  // Ownership: whose each file is, so one customer's files cannot mix with another's.
  {
    id: 'FR-O01', category: 'ownership', severity: 'medium', detector: ['static'], claims: 'suspected',
    title: 'A table of user files has no column for its owner or workspace',
    why: 'When a file row does not say whose it is, every check of who may read, list or delete it has to be rebuilt from somewhere else, and one forgotten join shows one customer\'s files to another. Nor can you list or delete everything of one customer when they leave.',
    falsePositives: 'Ownership is kept in another table every query joins (a file_permissions or folder table), the files belong to the whole app (public assets, templates), or a later migration this scan did not see adds the column.',
    fix: 'Add a not-null column for the workspace (or tenant) and one for the user who uploaded, fill them from the session when the row is created, and index the workspace column.',
  },
  {
    id: 'FR-O02', category: 'ownership', severity: 'medium', detector: ['static'], claims: 'suspected',
    title: 'An upload\'s storage key has nothing of the owner or workspace in it',
    why: 'Objects of every customer then sit side by side under one prefix: a key built from the file name lets two users overwrite each other, and with no workspace prefix you cannot list, move, limit or delete one customer\'s objects without reading your database for each key.',
    falsePositives: 'The key is a random id the database maps to an owner, and the app never lists or deletes by prefix; or the bucket holds only public assets.',
    fix: 'Start every key with the workspace (or tenant) id and end it with a random id the server chooses (at least 122 random bits, as crypto.randomUUID gives): for example `${workspaceId}/${randomUUID()}`. Keep the file name in the database, not in the key.',
  },
  {
    id: 'FR-O03', category: 'ownership', severity: 'high', detector: ['static'], claims: 'suspected',
    title: 'User files are listed with no owner or workspace in the filter',
    why: 'A listing that does not filter by the caller\'s workspace or user returns every customer\'s files, names and sizes included, to whoever can call it.',
    falsePositives: 'The route is for staff only and checks that, the filter is built by a helper named otherwise, or the rows are public.',
    fix: 'Filter every listing of files by the workspace (and, for private files, the user) taken from the session, never from the request.',
  },

  // CORS.
  {
    id: 'FR-C01', category: 'cors', severity: 'high', detector: ['static', 'storage'], claims: 'confirmed',
    title: 'Bucket CORS open to any origin allows more than signed uploads need',
    why: 'Reported for bucket CORS open to any origin with a write method, unless the rule allows only PUT, with a closed list of headers, no credentials and no exposed header but ETag, and no other rule open to any origin allows anything else (FR-C03). With any other method, HEAD included, a header wildcard (also inside a name, like x-amz-*), credentials, other exposed headers, or a second rule open to any origin that allows GET or HEAD, any website can drive a visitor\'s browser to do more in your bucket than upload with a URL your app signed. A list the reader cannot read as literal names, such as a variable, a template or a single string, counts as open.',
    falsePositives: 'None that keeps the wildcard with those extras: list your app\'s origins instead.',
    fix: 'List your app\'s origins in AllowedOrigins, or keep "*" with only PUT, a closed list of headers, no credentials and no exposed header but ETag.',
  },
  {
    id: 'FR-C02', category: 'cors', severity: 'high', detector: ['static', 'prove'], claims: 'suspected',
    title: 'The API allows any origin with credentials on file routes',
    why: 'Any website a signed-in user visits can call your file routes as that user and read the answers.',
    falsePositives: 'The reflected origin is checked against a fixed list before it is echoed.',
    fix: 'Echo only origins from a fixed list, and never combine a wildcard or a reflected origin with credentials.',
  },

  {
    id: 'FR-C03', category: 'cors', severity: 'low', detector: ['static', 'storage'], claims: 'confirmed',
    title: 'Bucket CORS open to any origin allows only PUT, with a closed list of headers',
    why: 'Bucket CORS open to any origin that allows only PUT, with a closed list of headers, no credentials and no exposed header but ETag, and no other rule open to any origin that allows anything but PUT, is what signed uploads from a browser need: a page on any website can upload only with a URL your app signed. Shown as information, not as a problem; the finding names the headers allowed.',
    falsePositives: 'Uploads go straight from the browser to the bucket, which is what this rule allows.',
    fix: 'Nothing is required. To narrow it, list your app\'s own origins in AllowedOrigins instead of "*".',
  },

  // Content types served inline.
  {
    id: 'FR-T01', category: 'type', severity: 'high', detector: ['static', 'skill', 'prove', 'url'], claims: 'suspected',
    title: 'User files are served inline from the app\'s own origin with a type that can run in the browser',
    why: 'An uploaded HTML or SVG file opened from your domain runs with your users\' cookies and session.',
    falsePositives: 'Risky types are refused at upload, or served as attachments, or from a separate domain.',
    fix: 'Serve user files with Content-Disposition: attachment unless the type is on a short safe list (images other than SVG, PDF with a sandbox CSP), and from a separate domain where possible.',
  },
  {
    id: 'FR-T02', category: 'type', severity: 'low', detector: ['prove'], claims: 'confirmed',
    title: 'File responses do not send X-Content-Type-Options: nosniff',
    why: 'Browsers may guess a different, runnable type for a file than the one you declared.',
    falsePositives: 'None for user content.',
    fix: 'Send X-Content-Type-Options: nosniff on every response that carries a user file.',
  },

  // Proof with two real sessions against the running app. Raised only on an observed answer.
  {
    id: 'FR-P01', category: 'proof', severity: 'high', detector: ['prove'], claims: 'confirmed',
    title: 'User B read a file of user A',
    why: 'Observed: the app returned A\'s file to B.',
    falsePositives: 'A and B are in the same workspace and the file is shared with it (check the sessions you gave).',
    fix: 'Add the owner or workspace condition to the lookup of that route and return not found when it does not match.',
  },
  {
    id: 'FR-P02', category: 'proof', severity: 'high', detector: ['prove'], claims: 'confirmed',
    title: 'User B saw a file of user A in a listing',
    why: 'Observed: the listing B received holds A\'s file.',
    falsePositives: 'A and B share a workspace that the file belongs to.',
    fix: 'Filter the listing query by the caller\'s user or workspace, taken from the session.',
  },
  {
    id: 'FR-P03', category: 'proof', severity: 'high', detector: ['prove'], claims: 'confirmed',
    title: 'Without a session, a private file was reachable',
    why: 'Observed: the route answered with the file to a request that carried no session.',
    falsePositives: 'The file is public by design.',
    fix: 'Require a session on that route and return 401 before touching storage.',
  },
  {
    id: 'FR-P04', category: 'proof', severity: 'high', detector: ['prove'], claims: 'confirmed',
    title: 'Naming A\'s workspace in a header or the query gave B access',
    why: 'Observed: the app used the workspace the request named instead of the one in B\'s session.',
    falsePositives: 'None: B is not a member of A\'s workspace in the sessions you gave.',
    fix: 'Take the workspace from the session, or check the named workspace against the caller\'s memberships.',
  },
  {
    id: 'FR-P05', category: 'proof', severity: 'high', detector: ['prove'], claims: 'confirmed',
    title: 'A revoked or expired link still served the file',
    why: 'Observed: after A took the link back, it kept working.',
    falsePositives: 'A cache in front of the app (a CDN) still holds the answer; it is then the cache that must be purged or bypassed.',
    fix: 'Check the link record on every request and stop serving it once revoked or expired; keep CDN lifetimes for private files shorter than the link\'s.',
  },
  {
    id: 'FR-P06', category: 'proof', severity: 'high', detector: ['prove'], claims: 'confirmed',
    title: 'A file route answered a foreign origin with credentials allowed',
    why: 'Observed: a CORS preflight from an origin you did not list was allowed with credentials.',
    falsePositives: 'None: the test origin is not one you own.',
    fix: 'Echo only origins from a fixed list, and never allow credentials with a wildcard or reflected origin.',
  },
  {
    id: 'FR-P07', category: 'proof', severity: 'high', detector: ['prove'], claims: 'confirmed',
    title: 'User B changed or deleted a file of user A',
    why: 'Observed: after B\'s request, A\'s file was gone or different.',
    falsePositives: 'A and B share the workspace the file belongs to and B is allowed to edit it, or something else changed the file during the run.',
    fix: 'Check that the caller owns the file, or belongs to its workspace with a role that may edit, before any replace or delete.',
  },
];

export const CATEGORIES = {
  access: 'Who can read or write whose files, in code',
  bucket: 'Buckets and storage configuration',
  url: 'Signed and public URLs',
  link: 'Share links: expiry and revocation',
  cors: 'CORS',
  type: 'Content types served inline',
  ownership: 'Whose each file is: owner and workspace in rows, keys and listings',
  proof: 'Proof with two real sessions against the running app',
};

export function ruleById(id) {
  return RULES.find((r) => r.id === id);
}
