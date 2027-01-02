# Limitations

What this reviewer does not do, and what was given up for what. Each entry says what you lose and
how to cover it. If an entry is removed, it is because the limitation is gone.

## What it is

- **It does not prove an app is safe.** It reports what it found in what it read or asked. A clean
  result means only that nothing it checks was found.
- **Static findings are suspected.** They are read from code and say what they depend on. Only a
  literal setting, a pasted URL or an answer from the running app is confirmed.

## Coverage given up for fewer false findings

- **Ownership (FR-O01, FR-O02, FR-O03) is read from names, so every finding is suspected.** A file
  table is one named files, attachments, uploads, documents, media, assets or blobs (alone or after
  a prefix such as user_files) with a column that points at stored bytes; an owner column is one
  whose name starts with user, owner, uploader, workspace, tenant, organization, team, account,
  project and the like (or with uploaded_by, created_by, owned_by), or a reference to such a table;
  a name that only ends in one, such as storage_account or namespace, is not. Ownership kept only in
  another table is not seen. FR-O01 replays the project's SQL files in path order (CREATE TABLE,
  then ALTER TABLE ... ADD, DROP and RENAME COLUMN), so an owner column added later clears the
  finding and one dropped later brings it back; down migrations (*.down.sql) are not replayed, and
  migrations whose file names do not sort in the order they run are read in that wrong order. A
  table's schema is part of its name, so app.files and other.files are different tables, and a
  table named without a schema is taken to be in public, whatever the search_path. A renamed table
  (ALTER TABLE ... RENAME TO) is not followed. Drizzle tables are read in both forms, with an object
  or with a callback, but not through pgSchema(...).table(...); a column added by a Prisma or
  Drizzle migration not in the schema file is not seen. FR-O02 reads only a key written where the
  upload call is (a template or a + concatenation), not a key passed in a variable, and counts only
  an expression in it that names an owner or workspace: a word in its literal part (user-uploads/)
  does not. A key with any other expression in it than the file's name, a random or time value or
  an extension (`${filePath}/${fileName}`, with filePath from the caller) is not reported, because
  that expression may hold the owner. Vercel Blob's put is read only as a bare put() in a file that
  imports it from @vercel/blob and no other put. FR-O03 reads Prisma and Drizzle listings, only the
  where of a Prisma call and the argument of a Drizzle .where(), and only in a function that answers
  requests, so a job that lists everything is not reported; raw SQL in strings is not read. A where
  given as a name is read from the object last assigned to it above in the same file, and not read
  if it is assigned elsewhere. A where that asks for rows by id (id, or a field ending in Id with
  in) is a lookup of rows the code already holds, not reported. A listing filtered by a parent's id
  (folderId, dataroomId) without an owner or workspace is still reported: whether the route checked
  that parent is not read.

- **Test, fixture and seed code is not read by `scan`.** A JavaScript, TypeScript or Python file
  under a folder named test, tests, __tests__, spec, specs, e2e, playwright, cypress, __mocks__,
  fixtures, seed, seeds or seeders (tests, specs, e2e and fixtures also with a prefix, such as
  app-tests or test-fixtures, and test or spec after a kind of test, such as integration-test; another
  prefixed singular name, such as send-campaign-test, is read), or named *.test.*,
  *.spec.*, *.e2e.*, *.cy.*, test_*.py, *_test.py or conftest.py, is skipped and counted under
  not checked: a token made with Math.random() in a spec or a seed is no share link. `--include-tests`
  reads them. Measured on six public SaaS repositories on 30 December 2026, 19 of 58 findings of
  0.3.3 came from such files. A file the app serves is read wherever it is: a Next.js route.* or
  page.* below an app/ folder that is not itself inside a test folder, and anything under
  pages/api/, even inside a folder named tests. A
  page.* or route.* elsewhere in a test folder (a Playwright page object in e2e/pages/) counts as
  test code.
- **Presigned posts (FR-U03) are read where the call is.** Conditions given as a name are read
  from its last assignment above in the same file, and so are parameters passed as one variable
  assigned an object above; a name assigned elsewhere, such as a function's parameter, is not read
  and not reported. In Python, a generate_presigned_post call with a
  keyword boto3 does not take (object_name=, file_size=) is the app's own method and is read where
  it calls boto3.
- **FR-A05 needs a membership.** A default role is reported when its line names who (user,
  workspace, member, team and the like) or the value was looked up in the same file
  (const m = await ...), and not when the value came from a React hook (useSWR and the like): a
  default in the browser changes what the page shows, not what the server allows.
- **FR-B04 reads makePublic() in a file that imports @google-cloud/storage or firebase-admin, or
  after .file(...)**, so an app's own model with a makePublic method is not reported. A
  makePublic() on a GCS file held in a variable, in a file that does not import GCS, is not read.
- **FR-B03 and django-storages:** AWS_DEFAULT_ACL = "public-read" is not reported when every
  default storage named (STORAGES["default"], DEFAULT_FILE_STORAGE) is a class of the project,
  based on S3Boto3Storage, that sets default_acl to None or a private ACL. A storage class used by
  name elsewhere in the code, not as the default, is not followed. Only the default storage is
  read: another storage based on S3Boto3Storage without its own default_acl uses AWS_DEFAULT_ACL,
  and when the default is private the public-read setting is not reported for it either.
- **Vercel Blob `access: 'public'` is not flagged by `scan`.** Older versions required it, so the
  pattern alone would flag almost every project. The skill judges it in context (FR-U02).
- **A public bucket policy with a `Condition` is listed as not checked by `scan`, with the
  condition's keys.** Many conditions do limit access (a VPC, an IP range) and cannot be judged
  without the environment. A condition only on TLS does not limit who can read, so it is reported.
- **FR-B01 judges each policy statement by itself.** It does not subtract a `Deny` written in
  another statement, so a bucket opened by one and closed again by the other is reported. A
  statement whose effect, principal or actions come from a variable, or that uses `NotAction`, is
  listed as not checked. It reads JSON, YAML and Terraform files, not policies built in JavaScript
  or Python code.
- **Bucket CORS open to any origin that allows only PUT, with a closed list of headers, no
  credentials and no exposed header but ETag, is not reported as FR-C01.** That rule is what signed
  uploads from a browser need, and the signature is what protects an upload, so it is shown as
  FR-C03, low, for information. HEAD, GET, POST or DELETE beside PUT makes it FR-C01. A bucket
  configuration has no credentials field, so credentials are seen only by the storage check's
  preflight; and a preflight cannot show exposed headers, so a bucket checked only by preflight is
  FR-C03 when its other conditions hold, and the finding says that ExposeHeaders was not verified
  and how to check it: read the bucket's CORS configuration. The preflight asks about one header of
  its own, so it cannot see an allowed-header pattern such as `x-amz-*`; reading the configuration
  does. FR-C03 is low, so `--fail-on low` exits 1 on it, though it is information; the default, `high`, does not. Not read yet:
  an origin such as `https://*`, methods `["*"]`, Terraform's `cloudflare_r2_bucket_cors` and
  `dynamic "cors_rule"`, and wrangler's CORS file.
- **FR-A04, FR-T01, FR-U04 and FR-C02 look for the check in the route and in what it uses.** A
  membership test, an attachment header or an allow-list counts when it is in the same function or
  route, in a function or constant of the same file that it names, or (FR-A04, FR-T01 and FR-U04)
  in middleware added with `.use(` or Fastify's `addHook`. For these three, middleware counts only
  if it is for every path: `.use(` given the middleware alone, or the path `'/'`, `'*'` or `'/*'`
  written in the call, or `addHook`. Anything else does not count: middleware for one path, such as
  `app.use('/admin', ...)`, a list, a regular expression, or a name followed by more arguments. A
  route it protects may be reported. Even for every path, scan reads only what is written in the
  `.use(` call: a check written there counts, and so does a name scan reads as a check, such as
  `requireMember`, but a function given by another name, such as `app.use(gate)` or
  `app.use(gate())`, is not followed to where it is written, so a route that `gate` protects may be
  reported.
  Middleware added to another router of the file, or that lets some requests through, still counts
  for every route, so a route it does not cover is missed in silence. For FR-C02, middleware does
  not count, so a route that middleware protects may be reported. One in another route of the file does not count. A check imported from another
  file under a name scan does not know is not seen, so the finding may be wrong. Several handlers
  inside one object or call that scan does not recognise as routes are read as one.
- **A check in the function that calls or wraps this one counts only if every place in the same
  file that names the function has it** (FR-A04, FR-U04, FR-C02 and FR-T01 in JavaScript). If the
  function is also exported, it is listed as not checked, because another file may call it without
  the check. scan does not look at whether the check runs before the call.
- **FR-T01 from `scan` does not see headers set outside the app's code,** for example by a proxy or
  a CDN. In Python, `as_attachment=` and `content_disposition_type=` are judged call by call.
  `prove` confirms what the browser actually receives.
- **FR-U04 in `files.put` of `@filelayer/core` is a note, not a finding.** The type is taken from
  the client there too, but Filelayer's own delivery never serves a type that can run in the
  browser, such as HTML, SVG, XML or script, inline. Any other type is served as the client declared
  it when it is a plain type/subtype, and as application/octet-stream otherwise. When Filelayer
  serves the bytes it adds nosniff; when it redirects, the type and the disposition are signed into
  the URL. scan cannot see how the app serves the file: if it serves the bytes itself or builds its
  own signed URL, the client's type counts again, and the note says so. It applies only to a `.files.put(`
  call whose receiver is a name the same file gets from `@filelayer/core`: one it imports, or a variable
  set from one, such as `const fl = await Filelayer.quickstart()` or `new Filelayer(...)`. Any other
  receiver is still a finding, even in a file that imports the library: `this.fl`, a parameter, or an
  instance imported from another module of the app, because scan cannot tell it from another library's
  `put`. The name is matched in the whole file, not by scope, so a local variable with the same name
  as the library's instance counts as the library's.
- **FR-U04 says how the project signs its downloads, but does not decide with it.** The note counts
  each `createSignedUrl` and each signed `GetObjectCommand` in JavaScript or TypeScript by whether
  it asks for an attachment, and names the first three of each kind. A `GetObjectCommand` counts
  when it goes to `getSignedUrl` in the same file; when scan cannot follow it, the note says so.
  The note does not read `ResponseContentType`, nor the `ContentDisposition` or content type stored
  with the file when it was uploaded: either can change what the browser does. scan cannot tell
  whether the upload and the download are of the same bucket, so the finding keeps its severity.
  Public URLs and files served by a route are not in it. A Supabase `download` option whose value
  is only known at run time is named as such: an empty name, `null` or `false` leaves the option
  out, and nothing asks for an attachment. Supabase also takes `download=` added to the URL after
  signing, so when the same file writes to a URL's query or edits the signed URL, or another file
  sets `download=` and the signature did not ask for an attachment, the note says it cannot read
  the result. A change made any other way is missed.
- **A file with thousands of nested or unclosed calls or blocks is read only up to a point.** The
  report lists the rule, the file and the line where `scan` stopped under what it did not check.
  The point depends on the file's size, with a fixed minimum, and never on time, so it is the same
  on every machine.
- **Generated and minified code is not read.** A JavaScript, TypeScript or Python file under
  `generated/prisma/`, `.prisma/` or `__generated__/`, one whose first lines carry a mark that tools
  write (`@generated`, `Code generated ... DO NOT EDIT`, Prisma's or protoc's header), or one with
  minified lines is skipped. The report names every skipped path (the first 20, and how many more).
  Another folder called `generated/`, or a header a person wrote ("do not edit without asking"), is
  read as usual.
- **Supabase SQL is read one statement at a time (FR-B04, FR-B05).** scan does not add up what
  several statements do together: a bucket made public in one migration and private in a later one
  is reported, and a policy that is dropped later is too. Statements built at run time, `copy`, and
  rows whose `public` is not a literal are listed as not checked.
- **FR-B05 looks for a tie to the user, it does not prove the condition.** A part of the condition
  that uses `auth.uid()`, `auth.jwt()`, `current_setting()` or compares `owner` counts as checking
  the user, except conditions that only say someone is signed in, such as `auth.uid() is not null`
  or the token's role compared with `authenticated`. A claim of the token compared with a value or
  a column, or used as a yes or no, also counts as checking the user, whoever can have it, except
  `user_metadata`, which users can change themselves and scan reports. `raw_user_meta_data` is
  reported only in a query on `auth.users` alone, without `raw_app_meta_data`. Any other query on
  it is missed in silence. scan also reports the conditions it knows almost everyone meets, or
  anyone can meet by signing up that way, such as `email_verified`, `aal1`, a sign-in provider
  other than SSO, or the token's `role` being other than `service_role`. Any other value that many
  users share, such as `plan` compared with `free`, is missed in silence. An `or true` inside a
  subquery that names the user is missed. A policy that passes `auth.uid()` to a function counts as
  checking the user. For `for update`, only `using` is judged, not `with check`.
- **What FR-B05 cannot decide is listed as not checked, with the reason:** a function of the
  project (schema-qualified, like `public.is_member`, or not a known PostgreSQL function), whose
  body scan does not read; an `or` with one side that does not check the user; a folder or file
  name that is not the user's id; a claim of the token or a setting that scan does not know, when
  the condition asks for it to be false, missing or other than a value; a database role of the
  project; a query on another table that does not name the user; and `case`.
- **A table without its schema (`on objects`) counts as `storage` only if the same file puts
  `storage` in `search_path`.**
- **A bucket policy written as escaped text inside a JSON or Terraform string is listed as not
  checked when it names everyone (`*`).** scan does not read it. Policies in `jsonencode`, a
  heredoc or `aws_iam_policy_document` are read.
- **A `/*` in the visible text of JSX can hide code in silence.** scan recognises `image/*` and
  other file types, one whose next tag, in the 500 characters after it, is a closing one (unless
  the `/*` starts a line or follows a sign such as `{` or a comma), and one that nothing closes.
  Any other, with a `*/` later in the file, is taken for a comment up to there.
- **Detectors are lexical.** They do not follow variables or calls across files, and they never load
  the project's own parser or code. That keeps the reviewer from running code it reviews and lets it
  run with no install, at the cost of missing indirect cases.
- **Only these are read by `scan`:** JavaScript and TypeScript, Python, Terraform, CloudFormation and
  JSON policy and CORS files, Supabase SQL migrations and Firebase storage rules. Other languages are
  listed as not analysed.
- **In Python, `scan` raises only four rules:** FR-U01 and FR-U03 on boto3 presigned URLs and posts,
  FR-B03 on boto3 public ACLs and django-storages settings, and FR-T01 on Django, FastAPI and
  Starlette file responses and on `StaticFiles` or `serve` over an upload folder. Not read in Python
  yet: a content type taken from the client (FR-U04), a workspace taken from the request (FR-A04), a
  role granted by default (FR-A05), guessable tokens (FR-L03), CORS in code (FR-C02), Flask
  `send_file`, and the google-cloud-storage and azure-storage-blob libraries. The skill still reads
  those by hand. A lifetime or ACL set from settings or the environment is never judged.

## Privacy kept, coverage given up

- **Secret files are never opened**, including `.env*`, `*.tfvars` and `*.tfstate`. A bucket made
  public only in those files is not seen.
- **`prove` sends only GET, HEAD and OPTIONS by default.** Cross-user writes and deletes are checked
  only with `"allowWrites": true`, on files you created for the test.
- **`prove` reaches only this machine unless you name another origin yourself** (`--allow-origin`
  or `REVIEW_PROVE_ORIGINS`), and reads sessions only from `REVIEW_SESSION_*` variables. A config
  file, which may come from the repository being reviewed, can never decide where sessions go. This
  costs one extra step to test a staging server.
- **The skill and the MCP server work for your coding agent.** The skill reads your code in the
  agent's context, and the MCP server gives its report, with file names and lines of evidence, to
  the agent that called it. What your agent does with either is up to the agent and its provider.
  The CLI sends your code and findings to no one; the Action writes its findings, with file, line
  and evidence, to the job summary (also with `upload-sarif: false`), which anyone who can see the
  repository's workflow runs can read, unless you set `job-summary: false`, and uploads its SARIF
  report to your repository's code scanning.

## The Filelayer line

- **The `user-files` skill is written by the makers of Filelayer too.** Its steps are general and
  name no product; its last block offers Filelayer for an app that fits, in sentences checked
  against Filelayer's published docs at one release tag, like the line below.

- **It is written by the makers of Filelayer.** Each sentence rests on a line of Filelayer's
  published docs, quoted and checked against one release tag, which the docs link names. It says
  what Filelayer does in that version; a later version may say more or less, until this package is
  updated.
- **It says what Filelayer does, not that your app would be safe with it.** Filelayer still takes
  the user, the workspace and the role from your own code, so FR-A04, FR-A05 and FR-P04 have no
  Filelayer line, and neither do the rules about the bucket's own settings.
- **A coming-soon line is a plan, not a feature.** It quotes Filelayer's ROADMAP.md at one commit
  and names the release the entry plans. If the plan moves, the line is wrong until this package
  is updated; until that release is on npm, the finding's fix is the only way to act on it.
  The plan may cover only part of what the rule asks: FR-U04's entry checks an upload's declared
  type against its first bytes when it is a type Filelayer can recognise that way, such as PNG,
  JPEG, PDF or ZIP, and says other declared types are not checked. Nothing yet notices when the planned
  release is on npm, so the line can still say "planned" after it ships, until this package is
  updated.
- **The Managed line is about Filelayer's own buckets.** It says what the hosted service does for the
  buckets it runs, in the words of a filelayer.dev page, checked against that page by hand before a
  release. It says nothing about a bucket you run yourself, which the finding is still about.

## Forms

- **`prove` prints nothing of a link's path, but scan prints code as it is written.** prove names
  a link by its place in the config, shows a redirect by its origin and a query by its keys (from
  0.2.0 to 0.3.5 it printed four characters of each link's secret). scan's evidence is the code
  line itself, up to 140 characters: if a key, a token or a signed URL is written in that line of
  the code, it is in the report, in every format and in a GitHub Action's log. scan never opens a
  file whose name marks it as secret (.env*, keys, credentials and the like), but it does not look
  for secrets inside the files it reads.
- **One scan reads at most 50 000 files and 256 MB of them, and looks at most at 200 000 files and
  folders.** Every file read is kept in memory until the rules have run, so these limits bound what a
  tree made to be huge makes scan read and keep; how much memory the rules then use is not measured.
  Past any limit scan stops reading, reviews what it read, and the report names the first file or
  folder it did not look at; nothing after it is reviewed. A folder with more names than are left is
  not read at all. Scan a smaller folder, once per part of the repository. The numbers are a choice,
  not a measurement.
- **`prove` findings do not appear in SARIF.** SARIF needs a file and line, and a runtime finding
  has none. They appear in text, JSON and Markdown.
- **The GitHub Action uploads the SARIF report to your repository's code scanning by default.** That
  upload is GitHub's, from your workflow; set `upload-sarif: false` to keep the report in the job.
  The Action runs its own copy of the CLI; GitHub's `codeql-action` does the upload.
- **In 0.2.0 the Action gave code scanning the wrong file names when `path` was not `.`.** So did `v0`
  while it pointed to 0.2.0. They were relative to `path` and not to the repository. Fixed in 0.2.1.
- **Two uses of the Action in one job need categories that differ in more than punctuation or case.**
  GitHub's upload, `codeql-action/upload-sarif` in the version this Action pins, reads every
  character other than a letter, digit or `_` as `_`, and ignores case (its `sanitize` in
  `src/upload-lib.ts`), so `path: apps/web` and `path: apps-web` would share a category. The second
  use stops with the reason and uploads nothing; set `category` on one of them.
- **The pull request comment reports only what scan reads in the code, in the files the pull request
  changes.** Who can read or write whose files in route code (FR-A01, FR-A02, FR-A03) needs the
  skill and is not in it, nor is anything prove finds in a running app. A finding in a file the pull
  request does not touch is in the job summary and code scanning, not in the comment. The comment
  lists at most 30 findings and the job summary the rest. Each finding's evidence, up to 300
  characters of the code line, is written in the comment, which everyone who can see the pull
  request can read.
- **Some file names are still not relative to the repository.** The Action's job summary names files
  from `path`. `scan --format sarif` run by hand names them from the folder you scan, unless you give
  it `--sarif-root`.
- **`url` reads S3 Signature Version 4 and 2, Cloudflare R2, Supabase Storage, Google Cloud Storage
  (V4 and V2 signing) and Azure SAS URLs.** Other signed URLs are listed as not recognised.
- **A Google Cloud Storage URL does not record its method,** so `url` cannot tell an upload URL and
  does not judge its size limit, and for a service account (RSA) signature it cannot tell a
  downloaded key from IAM signing. Both are listed as not checked.
- **An Azure SAS with no start time (`st`) is judged on what is left from now,** which is a lower
  bound on the lifetime it was given. A SAS for Azure Files, Queues or Tables is read with the same
  checks as a Blob SAS, and the reach of an account SAS (`ss`, `srt`) is not judged.
- **What revokes a Cloudflare R2 presigned URL is not tested.**
- **`storage` runs only from the command line,** never from the MCP server, so an agent cannot point
  it at a bucket or read the credentials it uses. Credentials come only from `REVIEW_*` variables.
- **On R2, a bucket is judged public only against an address you give** (`--public-url`) or with an
  account token (`REVIEW_CLOUDFLARE_*`): the R2 S3 endpoint refuses every anonymous request, so a
  refusal there proves nothing and is not reported as private.
- **Outside AWS, a "not public" policy status is not trusted.** Some S3-compatible services report it
  wrongly; the anonymous probes test the behaviour instead.
