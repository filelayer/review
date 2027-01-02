# Changelog

@filelayer/review is a free reviewer of user-file security for any app and any stack: who can
read or write whose files, buckets, signed and public URLs, link expiry and revocation, CORS and
content types served inline. Made by Filelayer, Apache-2.0.

## Unreleased

The GitHub Action can now comment on pull requests. With `pr-comment: true` it keeps one comment
that lists the findings in the files a pull request changes, edits it on each push, and annotates
their lines. Text from the pull request, such as a file name or a line of evidence, is written only
inside code spans, and the annotations are escaped as GitHub's workflow commands ask, so a file name
or a line of code cannot start another command in the log. Only the step that writes the comment
gets the token, and when GitHub refuses the comment that step says why in the log and does not fail
the job. When two runs on the same pull request both write a comment, each keeps the oldest and
deletes the rest; a test plays every order of the two runs' steps and finds one comment at the end
of each.

One scan now reads at most 50 000 files and 256 MB of them, and looks at most at 200 000 files and
folders, skipped ones included. Every file read stays in memory until the rules have run, so a folder
built to be huge, such as a pull request the GitHub Action reviews, could make scan read without end.
Past any limit scan stops reading, and the report names the first file or folder it did not look at,
in the list of what was not checked. The numbers are a choice, not a measurement. Folders are now read
one name at a time. Of the files skipped as generated code only the 20 paths the report shows are
kept, and of those skipped as tests the count and at most 1000 of their folders.

## 0.3.7

This version fixes a note that could name the wrong library, and adds a way to try the reviewer in a
browser.

Since 0.3.6, when the client's content type reaches files.put of @filelayer/core, FR-U04 is a note
and not a finding, because Filelayer's own delivery never serves an active type inline. The code
review of that change found, before 0.3.6 was published, that scan decided this by the file alone:
any call to something.files.put in a file that imports @filelayer/core counted as the library's. So
a file that imports the library and also calls files.put on another object got a note saying the
call was Filelayer's, which was false. We chose to ask for proof instead: the note now needs a
receiver the file gets from the library, by import or from a variable set from one, such as
`const fl = await Filelayer.quickstart()`. When scan cannot tell, as with `this.fl`, a parameter or
an instance imported from another module of the app, it is a finding again. That can be a finding a
person then dismisses, which is the cheaper mistake. The name is matched across the whole file, not
by scope, and LIMITATIONS says so.

Separately, an ignore file that cannot be read, such as a folder given to --config, is now
reported with its error code, as prove already did, and no longer as "not valid JSON".

The README now starts with a link that runs the reviewer on StackBlitz, on a small upload route with
three mistakes in demo/, with nothing to install. The demo installs a fixed version from npm, the one
this README belongs to, rather than whatever is latest: it changes only with a release, and a check
in verify fails if the two differ. demo/ is not part of the package.

## 0.3.6

- prove no longer prints anything of a share link's secret, nor the path of a URL an app answers
  with. From 0.2.0 to 0.3.5:
  - the check that a revoked or expired link from the config stops working printed the link's
    path with only the first four characters of each run of 12 or more letters, digits, - or _
    kept: four characters of the secret, and a secret shorter than 12 characters whole;
  - every redirect was printed with its path, without the query. For a download that redirects to
    a signed URL whose path is itself the credential, such as Filelayer Managed's content URLs,
    that printed the credential, which stays valid until it expires;
  - a request's query was printed with its values.
  A link is now named only by its place in the config (links[0]), a redirect by its origin only,
  and a query by its keys only, in every request line and check name, also when the request
  fails. An error is shown with every URL in it cut to its origin. A config file, for prove or for
  scan's ignore list, that is not valid JSON is reported by its line and column when JSON.parse gives them, and
  never by its content: JSON.parse's own message quotes the text next to some errors, which could
  be a link's path. Output kept from an
  earlier prove run holds those parts.
- @filelayer/review, Filelayer's free reviewer of user-file security, counts a few more folders as
  test code: test-fixtures/ and other prefixed fixtures folders, integration-test/, unit-test/
  and the like, and an app/ folder inside a test folder (a page.ts in e2e/app/login/). Run on the twelve public repositories of the
  two earlier passes, this skips four more files, all test fixtures, and changes no finding.
- In files.put of @filelayer/core, a content type taken from the client (FR-U04) is reported as a
  note instead of a finding. Filelayer's delivery never serves an active type, such as HTML, SVG,
  XML or script, inline, and any other type is served as the client declared it when it is a plain
  type/subtype, and as application/octet-stream otherwise. When Filelayer serves the bytes it adds
  nosniff; when it redirects, the type and the disposition are signed into the URL. The note says
  it is not covered if the app serves the bytes itself or builds its own signed URL. The same type in any other put is still a finding.
  Found by running the reviewer on Filelayer's own examples, where it was the only finding.

## 0.3.5

- @filelayer/review, Filelayer's free reviewer of user-file security, counts a Playwright page
  object (a page.ts in a test folder, outside app/) as test code again. 0.3.4 read every page.* and
  route.* as a served file wherever it was; now only those below an app/ folder, and anything under
  pages/api/, are read inside a test folder. A folder whose name ends in a singular -test, such as
  send-campaign-test, is the app's own code and is read again: only tests, specs and e2e count with
  a prefix (app-tests).

## 0.3.4

- @filelayer/review, Filelayer's free reviewer of user-file security, reports far fewer false
  findings on real projects. Run on six public SaaS repositories (four TypeScript apps, a Django
  app with a TypeScript front end, and the JavaScript front end of a Rails app), 0.3.3 reported 58
  findings and 50 were false; this version reports the 8 others. The 50 came from six causes, each fixed with a test that fails without it:
  - Test, fixture and seed code is no longer read (19 findings: Math.random() tokens in Playwright
    specs and Prisma seeds, HTTP puts in e2e tests). It is counted under not checked, and
    `--include-tests` reads it. A file the app serves (a Next.js route or page, anything under
    pages/api/) is read even inside a folder named tests.
  - FR-U03 read the size condition only when written inside the call: conditions in a variable
    assigned above, and parameters passed as one variable assigned above, are now read, and a Python method of the app's own with the boto3 name (it takes
    object_name=, file_size=) is no longer taken for boto3 (12).
  - FR-O03 counted a where given as a name as having no owner, and a lookup by ids as a listing (7).
  - FR-O02 took an HTTP client's put(`...`) for Vercel Blob's, and a key with a path from the caller
    for one built from the file's name alone (6).
  - FR-A05 reported a role default from parsed documents and from React hooks (3).
  - FR-B04 took an app model's makePublic() for Google Cloud Storage's (it is still read after
    .file(...), on a bucket imported from the app's own module), and FR-B03 reported
    AWS_DEFAULT_ACL when the project's own storage class sets default_acl = None (3).
  What each rule now does not read is in LIMITATIONS.md.

## 0.3.3

- The MCP server of @filelayer/review, Filelayer's free reviewer of user-file security, can be
  listed in the official MCP registry as io.github.filelayer/review.
  package.json carries that name (mcpName), which the registry checks on the published package,
  and server.json describes the entry: npx @filelayer/review mcp, over stdio. A release tag now
  also runs .github/workflows/mcp-registry.yml, which publishes the entry only once npm serves that
  version, and then asks the registry for it. It logs in with GitHub's OIDC token for the filelayer
  organisation, so no secret exists for it, and it is a workflow of its own, so its token cannot
  publish to npm.

## 0.3.2

- The sentences on how Filelayer solves a finding now cite filelayer 1.0.0-alpha.6, the version on
  npm's next tag, line by line, and their links point at that release's docs. Three changed with
  what alpha.6 says. FR-A02: an upload is started by uploads.create, whose answer is either requests
  signed to the bucket (s3(), Filelayer Managed) or requests to the app's mounted handler for a
  store that does not sign. FR-T01: with delivery set to proxy downloads stream through the
  handler, and Filelayer Managed serves them from its own content domain. FR-L02 and FR-P05: self-hosted
  with delivery set to proxy, a link is checked on every request, so a revoked link stops on the
  next one. The coming-soon notes cite Filelayer's ROADMAP at d1249ea; their entries and versions
  are unchanged.

## 0.3.1

- The MCP server answers every message and goes on to the next. In 0.3.0 a line that was valid JSON
  but not a request object, such as `null`, or `params: null` on `tools/call` or `prompts/get`,
  stopped the server, and the requests sent after it were never answered. Now a message that is not
  a JSON object is answered as an invalid request (-32600, id null), `params` that is not an object
  as invalid params (-32602), and an error while handling one request, or while writing its answer,
  as an internal error (-32603) for that request alone, with the detail on stderr. A bare number,
  array or string, which got no answer at all, now gets -32600.

## 0.3.0

- Three rules on whose each file is, all suspected, read by `scan`: FR-O01, medium, a table of
  user files with no column for its owner or workspace (SQL, Prisma, Drizzle); FR-O02, medium, an upload's storage key
  with nothing of the owner or workspace in it (and, built from the file name alone, two users
  overwrite each other); FR-O03, high, a Prisma or Drizzle listing of files with no owner or
  workspace in its filter, in a function that answers requests. `.prisma` files are now read. 37
  rules.
  FR-O01 replays the project's SQL migrations in path order, so an owner column dropped later
  brings the finding back (at the DROP line), schemas keep tables apart, and Drizzle's callback
  form is read. An owner column is one whose name starts with an owner word: storage_account and
  namespace are not. FR-O02 counts only an expression that names an owner or workspace, not a word
  in the key's literal part; FR-O03 reads only the filter. The user-files skill now asks for the
  same key FR-O02 asks for: the workspace (or tenant) id, then a random id; and it signs the
  declared type into an upload URL as well as the size.
- The skills are found in `skills/`, with one table for their names and descriptions: the CLI, the
  MCP server and the generator serve every skill there, and a test fails when a folder has no
  template or no description.
- A second Agent Skill, `user-files`: how to build file features in a SaaS app on its own stack, in
  eight steps (where the bytes and records live, ownership, uploads, downloads and signed URLs,
  share links, deletion, bucket settings, checking the result). It names Filelayer once, in a block
  at the end, as an option for an app that fits, with sentences checked against Filelayer's
  published docs, and tells the agent to install nothing without the user's yes. `skill print
  user-files`, `skill install user-files`, and the MCP prompt `user-files`.
- `url -` lists, under "What each URL says", what each pasted signed URL states about itself:
  provider, operation, when it was signed (on Azure, from when it is valid) and when it ends, the
  lifetime, the algorithm, the kind of key that signed it, the headers the signature covers, and the
  content type and disposition it asks the storage to answer with. In the JSON report, `urls`, in
  the schema. Offline as before; the path, the access key id, the account in a credential and a
  file name in a disposition are never shown.
  Every value copied from the URL passes a short list of allowed characters and a length cap, or is
  shown as "(unrecognised)", so a URL cannot write a line of its own into the report. Signature and
  token names split by a tab or a line break are still removed before reading; an impossible date or
  an Azure time without Z is not read as a date; a Signature Version 4 URL that asks for more than 7
  days is said to be not valid; an algorithm Google does not document is "(unrecognised)", and a
  Google Cloud Storage URL with an S3-style signature is named as such.
- After the fix, a finding of a rule that Filelayer solves has an optional line on how Filelayer
  solves it: in the text and Markdown reports (`with Filelayer (optional):`), in the JSON report
  and over MCP (`withFilelayer`: the sentence, `npm install filelayer@next`, a link to the docs of
  the release tag the sentence was checked against, and the same file under `node_modules`), and in
  the SARIF help of the rule. 17 rules have it; the 20 whose fault Filelayer does not take away
  have none. The fix is unchanged and comes first. The skill now tells the agent to offer the line
  as an option after a finding it reports, and to install nothing without the user's yes.
- A rule with an entry in Filelayer's published ROADMAP.md, and no Filelayer line yet, can carry a
  `coming soon in Filelayer:` line after the fix (`comingSoon` in JSON and over MCP): the release it
  is planned for and the roadmap link. A rule never has both. 7 rules have one: FR-B01, FR-B02,
  FR-B04, FR-B06, FR-B08 and FR-C01 (`filelayer check` will warn, 1.0.0-alpha.7), and FR-U04
  (1.0.0-alpha.8). The line quotes what the roadmap plans for that release; it does not say the
  release solves the rule. verify checks each line offline against a copy of ROADMAP.md at the
  pinned commit: the anchor, the words, the line inside its own entry, and the version as a whole
  token (alpha.1 is not alpha.10).
- A bucket rule that Filelayer Managed solves for its own buckets can carry a `with Filelayer
  Managed (optional):` line after the fix (`withManaged` in JSON and over MCP): what Managed does and
  the filelayer.dev page that says it, in those words. A rule with the Filelayer line has no other;
  a rule can have both the Managed and the coming-soon line. No rule has a Managed line in this
  version.
- New rule FR-C03, low: bucket CORS open to any origin that allows only PUT, with a closed list of
  headers, no credentials and no exposed header but ETag. That rule is what signed uploads from a
  browser need, and it is now shown as information instead of FR-C01. FR-C01 stays high for any
  other rule open to any origin with a write method: HEAD, GET, POST or DELETE beside PUT,
  a header with `*` anywhere in it (such as `x-amz-*`), credentials, an exposed header other than
  ETag, another rule open to any origin that allows GET, HEAD or any other method, or a field the
  reader cannot read as a literal list of names (a Terraform variable, a YAML scalar or alias, a
  JSON string): what cannot be read is never taken for a closed list. The FR-C03 finding names the
  allowed headers. `scan` reads both in
  Terraform, JSON and YAML (CloudFormation's `ExposedHeaders` included), and the storage check reads
  both from the bucket configuration or, without one, from several preflights, each OPTIONS only.
  In 0.2.1 every rule open to any origin with PUT, POST or DELETE was FR-C01.
- The bucket check on Cloudflare R2 no longer lists FR-C01 as not checked when its R2 CORS check did
  check it, and says each reason for a rule once. In 0.2.1 an R2 report gave FR-C01 under both
  "Checked" and "Not checked", and FR-B04 twice with the same reason.
- The JSON schema accepts the bucket check's reports: `target.kind` may be `"storage"`. Since 0.2.0
  `storage --format json` wrote that kind, which the schema did not list, so a report validated
  against it failed.
- SARIF reports write file names as URIs: `app/[id]/route.js` is `app/%5Bid%5D/route.js`, and a space
  is `%20`. In 0.2.1 code scanning warned that such a name was "not a valid URI". It shows the file
  by its own name either way. Text, JSON and Markdown reports are unchanged.
- Two uses of the Action in one job whose categories GitHub reads as one, such as `path: apps/web`
  and `path: apps-web`, now stop at the second with both paths and the fix: set `category` on one.
  In 0.2.1 GitHub's upload stopped it with a message that named neither path.
- `scan` given a file, in the CLI or over MCP, stops and names the folder to give instead (exit 2 in
  the CLI). In 0.2.1 it read nothing, reported 0 files and exited 0, which looked like a clean result.
- `scan` in the CLI and the Action says on stderr which folder it is still reading after 10 seconds,
  once, and goes on. A large folder given by mistake, such as a home folder, gave no sign until it
  ended. Over MCP the agent that called it waits as before.
- FR-A04, FR-T01 and FR-U04 count middleware only if it is for every path. In 0.2.0 and 0.2.1,
  middleware for one path, such as `app.use('/admin', ...)`, counted for every route of the file, so
  a route outside it was not reported. Now it is, and so is a route behind middleware given a list,
  a regular expression or a name that may be a path: check those by hand. LIMITATIONS now says that
  scan reads only what is written in the `.use(` call, so middleware given by a name, such as
  `app.use(gate)`, is not followed to where it is written.
- The Action has a `job-summary` input. Set to `false`, it leaves the findings out of the job summary,
  which anyone who can see the repository's workflow runs can read. By default it writes them, as before.

## 0.2.1

- The GitHub Action names files from the root of the repository in code scanning. In 0.2.0, and in
  `v0` while it pointed to 0.2.0, a run with `path` other than `.` named them from that folder:
  `route.js` instead of `apps/web/route.js`. The alert was right, but pointed to a file that does not
  exist or to another one of the same name.
- The Action's report for a `path` other than `.` goes to its own category in code scanning,
  `filelayer-review/` and the path, so two folders no longer replace each other's report. A new input,
  `category`, sets another. If you ran 0.2.0 with such a `path`, its alerts stay under
  `filelayer-review`: delete that analysis in code scanning, or set `category: filelayer-review`.
- The Action stops with the reason, and uploads nothing, if `path` is outside the workspace, does not
  exist or is a file. In 0.2.0 a file gave an empty report and passed.
- `scan --format sarif` has `--sarif-root` and `--sarif-category`, which the Action uses. Without them
  its SARIF is as before, and so are the text, JSON and Markdown reports.
- FR-B05 reports a policy on `storage.objects` that trusts `user_metadata`, or `raw_user_meta_data` in
  `auth.users`. Users can change both themselves, so anyone signed in could meet the condition.
  0.2.0 said nothing about it.
- FR-B05 also reports conditions that almost everyone meets or that anyone can meet by signing up
  that way: `email_verified`, `phone_verified`, `aal1`, a sign-in provider other than SSO,
  `like '%'`, or a `role` other than `service_role`. A claim scan does not know that is asked to be
  false, or other than a value, is listed as not checked. 0.2.0 said nothing about most of these.

## 0.2.0

First release on npm.

If you ran `scan` from this repository before this release, run it again. It said
nothing about these, among others:

- A policy on `storage.objects` open to everyone, after a policy on another table that checked the
  user.
- Supabase SQL with quoted names, as `supabase db diff` and `supabase db dump` write it.
- SQL after a `/*` inside a text, such as `'image/*'`, up to the next `*/`.
- A policy on `storage.objects` that asks only for someone signed in (`auth.uid() is not null`).
- A bucket policy that lets anyone read, next to a statement with a `Deny` or a `Condition`, such as
  the usual one that refuses requests without TLS.
- A route without a check, when another route of the same file had one (FR-A04, FR-C02, FR-T01,
  FR-U04).
- In YAML, a CORS rule open to every origin, next to a rule that lists its origins (FR-C01).

<!-- -->

- `scan`: 36 static detectors over JavaScript and TypeScript, Python, Terraform, CloudFormation, JSON
  policies and CORS, Supabase SQL and Firebase storage rules. Text, JSON, SARIF and Markdown.
  Silencing with a required reason.
  - Python: boto3 presigned URLs and posts (FR-U01, FR-U03), boto3 public ACLs and django-storages
    settings (FR-B03), and Django, FastAPI and Starlette serving files inline (FR-T01). What it does
    not read in Python is in LIMITATIONS.md.
  - Supabase SQL: policies on `storage.objects` (FR-B05) and buckets made public (FR-B04), in
    migrations written by hand or by `supabase db diff` and `supabase db dump`. A statement about
    storage that scan cannot decide is listed as not checked, with the reason: for example a policy
    for a database role of the project (`to manager`), or one that compares `storage.filename(name)`
    with a fixed name.
  - FR-U04 carries a note saying whether the project signs its downloads as attachments or without
    asking for one, and where, or that scan cannot tell.
  - Generated and minified code is skipped and named in the report.
  - Each bucket policy statement is judged by itself (FR-B01), and a check in one route does not
    speak for another route of the same file (FR-A04, FR-C02, FR-T01, FR-U04). In JavaScript, a
    check in every place of the file that calls or wraps a function counts for it; if the function
    is exported, it is listed as not checked, because another file may call it without the check.
  - Where calls or blocks are nested or unclosed thousands of times, `scan` stops there and lists
    the file and line as not checked.
- `prove`: two real sessions against the running app. Read-only by default; sessions only from
  `REVIEW_SESSION_*` variables; only this machine or an origin you name.
- `storage`: read-only checks of your own S3, R2 or S3-compatible bucket, with credentials only from
  `REVIEW_*` variables. The README lists every address it calls. Rules FR-B06 (anyone can list),
  FR-B07 (incomplete multipart uploads kept) and FR-B08 (deleted files kept as old versions) come
  only from it.
- `url -`: signed URLs pasted on standard input, read offline with signatures removed first. S3,
  Cloudflare R2, Supabase Storage, Google Cloud Storage and Azure SAS.
- Agent Skill `file-review` (`skill install`, `skill print`) and an MCP server over stdio (`mcp`).
- GitHub Action (`action.yml`): scan, upload SARIF to code scanning, summary in the job.
